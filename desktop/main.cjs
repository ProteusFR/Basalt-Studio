const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  clipboard,
  session,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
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
const packs = require("./packs.json");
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
function add(file) {
  const model = inspect(file);
  library.items = [model, ...library.items.filter((m) => m.file !== file)];
  save(settings, library);
  update();
}
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    device = await hardware();
    free = await space(library.dir).catch(() => null);
    update();
  } finally {
    busy = false;
  }
}
function work(label, fn) {
  if (task) throw new Error("Another download or check is active.");
  if (engine.child || engine.starting)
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
    job = { label, step, done, total };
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
    case "directory": {
      if (task) return;
      const result = await dialog.showOpenDialog(win, {
        title: "Choose a model download folder",
        properties: ["openDirectory", "createDirectory"],
      });
      if (!result.canceled && !task) {
        library.dir = result.filePaths[0];
        save(settings, library);
        free = null;
        update();
        await refresh();
      }
      return;
    }
    case "import": {
      const result = await dialog.showOpenDialog(win, {
        title: "Choose a .basalt model or its first part",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Basalt model", extensions: ["basalt"] }],
      });
      for (const file of result.filePaths) add(file);
      return result.filePaths[0];
    }
    case "download": {
      const spec = packs.find((item) => item.file === arg);
      if (!spec) throw new Error("Unknown model.");
      return work(arg, async (signal, report) => {
        const file = await download(library.dir, spec, signal, report);
        add(file);
      });
    }
    case "forget":
      if (engine.state.file === arg && engine.child)
        throw new Error("Stop the model before removing it.");
      library.items = library.items.filter((m) => m.file !== arg);
      save(settings, library);
      update();
      return;
    case "start": {
      if (task) throw new Error("Wait for the current task to finish.");
      if (!ready) throw new Error("Set up the Basalt engine first.");
      const model = library.items.find((m) => m.file === arg.file);
      if (!model) throw new Error("Import a Basalt model first.");
      inspect(model.file);
      return engine.start(model.file, arg.prefs);
    }
    case "stop":
      engine.stop();
      return;
    case "chat":
      return engine.chat(arg, (delta) => send({ delta }));
    case "cancelChat":
      engine.cancel();
      return;
    case "copyKey":
      if (engine.key) clipboard.writeText(engine.key);
      return;
    case "modelsFolder":
      return shell.openPath(library.dir);
    case "dataFolder":
      return shell.openPath(profile);
    case "card": {
      const pack = packs.find((p) => p.file === arg);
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
  library = fs.existsSync(settings)
    ? JSON.parse(fs.readFileSync(settings, "utf8"))
    : { dir: path.join(app.getPath("home"), "Basalt Models"), items: [] };
  if (!fs.existsSync(settings)) fs.mkdirSync(library.dir, { recursive: true });
  ready = installed(root);
  engine = new Engine(root, profile, update);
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
  void refresh();
  monitor = setInterval(refresh, 3000);
  await win.loadFile(entry);
}
