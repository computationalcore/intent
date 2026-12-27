/* Report the footprint of src/ as an app ships it: minified and gzipped, one file bundled from src/index.js.
 * The source as shipped comes first, per file. Fails over the size README.md promises.
 *
 * The minifier is esbuild, pinned. It is not a dependency of the package: this script uses the esbuild it is
 * pointed at (ESBUILD=path), else one installed in node_modules/.bin, else a copy of its own in a cache dir
 * (~/.cache/intent/esbuild-<version>/), installed there once through npm and run straight from then on. */
import { gzipSync } from "node:zlib";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const dir = new URL("src/", root);
const files = readdirSync(dir).filter((n) => n.endsWith(".js")).sort();
let total = 0;
const blobs = [];
for (const n of files) {
  const b = readFileSync(new URL(n, dir));
  total += b.length;
  blobs.push(b);
  console.log(n.padEnd(16), String(b.length).padStart(6), "bytes", String(gzipSync(b, { level: 9 }).length).padStart(5), "gzip");
}
const gzip = gzipSync(Buffer.concat(blobs), { level: 9 }).length;
console.log("source total".padEnd(16), String(total).padStart(6), "bytes", String(gzip).padStart(5), "gzip");

// what a bundler hands the browser: the comments, the whitespace and the long local names are gone
const VERSION = "0.28.2";
const local = fileURLToPath(new URL("../node_modules/.bin/esbuild", import.meta.url));
const cached = `${process.env.XDG_CACHE_HOME ?? `${homedir()}/.cache`}/intent/esbuild-${VERSION}`;
const esbuild = process.env.ESBUILD ?? (existsSync(local) ? local : `${cached}/node_modules/esbuild/bin/esbuild`);
if (esbuild === `${cached}/node_modules/esbuild/bin/esbuild` && !existsSync(esbuild)) {
  const inst = spawnSync("npm", ["install", "--prefix", cached, "--no-save", "--no-package-lock", "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error", `esbuild@${VERSION}`], { stdio: "inherit", shell: process.platform === "win32" });
  if (inst.error || inst.status !== 0 || !existsSync(esbuild)) {
    throw new Error(`size: could not get esbuild@${VERSION} (installed once into ${cached}; no network?): ${inst.error?.message ?? "exit " + inst.status}`);
  }
}
const min = spawnSync(esbuild, [fileURLToPath(new URL("index.js", dir)), "--bundle", "--minify", "--format=esm", "--target=es2022", "--charset=utf8", "--log-level=warning"], { maxBuffer: 1 << 24 });
if (min.error || min.status !== 0 || !min.stdout?.length) {
  throw new Error("size: esbuild could not minify src/index.js" + (esbuild.startsWith(cached) ? " (delete " + cached + " to fetch it again)" : "") + ": " + (min.error?.message || min.stderr?.toString().trim() || "exit " + min.status));
}
const minified = min.stdout;
const minGzip = gzipSync(minified, { level: 9 }).length;
console.log("minified".padEnd(16), String(minified.length).padStart(6), "bytes", String(minGzip).padStart(5), "gzip");

const limit = Number(readFileSync(new URL("README.md", root), "utf8").match(/Under (\d+) KB minified and gzipped/)?.[1]);
if (!(limit > 0)) throw new Error("size: README.md does not say 'Under N KB minified and gzipped'; the promise is what npm test holds");
if (!(minGzip < limit * 1024)) throw new Error(`src/ is ${(minGzip / 1024).toFixed(1)} KB minified and gzipped, README.md promises under ${limit}`);
