const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const {
  LanApi,
  networks,
  sameSubnet,
  privateAddress,
  route,
  validKey,
  protectChoice,
  restoreChoice,
} = require("../desktop/lan.cjs");

test("only usable private IPv4 networks are offered, physical first", () => {
  const entry = (address, extra = {}) => ({
    address,
    netmask: "255.255.255.0",
    internal: false,
    ...extra,
  });
  const choices = networks(() => ({
    "vEthernet (WSL)": [entry("172.18.0.1")],
    "Wi-Fi": [
      entry("192.168.0.50"),
      entry("169.254.1.2"),
      entry("2001:db8::1"),
      entry("10.2.3.4", { internal: true }),
    ],
    other: [
      entry("172.32.1.55"),
      entry("9.1.0.2"),
      entry("10.1.1.3", { netmask: "0.0.0.0" }),
    ],
  }));
  assert.deepEqual(
    choices.map((n) => n.name),
    ["Wi-Fi", "vEthernet (WSL)"],
  );
  assert.deepEqual(
    networks(() => {
      throw Error("denied");
    }),
    [],
  );
  for (const s of [
    "127.0.0.1",
    "0.0.0.0",
    "::1",
    "172.15.8.1",
    "192.169.0.2",
    "100.64.0.1",
    "192.168.1.256",
  ])
    assert.equal(privateAddress(s), false);
  for (const s of ["10.1.2.3", "172.16.0.4", "172.31.255.254", "192.168.3.14"])
    assert.equal(privateAddress(s), true);
  const allowed = (s) => sameSubnet(s, "192.168.3.8", "255.255.254.0");
  assert.ok(allowed("192.168.2.123"));
  assert.ok(!allowed("192.168.1.8"));
  assert.ok(!allowed("192.168.4.8"));
  assert.ok(!allowed("::ffff:192.168.3.4"));
});

test("key and inference-only path checks", () => {
  for (const h of [
    {},
    { authorization: "Bearer " },
    { authorization: "Basic example" },
    { "x-api-key": "wrong" },
    { authorization: "Bearer wrong", "x-api-key": "real" },
  ])
    assert.equal(validKey(h, "real"), false);
  assert.ok(validKey({ authorization: "Bearer real" }, "real"));
  assert.ok(validKey({ "x-api-key": "real" }, "real"));
  for (const p of [
    "/",
    "/v1/status",
    "/v1/load",
    "/v1/unload",
    "/v1/models/..",
    "/v1/models/%2f",
    "/v1/models/id/../status",
    "http://example.com/v1/models",
  ]) {
    for (const method of ["POST", "GET"]) assert.equal(route(method, p), null);
  }
  assert.equal(
    route("GET", "/v1/models/Muse-Glimmer-1.5"),
    "/v1/models/Muse-Glimmer-1.5",
  );
  assert.equal(route("POST", "/v1/messages?beta=true"), "/v1/messages");
  assert.equal(route("GET", "/v1/messages"), null);
  for (const p of [
    "/v1/chat/completions",
    "/v1/completions",
    "/v1/responses",
    "/v1/messages/count_tokens",
  ])
    assert.equal(route("POST", p), p);
});

async function fixture(t, handler, allowed = () => true) {
  const origin = http.createServer(handler);
  origin.listen(0, "127.0.0.1");
  await once(origin, "listening");
  const port = origin.address().port;
  const n = { name: "test", address: "127.0.0.2", netmask: "255.0.0.0" };
  const state = { choices: [n] };
  const engine = {
    child: {},
    key: "actual-test-key",
    state: { port, auth: "session", online: true },
  };
  const api = new LanApi(
    () => {},
    null,
    () => state.choices,
    allowed,
  );
  t.after(() => {
    api.stop();
    origin.close();
    origin.closeAllConnections();
  });
  const headers = {};
  const open = async () => {
    const choice = api.choose(n.address);
    headers.authorization = "Bearer " + choice.key;
    api.configure(choice, engine);
    await once(api.server, "listening");
  };
  return {
    state,
    api,
    headers,
    open,
    engine,
    local: "http://127.0.0.1:" + port + "/v1",
    remote: "http://127.0.0.2:" + port + "/v1",
  };
}
// Use HTTP directly so that an environment proxy cannot intercept test traffic.
function request(url, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        agent: false,
        headers,
        method: body === undefined ? "GET" : "POST",
        timeout: 5000,
      },
      (res) => {
        const parts = [];
        res.on("data", (b) => parts.push(b));
        res.on("end", () =>
          resolve({
            code: res.statusCode,
            body: Buffer.concat(parts).toString(),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(Error("timed out")));
    if (body !== undefined) req.write(body);
    req.end();
  });
}
test("disabled by default, requires auth, stops on address change and engine shutdown", async (t) => {
  const { api, open, state, engine } = await fixture(t, (_req, res) =>
    res.end("ok"),
  );
  assert.equal(api.status().enabled, false);
  assert.equal(api.status().active, false);
  assert.throws(() => api.choose("0.0.0.0"));
  const n = api.choose("127.0.0.2");
  api.configure({ ...n, key: null }, engine);
  assert.equal(api.server, null);
  engine.state.auth = "fixed";
  engine.state.online = false;
  api.sync(engine);
  assert.equal(api.server, null);
  engine.state.online = true;
  await open();
  assert.equal(api.status().active, true);
  state.choices = [{ ...n, name: "other" }];
  api.refresh();
  assert.ok(api.status().error);
  assert.equal(api.server, null);
  state.choices = [n];
  await open();
  engine.child = null;
  api.sync(engine);
  assert.equal(api.server, null);
});

test("reject unauthorised or management requests before reaching origin", async (t) => {
  let count = 0;
  const { open, headers, remote } = await fixture(t, (req, res) => {
    count++;
    assert.equal(req.headers.via, "1.1 Basalt-Studio");
    res.end(req.url + " " + req.headers.authorization);
  });
  await open();
  assert.equal((await request(remote + "/models")).code, 401);
  assert.equal(
    (await request(remote + "/models", { authorization: "Bearer invalid" }))
      .code,
    401,
  );
  assert.equal((await request(remote + "/unload", headers, "{}")).code, 404);
  assert.equal((await request(remote + "/status", headers)).code, 404);
  assert.equal(
    (
      await request(remote + "/models", {
        authorization: "Bearer actual-test-key",
      })
    ).code,
    401,
  );
  assert.equal(count, 0);
  assert.deepEqual(
    await request(remote + "/models?key=x", {
      "x-api-key": headers.authorization.slice(7),
    }),
    { code: 200, body: "/v1/models Bearer actual-test-key" },
  );
  assert.equal(count, 1);
});

test("off-subnet clients are rejected even with a key", async (t) => {
  const { open, headers, remote } = await fixture(
    t,
    (_req, res) => res.end("wrong"),
    sameSubnet,
  );
  await open();
  assert.equal((await request(remote + "/models", headers)).code, 403);
});

test(
  "five overlapping SSE streams preserve chunked client JSON and results",
  { timeout: 10000 },
  async (t) => {
    const active = [];
    const { open, headers, remote } = await fixture(t, async (req, res) => {
      const chunks = [];
      for await (const part of req) chunks.push(part);
      const text = Buffer.concat(chunks).toString();
      assert.equal(
        req.headers["content-length"],
        String(Buffer.byteLength(text)),
      );
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: " + text + "\n\n");
      active.push(res);
      if (active.length === 5)
        for (const r of active) r.end("data: [DONE]\n\n");
    });
    await open();
    const clients = Array.from({ length: 5 }, (_, id) =>
      JSON.stringify({ id, content: "hello", stream: true }),
    );
    const result = await Promise.all(
      clients.map((b) => request(remote + "/chat/completions", headers, b)),
    );
    assert.equal(active.length, 5);
    result.forEach(({ code, body }, i) => {
      assert.equal(code, 200);
      assert.equal(body, "data: " + clients[i] + "\n\ndata: [DONE]\n\n");
    });
  },
);

test(
  "switching off interrupts an active stream and leaves loopback working",
  { timeout: 8000 },
  async (t) => {
    const { open, api, headers, remote, local, engine } = await fixture(
      t,
      (req, res) => {
        if (req.url === "/v1/models") return res.end("ok");
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write("data: started\n\n");
      },
    );
    await open();
    const req = http.request(remote + "/chat/completions", {
      headers,
      method: "POST",
      agent: false,
    });
    const response = once(req, "response");
    req.end("{}");
    const [res] = await response;
    await once(res, "data");
    const stopped = new Promise((resolve) => {
      res.on("error", () => {});
      res.once("close", resolve);
    });
    api.configure(null, engine);
    await stopped;
    assert.equal(res.complete, false);
    assert.equal(api.status().enabled, false);
    await assert.rejects(request(remote + "/models", headers));
    assert.deepEqual(await request(local + "/models", headers), {
      code: 200,
      body: "ok",
    });
  },
);

test("keyless local API still requires a separate LAN key and never receives it", async (t) => {
  const { open, engine, api, headers, remote, local } = await fixture(
    t,
    (req, res) => res.end(req.headers.authorization || "no local key"),
  );
  engine.state.auth = "none";
  engine.key = null;
  await open();
  const first = { ...headers };
  assert.equal((await request(local + "/models")).code, 200);
  assert.equal((await request(remote + "/models")).code, 401);
  assert.deepEqual(await request(remote + "/models", headers), {
    code: 200,
    body: "no local key",
  });
  assert.ok(!JSON.stringify(api.status()).includes(api.selected.key));
  api.configure(null, engine);
  await open();
  assert.notEqual(first.authorization, headers.authorization);
  assert.equal((await request(remote + "/models", first)).code, 401);
  assert.equal((await request(remote + "/models", headers)).code, 200);
});
test("remember sharing only with a protected key that can be recovered", () => {
  const key = "a".repeat(64);
  const choice = {
    name: "Wi-Fi",
    address: "192.168.5.9",
    netmask: "255.255.255.0",
    key,
  };
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: () => Buffer.from("ciphertext"),
    decryptString: () => key,
  };
  const saved = protectChoice(choice, storage);
  assert.ok(!JSON.stringify(saved).includes(key));
  assert.deepEqual(restoreChoice(saved, storage), {
    ...choice,
    persistent: true,
  });
  assert.equal(
    restoreChoice({ ...saved, encrypted: undefined }, storage),
    null,
  );
  assert.equal(
    restoreChoice(saved, {
      ...storage,
      decryptString() {
        throw Error("locked");
      },
    }),
    null,
  );
  assert.equal(
    restoreChoice(saved, { ...storage, decryptString: () => "" }),
    null,
  );
  assert.equal(
    protectChoice(choice, { isEncryptionAvailable: () => false }),
    null,
  );
  assert.equal(protectChoice(null, storage), null);
});
