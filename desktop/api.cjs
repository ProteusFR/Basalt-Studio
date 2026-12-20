const path = require("node:path");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const { promisify } = require("node:util");
const execute = promisify(require("node:child_process").execFile);
const { bin, childOptions } = require("./runtime.cjs");
const fields = require("./defaults.json");

function apiDefaults(prefs = {}) {
  const values = {};
  const level = prefs["reasoning-effort"];
  if (level && level !== "auto") {
    if (!["none", "low", "medium", "high", "xhigh", "max"].includes(level))
      throw Error("Invalid thinking level.");
    values["reasoning-effort"] = level;
  }
  for (const [key, label, min, max, step] of fields) {
    const value = prefs[key];
    if (value == null || value === "") continue;
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (step === 1 && !Number.isInteger(value))
    )
      throw Error(
        label +
          " must be " +
          (step === 1 ? "a whole number " : "") +
          "between " +
          min +
          " and " +
          max +
          ".",
      );
    values[key] = value;
  }
  return values;
}
function aliases(files) {
  if (files.length === 1) return ["basalt"];
  const used = new Set();
  return files.map((file) => {
    const name =
      path.win32
        .basename(file)
        .replace(/\.basalt$/i, "")
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^[._-]+/, "") || "model";
    let id = name,
      n = 2;
    while (used.has(id.toLowerCase())) id = name + "-" + n++;
    used.add(id.toLowerCase());
    return id;
  });
}
function contextFor(memory) {
  const limit = memory?.largest_context?.[memory.kv];
  if (
    !Number.isSafeInteger(limit?.starts) ||
    !Number.isSafeInteger(limit?.fits)
  )
    return null;
  if (limit.starts < 1024)
    throw Error(
      memory.why ||
        "Basalt could not fit this model. Try another KV cache format or a smaller pack.",
    );
  // Prefer a GPU-resident context. If offloading is necessary keep room for
  // expert weights by using at most 32K. Round down to a standard size.
  const ceiling = Math.min(
    1048576,
    limit.starts,
    limit.fits >= 1024 ? limit.fits : 32768,
  );
  return 2 ** Math.floor(Math.log2(ceiling));
}
async function plan(root, model, signal) {
  const args = [
    "--model",
    model.model,
    "--serve",
    "--gpu",
    model.gpu,
    "--gpu-plan",
  ];
  if (model.kv) args.push("--kv", model.kv);
  if (model["gpu-mode"]) args.push("--gpu-mode", model["gpu-mode"]);
  if (model.vision) args.push("--vision");
  if (model["ram-reserve-mib"] != null)
    args.push("--ram-reserve-mib", String(model["ram-reserve-mib"]));
  if (model["max-context"])
    args.push("--max-context", String(model["max-context"]));
  const { stdout } = await execute(bin(root), args, {
    ...childOptions(root),
    timeout: 30000,
    signal,
  });
  const data = JSON.parse(stdout);
  if (!data.memory)
    throw Error(data.memory_reason || "Basalt returned no memory estimate.");
  if (
    !Array.isArray(data.memory.cards) ||
    !data.memory.host ||
    !Number.isFinite(data.memory.host.total)
  )
    throw Error("Incomplete plan. Try the recommended engine version.");
  return data.memory;
}
async function autoContext(root, model, signal, log) {
  let memory;
  try {
    memory = await plan(root, model, signal);
  } catch (e) {
    signal.throwIfAborted();
    log("GPU plan unavailable. " + e.message.slice(0, 200));
  }
  const picked = contextFor(memory);
  log(
    "Auto context for " +
      model.alias +
      ": " +
      (picked ?? "8192 (planner unavailable, using default)"),
  );
  return picked ?? 8192;
}
// Electron uses the current user's DPAPI key for safeStorage on Windows.
function persistentKey(profile, storage, replace = false) {
  const dest = path.join(profile, "api-key.bin");
  if (!storage.isEncryptionAvailable())
    throw Error(
      "Windows key storage is unavailable. Use a session key or try again.",
    );
  if (!replace && fs.existsSync(dest))
    return storage.decryptString(fs.readFileSync(dest));
  const key = randomBytes(32).toString("hex");
  fs.writeFileSync(dest + ".new", storage.encryptString(key), { mode: 0o600 });
  fs.renameSync(dest + ".new", dest);
  return key;
}
module.exports = {
  apiDefaults,
  aliases,
  autoContext,
  plan,
  contextFor,
  persistentKey,
};
