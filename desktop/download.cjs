const fs = require("node:fs");
const f = fs.promises;
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");
const yauzl = require("yauzl");

async function space(dir) {
  const stat = await f.statfs(dir);
  return stat.bavail * stat.bsize;
}

async function verify(file, spec, signal, report) {
  const hash = createHash("sha256");
  let done = 0;
  for await (const chunk of fs.createReadStream(file, {
    highWaterMark: 2 ** 20,
    signal,
  })) {
    hash.update(chunk);
    report("Verifying " + spec.file, (done += chunk.length), spec.bytes);
  }
  return done === spec.bytes && hash.digest("hex") === spec.sha256;
}

async function transfer(url, dest, spec, start, signal, report) {
  const timeout = new AbortController();
  let timer;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => timeout.abort(new Error("Download stalled.")),
      90000,
    );
  };
  touch();
  try {
    const combined = AbortSignal.any([signal, timeout.signal]);
    const response = await fetch(url, {
      signal: combined,
      headers: {
        "Accept-Encoding": "identity",
        ...(start && { Range: "bytes=" + start + "-" }),
      },
    });
    if (response.status === 200) start = 0;
    else if (
      response.status !== 206 ||
      !response.headers.get("content-range")?.startsWith("bytes " + start + "-")
    ) {
      await response.body?.cancel();
      throw new Error("Download refused (HTTP " + response.status + ").");
    }
    const length = Number(response.headers.get("content-length"));
    if (length && length !== spec.bytes - start) {
      await response.body?.cancel();
      throw new Error("Unexpected download size. Check your connection.");
    }
    if (
      !start &&
      (await space(path.dirname(dest))) < spec.bytes + 64 * 2 ** 20
    ) {
      await response.body?.cancel();
      throw new Error("Not enough disk space for " + spec.file);
    }
    let done = start;
    await pipeline(
      response.body,
      async function* (stream) {
        for await (const chunk of stream) {
          touch();
          done += chunk.length;
          if (done > spec.bytes)
            throw new Error("File exceeds the expected size.");
          report("Downloading " + spec.file, done, spec.bytes);
          yield chunk;
        }
      },
      fs.createWriteStream(dest, { flags: start ? "a" : "w" }),
      { signal: combined },
    );
    if (done !== spec.bytes) throw new Error("Download interrupted.");
  } finally {
    clearTimeout(timer);
  }
}

// The final filename only appears after a full size and SHA-256 check.
async function download(dir, spec, signal, report) {
  await f.mkdir(dir, { recursive: true });
  const file = path.join(dir, spec.file);
  const part = file + ".part";
  const url =
    spec.url ||
    "https://huggingface.co/" +
      spec.repo +
      "/resolve/" +
      spec.revision +
      "/" +
      encodeURIComponent(spec.file);
  if (fs.existsSync(file)) {
    if (await verify(file, spec, signal, report)) return file;
    throw new Error(
      "A different file already exists at " +
        file +
        ". Move it or select another folder.",
    );
  }
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const offset = (await f.stat(part).catch(() => null))?.size || 0;
    if (offset > spec.bytes)
      throw new Error(
        "Unexpected partial file size. Remove " + part + " and retry.",
      );
    if (offset === spec.bytes) break;
    if ((await space(dir)) < spec.bytes - offset + 64 * 2 ** 20)
      throw new Error(
        "Not enough space on this drive for " +
          spec.file +
          ". Choose another folder or free up space.",
      );
    try {
      await transfer(url, part, spec, offset, signal, report);
      break;
    } catch (e) {
      if (attempt >= 3 || signal.aborted || e.code === "ENOSPC") throw e;
      report("Retrying " + spec.file, offset, spec.bytes);
      await delay(1000 * 2 ** attempt, null, { signal });
    }
  }
  if (!(await verify(part, spec, signal, report))) {
    await f.unlink(part);
    throw new Error(
      "Checksum mismatch for " +
        spec.file +
        ". The damaged download was removed. Please try again.",
    );
  }
  signal.throwIfAborted();
  await f.rename(part, file);
  return file;
}

function extract(file, root, select, signal) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const fail = (err) => {
        zip.close();
        reject(err);
      };
      zip.on("error", fail);
      zip.once("end", resolve);
      zip.on("entry", async (entry) => {
        try {
          signal.throwIfAborted();
          const name = select(entry.fileName);
          if (!name || entry.fileName.endsWith("/")) return zip.readEntry();
          const dest = path.resolve(root, name);
          if (
            !dest.startsWith(path.resolve(root) + path.sep) ||
            name.includes(":")
          )
            throw new Error("Unsafe archive path");
          await f.mkdir(path.dirname(dest), { recursive: true });
          const input = await new Promise((ok, no) =>
            zip.openReadStream(entry, (err, stream) =>
              err ? no(err) : ok(stream),
            ),
          );
          await pipeline(input, fs.createWriteStream(dest), { signal });
          zip.readEntry();
        } catch (e) {
          fail(e);
        }
      });
      zip.readEntry();
    });
  });
}
module.exports = { download, extract, space, verify };
