// Basalt stays on loopback. Only inference routes are reachable from the LAN.
const os = require("node:os");
const net = require("node:net");
const http = require("node:http");

function privateIP(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}

function networks(read = os.networkInterfaces) {
  const choices = [];
  try {
    for (const [name, entries] of Object.entries(read())) {
      for (const { address, netmask, internal } of entries || []) {
        if (
          !internal &&
          privateIP(address) &&
          net.isIPv4(netmask) &&
          netmask !== "0.0.0.0" &&
          netmask !== "255.255.255.255"
        )
          choices.push({ name, address, netmask });
      }
    }
  } catch {
    return [];
  }
  // Prefer Wi-Fi and Ethernet over virtual adapters on Windows.
  const physical = (n) => /^(wi-fi|ethernet|wlan)( |$)/i.test(n.name);
  return choices.sort((a, b) => Number(physical(b)) - Number(physical(a)));
}

function sameSubnet(ip, { address, netmask }) {
  if (!privateIP(ip)) return false;
  const a = address.split("."),
    b = ip.split(".");
  return netmask.split(".").every((mask, i) => (a[i] & mask) === (b[i] & mask));
}

function inference(method, path) {
  if (method === "GET")
    return /^\/v1\/models(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)?$/.test(path);
  return (
    method === "POST" &&
    /^\/v1\/(chat\/completions|completions|responses|messages(?:\/count_tokens)?)$/.test(
      path,
    )
  );
}

function relay(req, res, host, port) {
  const fail = (status) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { Connection: "close" }).end();
  };
  // Reject cross-site browser requests and DNS rebinding, including without a key.
  if (
    req.headers.host !== host ||
    req.headers.origin !== undefined ||
    (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "none")
  )
    return fail(403);
  const path = req.url.split("?")[0];
  if (!inference(req.method, path)) return fail(404);

  // Basalt enforces the same API key and body limits as for local clients.
  // Mark requests as forwarded so Basalt disallows local-only image sources.
  const headers = { via: "1.1 Basalt-Studio" };
  for (const h of [
    "authorization",
    "x-api-key",
    "content-length",
    "content-type",
    "content-encoding",
    "accept",
    "anthropic-version",
    "anthropic-beta",
  ]) {
    if (req.headers[h] !== undefined) headers[h] = req.headers[h];
  }
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port,
      method: req.method,
      path,
      headers,
      agent: false,
    },
    (reply) => {
      const out = {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      };
      for (const h of [
        "content-type",
        "retry-after",
        "request-id",
        "x-request-id",
      ])
        if (reply.headers[h]) out[h] = reply.headers[h];
      res.writeHead(reply.statusCode, out);
      res.flushHeaders();
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    },
  );
  upstream.on("error", () => fail(502));
  req.on("error", () => upstream.destroy());
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
}

class LanApi {
  constructor(notify, read = networks, allowed = sameSubnet) {
    this.notify = notify;
    this.read = read;
    this.allowed = allowed;
    this.refresh();
  }
  refresh() {
    this.choices = this.read();
  }
  status() {
    return { choices: this.choices, url: this.url, error: this.error };
  }
  stop() {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = this.child = this.host = this.url = this.error = null;
  }
  sync(engine, selection = this.selection) {
    this.selection = selection;
    // Only bind an address obtained from the OS. Never accept a wildcard,
    // a stale DHCP lease or a different adapter with the same address.
    const adapter = this.choices.find(
      (n) =>
        n.name === selection?.name &&
        n.address === selection.address &&
        n.netmask === selection.netmask,
    );
    if (
      !adapter ||
      !engine?.child ||
      !engine.state.online ||
      (!engine.key && engine.state.auth !== "none")
    )
      return this.stop();
    const { port } = engine.state;
    const host = adapter.address + ":" + port;
    if (
      this.child === engine.child &&
      this.host === host &&
      this.adapter === selection
    )
      return;
    this.stop();
    this.adapter = selection;
    this.host = host;
    this.child = engine.child;
    const server = (this.server = http.createServer((req, res) => {
      if (
        this.server !== server ||
        !this.allowed(req.socket.remoteAddress, adapter)
      )
        return res.writeHead(403, { Connection: "close" }).end();
      relay(req, res, host, port);
    }));
    server.maxConnections = 128;
    server.on("error", (e) => {
      if (this.server !== server) return;
      server.close();
      server.closeAllConnections();
      this.url = null;
      this.error =
        "Cannot share on " +
        host +
        " (" +
        e.code +
        "). Check the adapter and port.";
      this.notify();
    });
    server.listen({ host: adapter.address, port, exclusive: true }, () => {
      if (this.server !== server) return server.close();
      this.url = "http://" + host + "/v1";
      this.notify();
    });
  }
}
module.exports = { LanApi, networks, sameSubnet };
