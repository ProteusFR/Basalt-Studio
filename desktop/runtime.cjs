const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile, execFileSync } = require("node:child_process");
const { promisify } = require("node:util");
const execute = promisify(execFile);
const { download, extract, space } = require("./download.cjs");

const version = "0.10.0";
const folder = "basalt-v" + version + "-windows-x64";
const dependencies = [
  {
    file: "Basalt.zip",
    url:
      "https://github.com/jesdga95/basalt/releases/download/v" +
      version +
      "/" +
      folder +
      ".zip",
    bytes: 98286673,
    sha256: "4b73a23ae413702caa71bf60c27fcbc089a5cdb1756b135b4dc9d1ab848a19b6",
  },
  {
    file: "cuBLAS.zip",
    url: "https://developer.download.nvidia.com/compute/cuda/redist/libcublas/windows-x86_64/libcublas-windows-x86_64-13.1.0.3-archive.zip",
    bytes: 403672823,
    sha256: "4ac4847bbe4f7709b244956fcfc32197a2954ee70b155cb67eebd9ee26f7e339",
  },
  {
    file: "uv.zip",
    url: "https://files.pythonhosted.org/packages/bf/58/06a44d31faa6c149eb8ff52b5f8788a1a7ab49a99600d648c49c96d0f53d/uv-0.14.0-py3-none-win_amd64.whl",
    bytes: 15904029,
    sha256: "bf2aa77b0798ddc74520593c4a89f37deca603761eec08a792587a934f42ecb3",
  },
];
const selectors = [
  (s) => (s.startsWith(folder + "/") ? s.slice(folder.length + 1) : null),
  (s) =>
    s.endsWith("/LICENSE")
      ? "cuBLAS-LICENSE.txt"
      : /\/bin\/x64\/cublas(Lt)?64_13\.dll$/.test(s)
        ? "bin/" + path.basename(s)
        : null,
  (s) =>
    s.endsWith("/scripts/uv.exe")
      ? "uv.exe"
      : s.includes("/licenses/")
        ? "uv-" + path.basename(s)
        : null,
];
const bin = (root) =>
  path.join(
    root,
    "bin",
    process.platform === "win32" ? "basalt.exe" : "basalt",
  );
const installed = (root) =>
  [
    "bin/basalt.exe",
    "bin/cublas64_13.dll",
    "bin/cublasLt64_13.dll",
    "serve/config.py",
    ".venv/Scripts/python.exe",
    "installed.txt",
  ].every((file) => fs.existsSync(path.join(root, file)));

const childOptions = (root) => ({
  cwd: root,
  windowsHide: true,
  env: {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONUNBUFFERED: "1",
    PYTHONNOUSERSITE: "1",
    PYTHONPATH: "",
    PYTHONHOME: "",
    VIRTUAL_ENV: "",
    PATH: path.join(root, "bin") + path.delimiter + process.env.PATH,
  },
});
function terminate(child) {
  if (!child?.pid || child.exitCode != null || child.signalCode != null) return;
  if (process.platform === "win32") {
    try {
      execFileSync(
        path.join(process.env.SystemRoot, "System32", "taskkill.exe"),
        ["/pid", String(child.pid), "/t", "/f"],
        { windowsHide: true, timeout: 6000, stdio: "ignore" },
      );
      return;
    } catch {}
  }
  child.kill();
}

const versions = [version, "0.9.0"];
function releaseFor(selected) {
  if (!versions.includes(selected)) throw Error("Unknown Basalt version.");
  if (selected === version) return { folder, dependencies, selectors };
  const name = "basalt-v0.9.0-windows-x64";
  return {
    folder: name,
    dependencies: [
      {
        file: "Basalt.zip",
        url:
          "https://github.com/jesdga95/basalt/releases/download/v0.9.0/" +
          name +
          ".zip",
        bytes: 96839802,
        sha256:
          "7fef245fec8d8a5e75df2b5723fc55007305eed248485e1001aec667b23b5685",
      },
      ...dependencies.slice(1),
    ],
    selectors: [
      (s) => (s.startsWith(name + "/") ? s.slice(name.length + 1) : null),
      ...selectors.slice(1),
    ],
  };
}
async function install(root, signal, report, version = "0.10.0") {
  const { dependencies, selectors } = releaseFor(version);
  await fs.promises.mkdir(root, { recursive: true });
  const cache = path.join(root, "downloads");
  if ((await space(root)) < 2 * 2 ** 30)
    throw new Error("Free at least 2 GiB on the Windows drive for setup.");
  await fs.promises.rm(path.join(root, "installed.txt"), { force: true });
  for (let i = 0; i < dependencies.length; i++) {
    const spec = dependencies[i];
    const archive = await download(cache, spec, signal, report);
    report("Unpacking " + spec.file);
    await extract(archive, root, selectors[i], signal);
  }
  signal.throwIfAborted();
  report("Setting up private Python and server packages");
  const options = childOptions(root);
  Object.assign(options.env, {
    UV_PYTHON_INSTALL_DIR: path.join(root, "python"),
    UV_CACHE_DIR: path.join(root, "cache"),
    UV_PROJECT_ENVIRONMENT: path.join(root, ".venv"),
    UV_PYTHON_DOWNLOADS: "automatic",
  });
  const sync = execute(
    path.join(root, "uv.exe"),
    [
      "sync",
      "--frozen",
      "--managed-python",
      "--python",
      "3.13",
      "--no-config",
      "--no-progress",
      "--link-mode",
      "copy",
    ],
    { ...options, timeout: 20 * 60 * 1000 },
  );
  const stop = () => terminate(sync.child);
  signal.addEventListener("abort", stop, { once: true });
  try {
    await sync;
  } finally {
    signal.removeEventListener("abort", stop);
  }
  signal.throwIfAborted();
  report("Finishing setup");
  await fs.promises.writeFile(path.join(root, "installed.txt"), version);
  if (!installed(root))
    throw new Error(
      "Runtime files are missing. Check your security software and run setup again.",
    );
  for (const name of ["cache", "downloads"])
    await fs.promises
      .rm(path.join(root, name), { recursive: true, force: true })
      .catch(() => {});
}

async function doctor(root, models, args = []) {
  let stdout;
  try {
    ({ stdout } = await execute(
      bin(root),
      ["doctor", "--json", "--models-dir", models, ...args],
      { ...childOptions(root), timeout: 90000 },
    ));
  } catch (e) {
    if (!e.stdout)
      throw new Error(
        e.stderr || "Could not start Basalt. Run setup again. " + e.message,
      );
    stdout = e.stdout;
  }
  const report = JSON.parse(stdout);
  if (report.schema !== 1) throw new Error("Unknown Basalt doctor response.");
  return report;
}

async function hardware() {
  let gpus = [];
  const program =
    process.platform === "win32"
      ? path.join(process.env.SystemRoot, "System32", "nvidia-smi.exe")
      : "nvidia-smi";
  try {
    const { stdout } = await execute(
      program,
      [
        "--query-gpu=index,name,compute_cap,driver_version,memory.total,memory.used,utilization.gpu,temperature.gpu",
        "--format=csv,noheader,nounits",
      ],
      { windowsHide: true, timeout: 6000 },
    );
    gpus = stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [index, name, arch, driver, vram, used, load, temp] =
          line.split(/,\s*/);
        return {
          index: +index,
          name,
          arch,
          driver,
          vram: +vram,
          used: +used,
          load: +load,
          temp: +temp,
          supported: Number(arch) === 12 && parseInt(driver) >= 580,
        };
      });
  } catch {}
  return { gpus, total: os.totalmem(), free: os.freemem(), time: Date.now() };
}
module.exports = {
  versions,
  releaseFor,
  version,
  folder,
  dependencies,
  selectors,
  bin,
  installed,
  childOptions,
  terminate,
  install,
  doctor,
  hardware,
};
