import { createHash } from "node:crypto";
import { _electron } from "playwright-core";
import { resolve } from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createPackage } from "@electron/asar";
const home = fs.mkdtempSync(resolve(".cache/desktop-"));
const initial = resolve(home, "Basalt Models"),
  second = resolve(home, "other"),
  nested = resolve(second, "nested");
const model = Buffer.alloc(65536);
model.write("BASALTMF");
model.writeUInt32LE(2, 8);
model.writeBigUInt64LE(65536n, 16);
fs.mkdirSync(initial);
fs.mkdirSync(nested, { recursive: true });
fs.writeFileSync(resolve(initial, "Local.basalt"), model);
fs.writeFileSync(resolve(nested, "Nested.basalt"), model);
const asar = resolve(home, "app.asar");
await createPackage("dist", asar);
const app = await _electron.launch({
  executablePath: process.env.ELECTRON,
  args: [
    "--password-store=basic",
    "--disable-gpu",
    "--ozone-platform=headless",
    asar,
  ],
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
  await page
    .getByRole("button", { name: "Download models", exact: true })
    .click();
  assert.equal(await page.locator(".pack").count(), 26);
  await page.screenshot({ path: ".cache/electron.png" });
  page.setDefaultTimeout(5000);
  const chooseFolder = async (dir) => {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
    }, dir);
    await page.getByRole("button", { name: "Change folder" }).click();
  };
  await page.getByRole("button", { name: "Models", exact: true }).click();
  const names = () => page.locator(".pack strong").allTextContents();
  await page.getByText("Local", { exact: true }).waitFor();
  await page.getByLabel("Find models").fill("Local");
  await chooseFolder(second);
  await page.getByText("Nested", { exact: true }).waitFor();
  assert.deepEqual(await names(), ["Nested"]);
  assert.equal(
    JSON.parse(fs.readFileSync(resolve(home, "Basalt Studio", "library.json")))
      .dir,
    second,
  );
  fs.renameSync(
    resolve(nested, "Nested.basalt"),
    resolve(second, "Updated.basalt"),
  );
  await page.getByLabel("Rescan model folder").click();
  await page.getByText("Updated", { exact: true }).waitFor();
  assert.deepEqual(await names(), ["Updated"]);
  await chooseFolder(initial);
  await page.getByText("Local", { exact: true }).waitFor();
  assert.deepEqual(await names(), ["Local"]);
  // Substitute just the remote HTTP responses. The IPC bridge, range check,
  // file transfer, SHA-256 verification and folder rescan all run in Studio.
  await app.evaluate((_, hash) => {
    const revision = "f".repeat(40);
    globalThis.fetch = async (url, options) => {
      if (url === "https://huggingface.co/api/models/demo/model?blobs=true")
        return Response.json({
          sha: revision,
          siblings: [
            {
              rfilename: "Downloaded.basalt",
              size: 65536,
              lfs: { sha256: hash },
            },
          ],
        });
      if (
        url !==
        "https://huggingface.co/demo/model/resolve/" +
          revision +
          "/Downloaded.basalt"
      )
        throw Error("Unexpected URL");
      const file = Buffer.alloc(65536);
      file.write("BASALTMF");
      file.writeUInt32LE(2, 8);
      file.writeBigUInt64LE(65536n, 16);
      if (options.headers.Range === "bytes=0-63")
        return new Response(file.subarray(0, 64), {
          status: 206,
          headers: {
            "Content-Length": "64",
            "Content-Range": "bytes 0-63/65536",
          },
        });
      await new Promise((resolve) => setTimeout(resolve, 900));
      return new Response(file);
    };
  }, createHash("sha256").update(model).digest("hex"));
  await page
    .getByRole("button", { name: "Download models", exact: true })
    .click();
  await page.getByLabel("Hugging Face model link").fill("demo/model");
  await page.getByRole("button", { name: "Find packs" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Download / })
    .click();
  await page.evaluate(async () => {
    const send = (n, a) => window.studio.run(n, a);
    const packs = (await send("load")).data.packs;
    await send("download", packs[0].file);
    await send("download", packs[1].file);
    await send("queue", { action: "first", file: packs[1].file });
    const { queue } = (await send("load")).data.state;
    if (queue[0] !== packs[1].file) throw Error("Queue order");
    await send("queue", { action: "clear" });
  });
  await page.getByRole("heading", { name: "Model library" }).waitFor();
  await page.getByText("Downloaded", { exact: true }).waitFor();
  assert.deepEqual(await names(), ["Downloaded", "Local"]);
  assert.deepEqual(
    fs.readFileSync(resolve(initial, "Downloaded.basalt")),
    model,
  );
  await page.getByLabel("Include Downloaded in API").check();
  await page.getByLabel("Context", { exact: true }).selectOption("auto");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("API key", { exact: true }).selectOption("none");
  await page.getByText(/Any local user/).waitFor();
  await page.getByLabel("API key", { exact: true }).selectOption("fixed");
  // This isolated headless Linux test has no system keyring. Windows uses DPAPI.
  await app.evaluate(({ safeStorage }) => {
    if (process.platform === "linux")
      safeStorage.setUsePlainTextEncryption(true);
  });
  const copyFixed = async () => {
    await app.evaluate(({ clipboard }) => clipboard.clear());
    await page.getByRole("button", { name: "Copy saved key" }).click();
    await page.getByText("API key copied", { exact: true }).waitFor();
    const key = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(key, /^[0-9a-f]{64}$/);
    return key;
  };
  const initialKey = await copyFixed();
  assert.ok(
    !fs
      .readFileSync(resolve(home, "Basalt Studio", "api-key.bin"))
      .includes(initialKey),
  );
  assert.equal(await copyFixed(), initialKey);
  await page.getByRole("button", { name: "Replace key" }).click();
  await page.getByRole("button", { name: "Generate new key" }).click();
  await page.getByText("New key saved", { exact: true }).waitFor();
  assert.notEqual(await copyFixed(), initialKey);
  await page.getByLabel("Thinking level").selectOption("high");
  await page.getByLabel("API Top P").fill("0.85");
  await page.evaluate(async () => {
    await window.studio.run("save", {
      id: crypto.randomUUID(),
      title: "Clipboard check",
      time: Date.now(),
      messages: [
        { role: "user", text: "Can I copy?" },
        { role: "assistant", model: "model", text: "**Ready** 🏔️\nLine 2." },
      ],
    });
  });
  await page.reload();
  await page.getByText("Clipboard check", { exact: true }).click();
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("prefs")),
  );
  assert.equal(saved.auth, "fixed");
  assert.equal(saved.context, "auto");
  assert.deepEqual(saved.apiModels, [resolve(initial, "Downloaded.basalt")]);
  assert.deepEqual(saved.apiDefaults, {
    "reasoning-effort": "high",
    "top-p": 0.85,
  });
  for (const [index, text] of [
    "Can I copy?",
    "**Ready** 🏔️\nLine 2.",
  ].entries()) {
    await page.getByLabel("Copy message").nth(index).click();
    await page.getByText("Message copied", { exact: true }).waitFor();
    assert.equal(
      await app.evaluate(({ clipboard }) => clipboard.readText()),
      text,
    );
  }
  const output = resolve(home, "export.md");
  await app.evaluate(({ dialog }, dest) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [dest],
    });
  }, output);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByText("Chat exported").waitFor();
  assert.match(fs.readFileSync(output, "utf8"), /Can I copy/);
  const loaded = await page.evaluate(async (saved) => {
    const x = await window.studio.run("exportSettings", saved);
    if (!x.data) throw Error(x.error);
    return (await window.studio.run("importSettings")).data;
  }, saved);
  assert.deepEqual(loaded.apiDefaults, saved.apiDefaults);
  assert.equal(loaded.auth, undefined);
  assert.equal(loaded.apiModels, undefined);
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
