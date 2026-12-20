import { _electron } from "playwright-core";
import { resolve } from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createPackage } from "@electron/asar";
const home = fs.mkdtempSync(resolve(".cache/desktop-"));
const asar = resolve(home, "app.asar");
await createPackage("dist", asar);
const app = await _electron.launch({
  executablePath: process.env.ELECTRON,
  args: ["--disable-gpu", "--ozone-platform=headless", asar],
  env: { ...process.env, HOME: home, LOCALAPPDATA: home },
  timeout: 15000,
});
try {
  const page = await app.firstWindow({ timeout: 15000 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  await page.waitForLoadState();
  console.log(
    page.url(),
    (await page.locator("body").innerText()).slice(0, 200),
  );
  await page
    .getByText("Install engine", { exact: true })
    .waitFor({ timeout: 6000 });
  assert.equal(await page.evaluate(() => window.require), undefined);
  await page.getByText("Browse models", { exact: true }).click();
  assert.equal(await page.locator(".pack").count(), 26);
  await page.screenshot({ path: ".cache/electron.png" });
  const result = await page.evaluate(async () => {
    const chat = {
      id: crypto.randomUUID(),
      title: "Hello",
      time: Date.now(),
      messages: [],
    };
    await window.studio.run("save", chat);
    const reply = await window.studio.run("read", chat.id);
    await window.studio.run("delete", chat.id);
    return reply.data.title;
  });
  assert.equal(result, "Hello");
  assert.deepEqual(errors, []);
  console.log("Packaged Electron with real IPC passed");
} finally {
  await app.close();
  fs.rmSync(home, { recursive: true, force: true });
}
