import assert from "node:assert/strict";
import fs from "node:fs";

const packs = JSON.parse(fs.readFileSync("desktop/packs.json", "utf8"));
// Keep this opt-in. The normal suite works offline. Limit each request to the
// 64-byte Basalt header, even if a mirror ignores the Range request.
async function worker() {
  while (packs.length) {
    const pack = packs.shift();
    const url =
      "https://huggingface.co/" +
      pack.repo +
      "/resolve/" +
      pack.revision +
      "/" +
      encodeURIComponent(pack.file);
    const response = await fetch(url, {
      headers: { Range: "bytes=0-63", "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(30000),
    });
    if (response.status !== 206) {
      await response.body?.cancel();
      throw new Error(pack.file + " returned " + response.status);
    }
    assert.equal(
      response.headers.get("content-range"),
      "bytes 0-63/" + pack.bytes,
    );
    const header = Buffer.from(await response.arrayBuffer());
    assert.equal(header.length, 64);
    assert.equal(header.toString("ascii", 0, 8), "BASALTMF");
    assert.ok([2, 3].includes(header.readUInt32LE(8)));
    assert.equal(Number(header.readBigUInt64LE(16)), pack.bytes);
    assert.equal(header[24], 0);
    console.log("OK", pack.file);
  }
}
await Promise.all([worker(), worker(), worker()]);
