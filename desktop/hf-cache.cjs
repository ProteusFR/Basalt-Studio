const fs = require("node:fs");
const { homedir } = require("node:os");
const path = require("node:path");
const { verify } = require("./download.cjs");
const { inspect } = require("./engine.cjs");

const revisionPattern = /^[a-f0-9]{40}$/;

function hubCache() {
  const { HF_HUB_CACHE, HUGGINGFACE_HUB_CACHE, HF_HOME, XDG_CACHE_HOME } =
    process.env;
  const home = homedir();
  const cacheHome = XDG_CACHE_HOME || path.join(home, ".cache");
  const hfHome = HF_HOME || path.join(cacheHome, "huggingface");
  const dir = HF_HUB_CACHE || HUGGINGFACE_HUB_CACHE || path.join(hfHome, "hub");
  return dir.replace(/^~(?=[\\/]|$)/, () => home);
}

async function* snapshotPaths(spec) {
  const snapshots = path.resolve(
    hubCache(),
    "models--" + spec.repo.replace("/", "--"),
    "snapshots",
  );
  yield path.join(snapshots, spec.revision, spec.file);
  const revisions = await fs.promises.readdir(snapshots).catch(() => []);
  for (const revision of revisions) {
    // The same pack can be present in several commits, for example after
    // an update to the model card. Its checksum still has to match.
    if (revision !== spec.revision && revisionPattern.test(revision))
      yield path.join(snapshots, revision, spec.file);
  }
}

async function* cachedPacks(dir, spec, signal) {
  if (
    !/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(spec.repo) ||
    !/^[a-z0-9][a-z0-9._-]*\.basalt$/i.test(spec.file) ||
    !revisionPattern.test(spec.revision) ||
    !Number.isSafeInteger(spec.bytes) ||
    fs.existsSync(path.join(dir, spec.file))
  )
    return;

  const size = BigInt(spec.bytes);
  const seen = new Set();
  for await (const file of snapshotPaths(spec)) {
    signal?.throwIfAborted();
    // stat follows the Hub's snapshot links to blobs and also works for
    // Windows caches that store ordinary files in snapshots.
    const info = await fs.promises
      .stat(file, { bigint: true })
      .catch(() => null);
    if (!info?.isFile() || info.size !== size) continue;
    if (info.ino !== 0n) {
      const identity = info.dev + ":" + info.ino;
      if (seen.has(identity)) continue;
      seen.add(identity);
    }
    yield file;
  }
}

async function reuseCachedPack(dir, spec, signal, report) {
  for await (const file of cachedPacks(dir, spec, signal)) {
    try {
      if (inspect(file).parts !== 1) continue;
      const valid = await verify(file, spec, signal, (_step, done, total) =>
        report("Verifying cached " + spec.file, done, total),
      );
      if (valid) return file;
    } catch {
      // Cache entries can disappear while Studio checks them.
      signal.throwIfAborted();
    }
  }
  signal.throwIfAborted();
  return null;
}

module.exports = { cachedPacks, reuseCachedPack };
