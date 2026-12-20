// Linux integration test. Isolate the app profile and replace only the engine
// launcher, using the Basalt source tree's own swap-capable test engines.
import { _electron } from "playwright-core";
import { createPackage } from "@electron/asar";
import { resolve, dirname } from "node:path";
import fs from "node:fs";
import net from "node:net";
import assert from "node:assert/strict";
import runtime from "../desktop/runtime.cjs";
const home = fs.mkdtempSync(resolve(".cache/router-"));
const profile = resolve(home, "Basalt Studio");
const root = resolve(profile, runtime.folder);
const models = resolve(home, "Basalt Models");
const pack = Buffer.alloc(65536);
pack.write("BASALTMF");
pack.writeUInt32LE(2, 8);
pack.writeBigUInt64LE(65536n, 16);
fs.mkdirSync(models);
for (const id of ["A", "B"])
  fs.writeFileSync(resolve(models, id + ".basalt"), pack);
for (const item of [
  "bin/basalt.exe",
  "bin/cublas64_13.dll",
  "bin/cublasLt64_13.dll",
  "serve/config.py",
  ".venv/Scripts/python.exe",
  "installed.txt",
]) {
  const dest = resolve(root, item);
  fs.mkdirSync(dirname(dest), { recursive: true });
  fs.writeFileSync(dest, "");
}
fs.writeFileSync(
  runtime.bin(root),
  '#!/bin/sh\nexec "$BASALT_TEST_ROOT/.venv/bin/python" "$ROUTER_TEST" "$@"\n',
  { mode: 0o700 },
);
const asar = resolve(home, "app.asar");
await createPackage("dist", asar);
const port = await new Promise((r) => {
  const listener = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = listener.address();
    listener.close(() => r(port));
  });
});
const app = await _electron.launch({
  executablePath: process.env.ELECTRON,
  args: ["--disable-gpu", "--ozone-platform=headless", asar],
  env: {
    ...process.env,
    HOME: home,
    LOCALAPPDATA: home,
    ROUTER_TEST: resolve("tests/router.py"),
    BASALT_SOURCE: resolve(process.env.BASALT_SOURCE),
    BASALT_TEST_ROOT: resolve(process.env.BASALT_TEST_ROOT),
  },
  timeout: 15000,
});
const page = await app.firstWindow();
page.setDefaultTimeout(7500);
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
const click = (name) => btn(name).click();
const row = (id) =>
  page
    .locator(".apiEntry")
    .filter({ has: page.getByText(id, { exact: true }) });
const status = (id, label) =>
  row(id).getByText(label, { exact: true }).waitFor();
const side = (label) =>
  page.locator(".navitem.engine").getByText(label, { exact: true }).waitFor();
const url = "http://127.0.0.1:" + port + "/v1";
const errors = [];
page.on("pageerror", (err) => errors.push(err.message));
const cfg = () =>
  JSON.parse(fs.readFileSync(resolve(profile, "basalt_config.json")));
const refresh = async () => {
  await page
    .getByText("API refreshed", { exact: true })
    .waitFor({ state: "hidden" });
  await click("Refresh API");
  await page
    .getByText("API refreshed", { exact: true })
    .waitFor({ timeout: 15000 });
  assert.equal(cfg().server.port, port);
  const key = await app.evaluate(({ clipboard }) => clipboard.readText());
  const res = await fetch(url + "/models", { headers: { "x-api-key": key } });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).data.map((r) => r.id).sort(), ["A", "B"]);
};
async function ask(id) {
  const key = await app.evaluate(({ clipboard }) => clipboard.readText());
  const res = await fetch(url + "/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: id,
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 64,
    }),
  });
  const reply = await res.json();
  assert.equal(res.status, 200, JSON.stringify(reply));
  assert.equal(reply.model, id);
}
try {
  await click("Settings");
  await page.getByLabel("API port").fill(String(port));
  await click("Models");
  await page.getByLabel("Context", { exact: true }).selectOption("8192");
  assert.ok(await btn("Start API").isDisabled());
  await click("Select all");
  await click("Start API");
  await status("A", "On demand");
  await status("B", "On demand");
  await side("Local API");
  assert.equal(
    JSON.parse(fs.readFileSync(resolve(profile, "basalt_config.json"))).server
      .lazy,
    true,
  );
  assert.equal((await fetch(url + "/models")).status, 401);
  await click("Copy API key");
  await page.getByText("API key copied", { exact: true }).waitFor();
  await page.screenshot({ path: ".cache/lazy.png" });
  await click("Models");
  const ctx = page.getByLabel("Context", { exact: true });
  const kv = page.getByLabel("KV cache", { exact: true });
  const guard = page.getByLabel("RAM guard (MiB)");
  assert.equal(await guard.inputValue(), "2048");
  const help = page.getByRole("tooltip");
  await page.getByText("RAM guard", { exact: true }).hover();
  await help.waitFor();
  assert.match(await help.innerText(), /stop a request/);
  await ctx.hover();
  await help.waitFor({ state: "hidden" });
  await guard.focus();
  await help.waitFor();
  await page.screenshot({ path: ".cache/guardHelp.png" });
  await guard.press("Escape");
  await help.waitFor({ state: "hidden" });
  await guard.fill("0");
  await page.getByText(/RAM guard disabled/).waitFor();
  await click("Reset to 2048 MiB");
  await guard.fill("1024");
  await page.getByText("Changes pending").waitFor();
  await click("Undo changes");
  assert.equal(await guard.inputValue(), "2048");
  await guard.fill("1024");
  await refresh();
  assert.ok(cfg().models.every((m) => m["ram-reserve-mib"] === 1024));
  const vision = page.getByRole("checkbox", { name: "Vision", exact: true });
  await ctx.selectOption("16384");
  await kv.selectOption("int8");
  await vision.check();
  await page.getByText("Changes pending").waitFor();
  await click("Undo changes");
  assert.equal(await ctx.inputValue(), "8192");
  assert.equal(await kv.inputValue(), "auto");
  assert.equal(await vision.isChecked(), false);
  await ctx.selectOption("16384");
  await kv.selectOption("int8");
  await vision.check();
  await page.screenshot({ path: ".cache/refresh.png" });
  await refresh();
  assert.ok(
    cfg().models.every((m) => m["max-context"] === 16384 && m.kv === "int8"),
  );
  assert.equal(cfg().models[0].vision, "dynamic");
  assert.equal(cfg().server.lazy, true);
  await click("Monitor");
  await status("A", "On demand");
  await status("B", "On demand");
  await ask("B");
  await status("B", "Loaded");
  await side("B");
  await status("A", "On demand");
  await click("Unload");
  await status("B", "On demand");
  await side("Local API");
  await ask("A");
  await side("A");
  await click("Stop API");
  await click("Models");
  await page
    .locator(".pack")
    .filter({ has: page.getByText("A", { exact: true }) })
    .getByText("Load", { exact: true })
    .click();
  await side("A");
  await click("Monitor");
  await status("A", "Loaded");
  await click("Copy API key");
  await page.getByText("API key copied", { exact: true }).waitFor();
  await ask("B");
  await side("B");
  await status("B", "Loaded");
  await status("A", "On demand");
  await page.screenshot({ path: ".cache/swapped.png" });
  await click("Models");
  await page
    .locator(".pack")
    .filter({ has: page.getByText("B", { exact: true }) })
    .getByText("Loaded")
    .waitFor();
  await page
    .locator(".pack")
    .filter({ has: page.getByText("A", { exact: true }) })
    .getByText("On demand")
    .waitFor();
  await ctx.selectOption("32768");
  await kv.selectOption("fp16");
  await vision.uncheck();
  await refresh();
  assert.equal(cfg().models[0].alias, "B");
  assert.ok(cfg().models.every((m) => m["ram-reserve-mib"] === 1024));
  assert.ok(
    cfg().models.every(
      (m) => m["max-context"] === 32768 && m.kv === "fp16" && !m.vision,
    ),
  );
  await side("B");
  await ctx.selectOption("1048576");
  await click("Refresh API");
  await page
    .getByText(/Previous API settings restored/)
    .waitFor({ timeout: 15000 });
  assert.equal(cfg().models[0]["max-context"], 32768);
  await click("Dismiss");
  await click("Undo changes");
  assert.equal(await ctx.inputValue(), "32768");
  await side("B");
  await ask("B");
  await click("New chat");
  assert.equal(await page.getByLabel("Studio chat model").inputValue(), "A");
  await page.getByLabel("Message", { exact: true }).fill("Hello");
  await click("Send");
  await page.getByText("answer of A", { exact: false }).waitFor();
  await side("A");
  await click("Monitor");
  await click("Run benchmark");
  await page.getByText(/s total/).waitFor();
  await click("Chat");
  await page.getByLabel("Studio chat model").selectOption("B");
  await click("Monitor");
  await status("A", "Loaded");
  await status("B", "On demand");
  await click("Stop API");
  assert.deepEqual(errors, []);
  console.log(
    "Packaged app passed lazy and loaded refresh, session key retention, authenticated external /v1/messages, unload, A to B swap and Studio chat return.",
  );
} catch (err) {
  console.error(
    (await page.locator("body").innerText()).slice(0, 1400),
    (
      await page.evaluate(
        async () => (await window.studio.run("load")).data.state.logs,
      )
    ).slice(-6),
  );
  throw err;
} finally {
  await page.evaluate(() => window.studio.run("stop")).catch(() => {});
  await app.close();
  fs.rmSync(home, { recursive: true, force: true });
}
