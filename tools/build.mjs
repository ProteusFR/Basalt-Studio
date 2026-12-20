import { build } from "esbuild";
import { mkdir, rm, copyFile, writeFile, readFile } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist");
await Promise.all([
  build({
    entryPoints: ["ui/app.jsx"],
    bundle: true,
    jsx: "automatic",
    minify: true,
    target: "chrome135",
    loader: { ".woff2": "file", ".svg": "file" },
    outdir: "dist",
  }),
  build({
    entryPoints: ["desktop/main.cjs"],
    bundle: true,
    platform: "node",
    external: ["electron"],
    target: "node24",
    outfile: "dist/main.cjs",
  }),
  copyFile("desktop/preload.cjs", "dist/preload.cjs"),
  writeFile(
    "dist/index.html",
    (await readFile("ui/index.html", "utf8")).replace(
      "<body>",
      "<body>" + (await readFile("ui/strata/sprite.svg", "utf8")),
    ),
  ),
]);
const { name, version, productName } = JSON.parse(
  await readFile("package.json"),
);
await writeFile(
  "dist/package.json",
  JSON.stringify({ name, version, productName, main: "main.cjs" }),
);
const { default: sharp } = await import("sharp");
await sharp("build/mark.svg", { density: 192 })
  .resize(32, 32)
  .png()
  .toFile("dist/tray.png");
