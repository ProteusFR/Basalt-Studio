// The Basalt process always stays on loopback. The Studio main process owns
// one additional, authenticated listener, limited to inference on one subnet.
const os = require("node:os");
const http = require("node:http");
const net = require("node:net");
const { timingSafeEqual, randomBytes } = require("node:crypto");

function privateAddress(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  );
}
function sameSubnet(ip, addr, mask) {
  if (!privateAddress(ip) || !privateAddress(addr) || !net.isIPv4(mask))
    return false;
  const a = addr.split("."),
    b = ip.split(".");
  return mask.split(".").every((part, i) => (a[i] & part) === (b[i] & part));
}
function networks(read = os.networkInterfaces) {
  const choices = [];
  try {
    for (const [name, entries] of Object.entries(read())) {
      for (const { internal, address, netmask } of entries || []) {
        if (
          internal ||
          !privateAddress(address) ||
          !net.isIPv4(netmask) ||
          netmask === "0.0.0.0" ||
          netmask === "255.255.255.255"
        )
          continue;
        const virtual =
          /virtual|vmware|vethernet|docker|hyper-v|vpn|wsl|zerotier|tailscale|wireguard|loopback|bluetooth/i.test(
            name,
          );
        choices.push({ name, address, netmask, virtual });
      }
    }
  } catch {
    return [];
  }
  return choices.sort(
    (a, b) =>
      Number(a.virtual) - Number(b.virtual) || a.name.localeCompare(b.name),
  );
}
const postRoutes = new Set([
  "/v1/chat/completions",
  "/v1/completions",
  "/v1/responses",
  "/v1/messages",
  "/v1/messages/count_tokens",
]);
function route(method, target) {
  const path = target.split("?")[0];
  if (
    method === "GET" &&
    /^\/v1\/models(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)?$/.test(path)
  )
    return path;
  if (method === "POST" && postRoutes.has(path)) return path;
  return null;
}
function validKey(headers, key) {
  const auth = headers.authorization || "";
  const given = auth
    ? /^Bearer (\S+)$/i.exec(auth)?.[1] || ""
    : headers["x-api-key"];
  if (!key || !given || typeof given !== "string") return false;
  const a = Buffer.from(given),
    b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
// The LAN credential is separate from Basalt's loopback credential. Keep
// it in the main process, even when local clients need no authentication.
function protectChoice(choice, storage) {
  if (!choice || !storage.isEncryptionAvailable()) return null;
  const { name, address, netmask, key } = choice;
  const encrypted = storage.encryptString(key).toString("base64");
  return { name, address, netmask, encrypted };
}
function restoreChoice(record, storage) {
  if (!record || !storage.isEncryptionAvailable()) return null;
  const { name, address, netmask, encrypted } = record;
  if (
    ![name, address, netmask, encrypted].every(
      (v) => typeof v === "string" && v,
    )
  )
    return null;
  try {
    const key = storage.decryptString(Buffer.from(encrypted, "base64"));
    if (/^[0-9a-f]{64}$/.test(key))
      return { name, address, netmask, key, persistent: true };
  } catch {
    // An unreadable key (e.g. another Windows user) leaves sharing off.
  }
  return null;
}
function fail(res, code, message) {
  if (res.destroyed) return;
  if (res.headersSent) return res.destroy();
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Connection: "close",
  });
  res.end(JSON.stringify({ error: { message } }));
}
const maxBytes = 64 * 1024 * 1024;
async function relay(req, res, binding, current) {
  if (!current()) return fail(res, 503, "Studio API unavailable.");
  if (!validKey(req.headers, binding.key))
    return fail(res, 401, "A valid LAN key is required.");
  const path = route(req.method, req.url);
  if (!path) return fail(res, 404, "Endpoint unavailable on LAN.");
  if (
    req.headers["content-encoding"] &&
    req.headers["content-encoding"] !== "identity"
  )
    return fail(res, 415, "Send uncompressed JSON.");
  // Basalt's Python handler expects a length. Normalize chunked requests too.
  let size = 0;
  const chunks = [];
  if (+req.headers["content-length"] > maxBytes)
    return fail(res, 413, "Request exceeds 64 MiB.");
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) return fail(res, 413, "Request exceeds 64 MiB.");
    chunks.push(chunk);
  }
  if (!current() || res.destroyed) return fail(res, 503, "Studio API stopped.");
  if (req.method === "GET" && size)
    return fail(res, 400, "Unexpected request body.");
  const headers = {
    ...(binding.localKey
      ? { authorization: "Bearer " + binding.localKey }
      : {}),
    "content-type": "application/json",
    // Tell Basalt this is a forwarded request so its local-only image
    // permissions do not apply to LAN clients.
    via: "1.1 Basalt-Studio",
    "content-length": size,
  };
  for (const h of [
    "anthropic-version",
    "anthropic-beta",
    "accept",
    "x-request-id",
  ])
    if (req.headers[h]) headers[h] = req.headers[h];
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: binding.port,
      path,
      method: req.method,
      agent: false,
      headers,
    },
    (response) => {
      if (!current() || res.destroyed) {
        response.destroy();
        return fail(res, 503, "Studio API stopped.");
      }
      const out = {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      };
      for (const h of [
        "content-type",
        "retry-after",
        "x-request-id",
        "request-id",
      ])
        if (response.headers[h]) out[h] = response.headers[h];
      res.writeHead(response.statusCode, out);
      res.flushHeaders();
      response.on("error", () => res.destroy());
      response.pipe(res);
    },
  );
  upstream.on("error", () => fail(res, 502, "The local engine disconnected."));
  res.on("close", () => upstream.destroy());
  upstream.end(Buffer.concat(chunks, size));
}

class LanApi {
  constructor(onChange, selected, adapters = networks, allowed = sameSubnet) {
    this.onChange = onChange;
    this.adapters = adapters;
    this.allowed = allowed;
    this.selected = selected;
    this.refresh();
  }
  refresh() {
    this.choices = this.adapters();
    this.network = this.choices.find(
      (n) =>
        n.address === this.selected?.address &&
        n.name === this.selected?.name &&
        n.netmask === this.selected?.netmask,
    );
    if (!this.network) this.stop();
  }
  choose(address) {
    this.refresh();
    if (address === null) return null;
    const n = this.choices.find((n) => n.address === address);
    if (!n)
      throw Error(
        "That network is unavailable. Choose an active private IPv4 address.",
      );
    const { address: ip, name, netmask } = n;
    return { address: ip, name, netmask, key: randomBytes(32).toString("hex") };
  }
  configure(choice, engine) {
    this.stop();
    this.selected = choice;
    this.refresh();
    this.sync(engine);
  }
  status() {
    const active = this.server?.listening && !!this.binding;
    return {
      enabled: !!this.selected,
      persistent: !!this.selected?.persistent,
      choices: this.choices,
      address: this.selected?.address,
      active: !!active,
      url: active
        ? "http://" + this.binding.address + ":" + this.binding.port + "/v1"
        : null,
      error:
        this.selected && !this.network
          ? "The saved network changed. Turn sharing off and select the current adapter."
          : this.error,
    };
  }
  stop() {
    const server = this.server;
    this.binding = this.server = this.error = null;
    if (server) {
      server.close();
      server.closeAllConnections();
    }
  }
  sync(engine) {
    if (!this.network || !engine?.child || !this.selected) return this.stop();
    const { key } = this.selected;
    const localKey = engine.key;
    if (!key || (!localKey && engine.state.auth !== "none")) return this.stop();
    const { address, netmask } = this.network;
    const { port } = engine.state;
    const child = engine.child;
    if (
      this.binding?.child === child &&
      this.binding?.key === key &&
      this.binding?.localKey === localKey &&
      this.binding?.port === port &&
      this.binding?.address === address
    )
      return;
    this.stop();
    if (!engine.state.online) return;
    const binding = (this.binding = { child, key, localKey, address, port });
    const current = () =>
      this.binding === binding &&
      engine.child === child &&
      engine.key === localKey &&
      engine.state.online &&
      (!!localKey || engine.state.auth === "none");
    const server = (this.server = http.createServer(
      { headersTimeout: 15000, requestTimeout: 120000 },
      (req, res) => {
        if (!this.allowed(req.socket.remoteAddress, address, netmask))
          return fail(
            res,
            403,
            "Only devices on the selected local subnet can connect.",
          );
        relay(req, res, binding, current).catch(() =>
          fail(res, 400, "Invalid or interrupted request."),
        );
      },
    ));
    server.maxConnections = 128;
    server.on("error", (err) => {
      if (this.server !== server) return;
      this.server = null;
      server.close();
      server.closeAllConnections();
      this.error =
        "Could not share on " +
        address +
        ":" +
        port +
        " (" +
        (err.code || "bind error") +
        "). Check the port or choose another adapter.";
      this.onChange();
    });
    server.listen({ host: address, port, exclusive: true }, () => {
      if (this.server !== server) return server.close();
      this.onChange();
    });
  }
}
module.exports = {
  LanApi,
  privateAddress,
  sameSubnet,
  networks,
  route,
  validKey,
  protectChoice,
  restoreChoice,
};
