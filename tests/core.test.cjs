const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { download, extract } = require("../desktop/download.cjs");
const { inspect, config, stream, Engine } = require("../desktop/engine.cjs");
const {
  selectors,
  dependencies,
  doctor,
  bin,
} = require("../desktop/runtime.cjs");
const { execFileSync } = require("node:child_process");
const prefs = {
  port: 19287,
  context: 8192,
  kv: "auto",
  gpu: "0",
  vision: false,
};
function tmp(t) {
  fs.mkdirSync(".cache", { recursive: true });
  const dir = fs.mkdtempSync(path.resolve(".cache/test folder "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function model(index = 0, extra = 0) {
  const header = Buffer.alloc(65536);
  header.write("BASALTMF");
  header.writeUInt32LE(extra || index ? 3 : 2, 8);
  header.writeUInt32LE(1, 12);
  header.writeBigUInt64LE(65536n, 16);
  header[24] = index;
  header[25] = extra;
  return header;
}
test("checks imported Basalt model headers, lengths and split packs", (t) => {
  const dir = tmp(t);
  const file = path.join(dir, "sample-01.basalt"),
    other = path.join(dir, "sample-02.basalt");
  fs.writeFileSync(file, model().subarray(0, 100));
  assert.throws(() => inspect(file), /Incomplete/);
  fs.writeFileSync(file, model());
  assert.equal(inspect(file).bytes, 65536);
  fs.writeFileSync(file, model(0, 1));
  assert.throws(() => inspect(file), /sample-02/);
  fs.writeFileSync(other, model(1));
  assert.equal(inspect(file).bytes, 131072);
  assert.throws(() => inspect(other), /part 01/);
  const bad = model(1);
  bad[33] = 4;
  fs.writeFileSync(other, bad);
  assert.throws(() => inspect(file), /Mismatched/);
  fs.writeFileSync(file, "GGUF");
  assert.throws(() => inspect(file), /Basalt model/);
});
test("configuration keeps model paths, loopback and valid options", () => {
  const name = "D:\\Models 1\\local.basalt";
  const cfg = config(name, prefs);
  assert.deepEqual(cfg.server, { port: prefs.port, host: "127.0.0.1" });
  assert.equal(cfg.models[0].model, name);
  assert.equal(cfg.models[0].kv, undefined);
  assert.equal(
    config(name, { ...prefs, vision: true, kv: "int8", gpu: "1,0" }).models[0]
      .vision,
    "dynamic",
  );
  for (const field of [
    { gpu: "0,0" },
    { gpu: "-1" },
    { port: 0 },
    { port: 100000 },
    { context: 0 },
    { kv: "invalid" },
  ])
    assert.throws(() => config(name, { ...prefs, ...field }));
});
test("chat stream handles split unicode, reasoning and usage, and reports errors", async () => {
  const raw = Buffer.from(
    'data: {"choices":[{"delta":{"reasoning_content":"think"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"🤔"}}]}\n\ndata: {"usage":{"completion_tokens":2}}\n\ndata: [DONE]\n\n',
  );
  const body = new ReadableStream({
    start(c) {
      for (const byte of raw) c.enqueue(new Uint8Array([byte]));
      c.close();
    },
  });
  const parts = [];
  const result = await stream(new Response(body), (p) => parts.push(p));
  assert.equal(result.usage.completion_tokens, 2);
  assert.equal(parts[0].thinking, "think");
  assert.equal(parts[1].text, "🤔");
  await assert.rejects(
    stream(
      new Response('{"error":{"message":"context too large"}}', {
        status: 400,
      }),
      () => {},
    ),
    /context too large/,
  );
  await assert.rejects(
    stream(new Response("data: {}\n"), () => {}),
    /unexpectedly/,
  );
});
test("catalog pack sizes and pinned revisions", () => {
  const packs = require("../desktop/packs.json");
  assert.equal(new Set(packs.map((p) => p.file)).size, 26);
  for (const pack of packs) {
    assert.match(pack.file, /^[\w.\-]+\.basalt$/);
    assert.match(pack.revision, /^[0-9a-f]{40}$/);
    assert.match(pack.sha256, /^[0-9a-f]{64}$/);
    assert.ok(pack.bytes > 2 ** 30);
  }
});
test("resumes transfers, restarts on a full response and discards bad checksums", async (t) => {
  const dir = tmp(t),
    bytes = Buffer.alloc(300000, 12);
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.headers.range);
    let pos = 0;
    if (req.url === "/resume" && req.headers.range) {
      pos = Number(req.headers.range.slice(6, -1));
      res.writeHead(206, {
        "Content-Range":
          "bytes " + pos + "-" + (bytes.length - 1) + "/" + bytes.length,
      });
    }
    res.end(bytes.subarray(pos));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const signal = new AbortController().signal;
  for (const method of ["resume", "full", "bad"]) {
    const file = path.join(dir, method);
    fs.writeFileSync(file + ".part", bytes.subarray(0, 2000));
    const spec = {
      file: method,
      bytes: bytes.length,
      url: "http://127.0.0.1:" + server.address().port + "/" + method,
      sha256:
        method === "bad"
          ? "invalid"
          : createHash("sha256").update(bytes).digest("hex"),
    };
    const action = download(dir, spec, signal, () => {});
    if (method === "bad") {
      await assert.rejects(action, /Checksum/);
      assert.equal(fs.existsSync(file), false);
    } else assert.deepEqual(fs.readFileSync(await action), bytes);
    assert.equal(fs.existsSync(file + ".part"), false);
  }
  assert.deepEqual(requests, Array(3).fill("bytes=2000-"));
});
const basalt = process.env.BASALT_TEST_ROOT;
test(
  "real Basalt config, diagnostics, authenticated server, chat and stop with upstream scripted engine",
  { skip: !basalt, timeout: 45000 },
  async (t) => {
    const profile = tmp(t);
    const engine = new Engine(basalt, profile, () => {});
    t.after(() => engine.stop());
    const file = path.join(profile, "mock pack.basalt");
    const cfg = path.join(profile, "config.json");
    fs.writeFileSync(
      cfg,
      JSON.stringify(
        config(file, { ...prefs, vision: true, kv: "int8", gpu: "0,1" }),
      ),
    );
    assert.equal(
      JSON.parse(
        execFileSync(bin(basalt), ["config", "check", cfg, "--json"], {
          cwd: basalt,
        }),
      ).ok,
      true,
    );
    const diagnostics = await doctor(basalt, profile, [
      "--mock-engine",
      "--port",
      String(prefs.port),
    ]);
    assert.equal(diagnostics.ok, true, JSON.stringify(diagnostics));
    await engine.start(file, prefs, ["--mock-engine"]);
    for (let i = 0; i < 100 && engine.state.phase === "starting"; i++)
      await wait(100);
    assert.equal(engine.state.phase, "ready", engine.logs.join("\n"));
    const response = await fetch(engine.url + "/v1/models");
    assert.equal(response.status, 401);
    let text = "";
    const result = await engine.chat(
      { messages: [{ role: "user", content: "Hello" }], maxTokens: 150 },
      (chunk) => (text += chunk.text),
    );
    assert.ok(text);
    assert.ok(result.usage.completion_tokens > 0);
    const url = engine.url;
    engine.stop();
    await wait(500);
    await assert.rejects(
      fetch(url + "/health", { signal: AbortSignal.timeout(2000) }),
    );
  },
);
const archives = process.env.BASALT_ARCHIVES;
test(
  "pinned Windows packages extract into the expected layout",
  { skip: !archives },
  async (t) => {
    const dir = tmp(t);
    for (const [i, spec] of dependencies.entries()) {
      const source = path.join(archives, spec.file);
      const signal = new AbortController().signal;
      assert.equal(await download(archives, spec, signal, () => {}), source);
      await extract(source, dir, selectors[i], signal);
    }
    for (const file of [
      "bin/basalt.exe",
      "bin/cublas64_13.dll",
      "bin/cublasLt64_13.dll",
      "uv.exe",
      "pyproject.toml",
      "uv.lock",
      "serve/config.py",
    ])
      assert.ok(fs.existsSync(path.join(dir, file)), file);
  },
);

test("folder scans replace stale entries, retain external imports and group split packs", async (t) => {
  const { scan, preferences } = require("../desktop/library.cjs");
  const a = tmp(t),
    b = tmp(t);
  const local = path.join(a, "first.basalt"),
    nested = path.join(b, "sub");
  const external = path.join(tmp(t), "imported.basalt");
  fs.mkdirSync(nested);
  for (const file of [local, external]) fs.writeFileSync(file, model());
  const prefs = preferences({
    dir: a,
    items: [{ file: local }, { file: external }],
  });
  assert.deepEqual(prefs.imports, [external]);
  assert.deepEqual(
    (await scan(prefs)).items.map((m) => m.name),
    ["first", "imported"],
  );
  fs.writeFileSync(path.join(nested, "split-01.basalt"), model(0, 1));
  fs.writeFileSync(path.join(b, "broken.basalt"), "bad");
  fs.writeFileSync(path.join(b, "download.basalt.part"), "half");
  prefs.dir = b;
  const before = await scan(prefs);
  assert.deepEqual(
    before.items.map((m) => m.file),
    [external],
  );
  assert.equal(before.skipped, 2);
  assert.equal(before.partials["download.basalt"], 4);
  fs.writeFileSync(path.join(nested, "split-02.basalt"), model(1));
  const result = await scan(prefs);
  assert.deepEqual(
    result.items.map((m) => [m.name, m.external, m.parts]),
    [
      ["split-01", false, 2],
      ["imported", true, 1],
    ],
  );
  prefs.hidden.push(result.items[0].file);
  assert.equal((await scan(prefs)).items.length, 1);
  prefs.dir = a;
  fs.unlinkSync(local);
  assert.deepEqual(
    (await scan(prefs)).items.map((m) => m.file),
    [external],
  );
  prefs.dir = path.dirname(external);
  assert.deepEqual(
    (await scan(prefs)).items.map((m) => m.external),
    [false],
  );
  prefs.dir = path.join(a, "missing");
  assert.equal((await scan(prefs)).unavailable, true);
  await assert.rejects(scan(prefs, AbortSignal.abort()), {
    name: "AbortError",
  });
});
test("public links resolve to pinned, safe single-file download targets", () => {
  const { parseRepo, selectPacks, urlFor } = require("../desktop/catalog.cjs");
  const target = parseRepo(
    "https://huggingface.co/example/model/blob/main/Model.basalt?download=1",
  );
  assert.deepEqual(target, {
    repo: "example/model",
    rev: "main",
    selected: "Model.basalt",
  });
  const data = {
    sha: "1".repeat(40),
    siblings: [
      "Model.basalt",
      "notes.md",
      "../evil.basalt",
      "nested/test.basalt",
      "CON.basalt",
      "backup.basalt",
    ].map((rfilename) => ({
      rfilename,
      size: 65536,
      lfs: { sha256: "2".repeat(64) },
    })),
  };
  data.siblings.push({ rfilename: "unverified.basalt", size: 65536 });
  const packs = selectPacks(target, data);
  assert.equal(packs.length, 1);
  assert.equal(
    urlFor(packs[0]),
    "https://huggingface.co/example/model/resolve/" +
      data.sha +
      "/Model.basalt",
  );
  assert.equal(selectPacks(parseRepo("example/model"), data).length, 2);
  for (const invalid of [
    "https://huggingface.co.example.org/o/r",
    "http://huggingface.co/o/r",
    "../repo",
    "https://example@huggingface.co/o/r",
  ])
    assert.throws(() => parseRepo(invalid));
});
test(
  "chat shows live engine throughput and keeps per-reply timing across final usage",
  { timeout: 5000 },
  async (t) => {
    let streamResponse,
      statusHits = 0;
    const server = http.createServer((req, res) => {
      if (req.url === "/status") {
        statusHits++;
        res.end(JSON.stringify({ busy: true, tokens_per_s: 36.4 }));
      } else {
        streamResponse = res;
        res.write('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n');
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const engine = new Engine("", "", () => {});
    engine.set({ phase: "ready", port: server.address().port });
    const chunks = [];
    const result = await engine.chat(
      { messages: [{ role: "user", content: "hello" }], maxTokens: 50 },
      (d) => {
        chunks.push(d);
        if (d.liveRate)
          streamResponse.end(
            'data: {"choices":[{"finish_reason":"stop"}],"timings":{"predicted_per_second":31.29}}\n\ndata: {"usage":{"completion_tokens":2}}\n\ndata: [DONE]\n\n',
          );
      },
    );
    assert.equal(chunks.map((x) => x.text).join(""), "hi");
    assert.equal(chunks.at(-1).liveRate, 36.4);
    assert.deepEqual(result, {
      reason: "stop",
      tokensPerSecond: 31.29,
      usage: { completion_tokens: 2 },
    });
    await wait(600);
    assert.equal(statusHits, 1);
  },
);
