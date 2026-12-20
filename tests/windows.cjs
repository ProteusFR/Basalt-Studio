// Run from the source directory on Windows after installing the engine.
// This never asks for a real model or touches a running Studio session.
const { Engine } = require("../desktop/engine.cjs");
const { folder, doctor, installed } = require("../desktop/runtime.cjs");
const fs = require("node:fs"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
fs.mkdirSync(".cache", { recursive: true });
const profile = fs.mkdtempSync(path.resolve(".cache/diagnostic-"));
const root = path.join(process.env.LOCALAPPDATA, "Basalt Studio", folder);
const engine = new Engine(root, profile, () => {});
(async () => {
  try {
    assert.equal(installed(root), true);
    const port = 19469;
    const test = await doctor(root, profile, [
      "--mock-engine",
      "--port",
      String(port),
    ]);
    assert.equal(test.ok, true, JSON.stringify(test.checks));
    await engine.start(
      path.join(profile, "test.basalt"),
      { port, gpu: "0", vision: false, kv: "auto", context: 8192 },
      ["--mock-engine"],
    );
    for (
      let i = 0;
      i < 200 && engine.state.phase !== "ready" && !engine.state.error;
      i++
    )
      await wait(150);
    assert.equal(engine.state.phase, "ready", engine.logs.join("\n"));
    let text = "";
    const result = await engine.chat(
      { messages: [{ role: "user", content: "Hello" }], maxTokens: 150 },
      (delta) => (text += delta.text),
    );
    assert.ok(text);
    assert.ok(result.usage.completion_tokens > 0);
    const url = engine.url;
    engine.stop();
    await wait(1000);
    await assert.rejects(
      fetch(url + "/health", { signal: AbortSignal.timeout(2000) }),
    );
    console.log("Windows smoke test passed");
  } finally {
    engine.stop();
    fs.rmSync(profile, { recursive: true });
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
