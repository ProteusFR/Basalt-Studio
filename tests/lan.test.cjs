const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { LanApi, networks, sameSubnet } = require("../desktop/lan.cjs");

test("only private adapters and same-subnet clients are eligible", () => {
  const nic = (address) => ({ address, netmask: "255.255.254.0" });
  const choices = networks(() => ({
    vEthernet: [nic("172.18.5.1")],
    "Wi-Fi": [
      nic("192.168.2.8"),
      nic("127.0.0.1"),
      nic("0.0.0.0"),
      nic("203.0.113.1"),
      nic("::1"),
      { ...nic("10.0.0.1"), internal: true },
    ],
  }));
  assert.deepEqual(
    choices.map((c) => c.name),
    ["Wi-Fi", "vEthernet"],
  );
  assert.ok(sameSubnet("192.168.3.123", choices[0]));
  assert.ok(!sameSubnet("192.168.4.1", choices[0]));
  assert.ok(!sameSubnet("172.18.5.5", choices[0]));
});

async function fixture(t, auth = "none") {
  const key = auth === "none" ? null : "test-key";
  const local = http.createServer((req, res) => {
    if (
      key &&
      req.headers.authorization !== "Bearer " + key &&
      req.headers["x-api-key"] !== key
    )
      return res.writeHead(401).end();
    if (req.url === "/v1/models") return res.end("models");
    assert.equal(req.headers.via, "1.1 Basalt-Studio");
    res.writeHead(200, { "content-type": "text/event-stream" });
    req.pipe(res);
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const port = local.address().port;
  const engine = { child: {}, key, state: { port, online: true, auth } };
  const nic = { name: "test", address: "127.0.0.2", netmask: "255.0.0.0" };
  const lan = new LanApi(
    () => {},
    () => [nic],
    () => true,
  );
  t.after(() => {
    lan.stop();
    local.close();
    local.closeAllConnections();
  });
  lan.sync(engine);
  assert.ok(!lan.server);
  lan.sync(engine, { ...nic, address: "0.0.0.0" });
  assert.ok(!lan.server);
  lan.sync(engine, nic);
  await once(lan.server, "listening");
  const get = (path, headers = {}) =>
    new Promise((resolve, reject) => {
      http
        .get(lan.url + path, { headers, agent: false }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
        .on("error", reject);
    });
  return { lan, engine, get, nic };
}

test("No key required allows inference only and disabling leaves the engine running", async (t) => {
  const { lan, engine, get } = await fixture(t);
  assert.equal(await get("/models"), 200);
  assert.equal(await get("/models", { "sec-fetch-site": "none" }), 200);
  assert.equal(await get("/models", { "sec-fetch-site": "cross-site" }), 403);
  for (const path of ["/status", "/models/other/control", "/load", "/unload"])
    assert.equal(await get(path), 404);
  assert.equal(await get("/models", { host: "example.org" }), 403);
  assert.equal(await get("/models", { origin: "https://example.org" }), 403);
  const req = http.request(lan.url + "/chat/completions", {
    method: "POST",
    agent: false,
  });
  const response = once(req, "response");
  req.write("data: hello\n\n");
  const [res] = await response;
  const [chunk] = await once(res, "data");
  assert.equal(chunk.toString(), "data: hello\n\n");
  const closed = new Promise((resolve) => res.once("close", resolve));
  res.on("error", () => {});
  lan.sync(engine, null);
  await closed;
  req.destroy();
  assert.ok(!res.complete);
  assert.ok(!lan.url);
  const local = http.get(
    "http://127.0.0.1:" + engine.state.port + "/v1/models",
  );
  const [result] = await once(local, "response");
  result.resume();
  assert.equal(result.statusCode, 200);
});

test("API key modes pass the client's credentials to Basalt and fail closed when unavailable", async (t) => {
  for (const mode of ["session", "fixed"]) {
    const { lan, engine, get, nic } = await fixture(t, mode);
    assert.equal(await get("/models"), 401);
    assert.equal(await get("/models", { authorization: "Bearer wrong" }), 401);
    assert.equal(
      await get("/models", { authorization: "Bearer test-key" }),
      200,
    );
    assert.equal(await get("/models", { "x-api-key": "test-key" }), 200);
    assert.ok(!JSON.stringify(lan.status()).includes(engine.key));
    lan.sync(engine, { ...nic, name: "other" });
    assert.ok(!lan.server);
    engine.key = null;
    lan.sync(engine, nic);
    assert.ok(!lan.server);
  }
});
