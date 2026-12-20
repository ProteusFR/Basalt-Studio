const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  clipboard,
  safeStorage,
  session,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const { persistentKey } = require("./api.cjs");
const { inspect, Engine } = require("./engine.cjs");
const { download, space } = require("./download.cjs");
const {
  version,
  folder,
  installed,
  install,
  doctor,
  hardware,
} = require("./runtime.cjs");
const { packs, lookup, validateRemote, urlFor } = require("./catalog.cjs");
const { key, inside, preferences, scan } = require("./library.cjs");
let extra = [],
  locations,
  scanner;
function getPack(arg) {
  return typeof arg === "string"
    ? packs.find((p) => p.file === arg)
    : extra.find(
        (p) =>
          p.file === arg?.file &&
          p.revision === arg?.revision &&
          p.repo === arg?.repo,
      );
}
const entry = path.join(__dirname, "index.html");
// Honor explicit proxy settings for internet downloads. Keep loopback traffic local.
if (process.env.HTTPS_PROXY || process.env.https_proxy) {
  const bypass = [
    process.env.no_proxy || process.env.NO_PROXY,
    "127.0.0.1",
    "localhost",
  ]
    .filter(Boolean)
    .join(",");
  require("node:http").setGlobalProxyFromEnv?.({
    ...process.env,
    NO_PROXY: bypass,
    no_proxy: bypass,
  });
}
const profile = path.join(
  process.env.LOCALAPPDATA || app.getPath("appData"),
  "Basalt Studio",
);
const root = path.join(profile, folder);
const chats = path.join(profile, "chats");
const settings = path.join(profile, "library.json");
app.setPath("userData", profile);
app.setAppUserModelId("local.basalt.studio");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    win?.restore();
    win?.focus();
  });
  app
    .whenReady()
    .then(boot)
    .catch((error) => {
      dialog.showErrorBox("Basalt Studio", String(error));
      app.quit();
    });
}
let win,
  engine,
  task,
  device,
  library,
  free,
  checks,
  ready,
  job,
  error,
  monitor,
  busy,
  quitting = false;
const send = (event) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
    win.webContents.send("update", event);
};
const snapshot = () => ({
  device,
  checks,
  ready,
  version,
  library,
  engine: engine.state,
  logs: engine.logs.slice(-50),
  free,
  job,
  error,
});
const update = () => send({ state: snapshot() });
function save(file, data) {
  fs.writeFileSync(file + ".new", JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(file + ".new", file);
}
async function rescan() {
  scanner?.abort();
  const current = (scanner = new AbortController());
  const dir = locations.dir;
  library = { ...library, dir, scanning: true };
  update();
  try {
    const result = await scan(locations, current.signal);
    const remaining = await space(dir).catch(() => null);
    if (current !== scanner) return;
    library = result;
    free = remaining;
  } catch (e) {
    if (!current.signal.aborted) throw e;
  } finally {
    if (current === scanner) {
      library.scanning = false;
      update();
    }
  }
}
async function add(files, manual) {
  for (const file of files) inspect(file);
  const ids = new Set(files.map(key));
  locations.hidden = locations.hidden.filter((f) => !ids.has(key(f)));
  if (manual)
    for (const file of files) {
      if (
        !inside(locations.dir, file) &&
        !locations.imports.some((f) => key(f) === key(file))
      )
        locations.imports.push(file);
    }
  save(settings, locations);
  await rescan();
}
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    device = await hardware();
    const dir = library.dir;
    const remaining = await space(dir).catch(() => null);
    if (dir === library.dir) free = remaining;
    update();
  } finally {
    busy = false;
  }
}
function work(label, fn, model = false) {
  if (task) throw new Error("Another download or check is active.");
  if (!model && (engine.child || engine.starting))
    throw new Error(
      "Stop the server before running setup or downloading a pack.",
    );
  error = null;
  const controller = (task = new AbortController());
  let previous = 0;
  function report(step, done, total) {
    const now = Date.now();
    if (step === job?.step && now - previous < 225 && done !== total) return;
    previous = now;
    job = { label, step, done, total, model };
    update();
  }
  report("Preparing");
  Promise.resolve()
    .then(() => fn(controller.signal, report))
    .catch((e) => {
      if (!controller.signal.aborted) error = String(e.message).slice(-1800);
    })
    .finally(() => {
      task = null;
      job = null;
      ready = installed(root);
      update();
      void refresh();
    });
}
function chatPath(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid chat ID");
  return path.join(chats, id + ".json");
}
async function run(name, arg) {
  switch (name) {
    case "load": {
      const history = [];
      for (const file of fs
        .readdirSync(chats)
        .filter((n) => n.endsWith(".json"))) {
        try {
          const { title, id, time } = JSON.parse(
            fs.readFileSync(path.join(chats, file), "utf8"),
          );
          history.push({ title, id, time });
        } catch {
          error =
            "Could not read " + file + ". Original kept in the chats folder.";
        }
      }
      return { state: snapshot(), history, packs };
    }
    case "save":
      save(chatPath(arg.id), arg);
      return;
    case "read":
      return JSON.parse(fs.readFileSync(chatPath(arg), "utf8"));
    case "delete":
      fs.unlinkSync(chatPath(arg));
      return;
    case "refresh":
      return refresh();
    case "dismiss":
      error = null;
      update();
      return;
    case "setup":
    case "doctor":
      return work("Basalt " + version, async (signal, report) => {
        checks = null;
        if (name === "setup") await install(root, signal, report);
        signal.throwIfAborted();
        ready = installed(root);
        report("Checking the driver, GPU and server");
        checks = await doctor(root, library.dir, ["--port", String(arg)]);
      });
    case "cancel":
      task?.abort();
      return;
    case "scan":
      return rescan();
    case "directory": {
      if (task) return;
      const result = await dialog.showOpenDialog(win, {
        title: "Choose a Basalt model folder",
        properties: ["openDirectory", "createDirectory"],
      });
      if (!result.canceled && !task) {
        locations.dir = result.filePaths[0];
        save(settings, locations);
        free = null;
        library = { dir: locations.dir, items: [] };
        await rescan();
        return true;
      }
      return;
    }
    case "import": {
      const result = await dialog.showOpenDialog(win, {
        title: "Choose a .basalt model or its first part",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Basalt model", extensions: ["basalt"] }],
      });
      if (result.filePaths.length) await add(result.filePaths, true);
      return result.filePaths[0];
    }
    case "lookup":
      extra = await lookup(arg);
      return extra;
    case "download": {
      const spec = getPack(arg);
      if (!spec) throw Error("Select the pack again.");
      const dir = library.dir;
      return work(
        spec.file,
        async (signal, report) => {
          try {
            if (!packs.includes(spec)) await validateRemote(spec, signal);
            const file = await download(
              dir,
              { ...spec, url: urlFor(spec) },
              signal,
              report,
            );
            await add([file], false);
          } catch (e) {
            await rescan();
            throw e;
          }
        },
        true,
      );
    }
    case "forget":
      if (
        engine.state.models?.some((m) => m.file === arg) &&
        (engine.child || engine.starting)
      )
        throw new Error("Stop the model before removing it.");
      if (!library.items.some((m) => m.file === arg)) return;
      locations.imports = locations.imports.filter((f) => key(f) !== key(arg));
      if (inside(locations.dir, arg)) locations.hidden.push(arg);
      save(settings, locations);
      await rescan();
      return;
    case "estimate": {
      const file = library.items.find((m) => m.file === arg.file)?.file;
      if (!file || !ready || (task && !job?.model))
        throw Error("Install Basalt and select a local pack first.");
      const pack = inspect(file);
      const model = require("./engine.cjs").config(file, arg.prefs).models[0];
      const { plan, contextFor } = require("./api.cjs");
      const signal = AbortSignal.timeout(60000);
      let memory = await plan(root, model, signal);
      if (!model["max-context"]) {
        model["max-context"] = contextFor(memory) ?? 8192;
        memory = await plan(root, model, signal);
      }
      return { memory, parts: pack.parts, guard: model["ram-reserve-mib"] };
    }
    case "startApi":
    case "start": {
      if (task && !job?.model)
        throw new Error("Wait for the current task to finish.");
      if (!ready) throw new Error("Set up the Basalt engine first.");
      const primary =
        name === "startApi"
          ? null
          : library.items.find((m) => m.file === arg.file)?.file;
      if (primary === undefined)
        throw new Error("Import a Basalt model first.");
      const selected = new Set(arg.prefs.apiModels || []);
      const extras = library.items
        .filter((m) => m.file !== primary && selected.has(m.file))
        .map((m) => m.file);
      if (!primary && !extras.length)
        throw Error("Check at least one API model in Models.");
      if (primary) inspect(primary);
      for (const file of extras) inspect(file);
      const savedKey =
        arg.prefs.auth === "fixed" ? persistentKey(profile, safeStorage) : null;
      return engine.start(primary, arg.prefs, [], extras, savedKey);
    }
    case "refreshApi":
      return engine.refreshApi(arg);
    case "selectChat":
      return engine.selectChat(arg);
    case "unload":
      return engine.unload(arg);
    case "stop":
      engine.stop();
      return;
    case "chat": {
      // The final IPC reply can overtake queued streaming events. Always
      // return the full answer so the saved turn includes its last tokens.
      let text = "",
        thinking = "";
      const result = await engine.chat(arg, (delta) => {
        text += delta.text || "";
        thinking += delta.thinking || "";
        send({ delta: { ...delta, requestId: arg.requestId } });
      });
      return { ...result, text, thinking };
    }
    case "cancelChat":
      engine.cancel();
      return;
    case "copyKey":
      if (!engine.key) throw Error("No API key is active.");
      clipboard.writeText(engine.key);
      return true;
    case "copyFixed":
      clipboard.writeText(persistentKey(profile, safeStorage));
      return true;
    case "replaceKey":
      if (engine.child || engine.starting)
        throw Error("Stop the server to replace the key.");
      persistentKey(profile, safeStorage, true);
      return true;
    case "copy":
      if (typeof arg !== "string" || !arg.length)
        throw Error("Nothing to copy.");
      clipboard.writeText(arg);
      return true;
    case "modelsFolder":
      return shell.openPath(library.dir);
    case "dataFolder":
      return shell.openPath(profile);
    case "card": {
      const pack = getPack(arg);
      if (pack)
        return shell.openExternal("https://huggingface.co/" + pack.repo);
      return;
    }
    case "docs": {
      const urls = {
        basalt: "https://github.com/jesdga95/basalt/tree/v0.10.0",
        strata: "https://github.com/Niko1221/Strata",
        driver: "https://www.nvidia.com/en-us/drivers/",
        cuda: "https://docs.nvidia.com/cuda/eula/index.html",
        models:
          "https://github.com/jesdga95/basalt/blob/v0.10.0/docs/models/index.md",
      };
      if (Object.hasOwn(urls, arg)) return shell.openExternal(urls[arg]);
      return;
    }
    default:
      throw new Error("Unsupported request.");
  }
}
async function boot() {
  fs.mkdirSync(chats, { recursive: true });
  const stored = fs.existsSync(settings)
    ? JSON.parse(fs.readFileSync(settings, "utf8"))
    : { dir: path.join(app.getPath("home"), "Basalt Models"), items: [] };
  locations = preferences(stored);
  library = { dir: locations.dir, items: [] };
  if (!fs.existsSync(settings)) fs.mkdirSync(library.dir, { recursive: true });
  ready = installed(root);
  engine = new Engine(root, profile, update);
  engine.removeKeyFile();
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  win = new BrowserWindow({
    width: 1320,
    height: 875,
    minWidth: 920,
    minHeight: 660,
    backgroundColor: "#f9fafb",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  ipcMain.handle("studio", async (e, name, arg) => {
    if (
      e.sender !== win.webContents ||
      e.senderFrame?.url !== pathToFileURL(entry).href
    )
      throw new Error("Untrusted page");
    try {
      return { data: await run(name, arg) };
    } catch (e) {
      return { error: e.message };
    }
  });
  win.on("close", (event) => {
    if (!quitting && (task || engine.child)) {
      const answer = dialog.showMessageBoxSync(win, {
        type: "question",
        buttons: ["Keep open", "Quit Studio"],
        defaultId: 0,
        cancelId: 0,
        message: "Quit Basalt Studio?",
        detail:
          "The local server will stop. You can resume partial downloads later.",
      });
      if (answer !== 1) {
        event.preventDefault();
        return;
      }
    }
    quitting = true;
    clearInterval(monitor);
    task?.abort();
    engine.stop();
  });
  win.once("ready-to-show", () => win.show());
  void rescan().catch((e) => {
    error = e.message;
    update();
  });
  void refresh();
  monitor = setInterval(refresh, 3000);
  await win.loadFile(entry);
}
