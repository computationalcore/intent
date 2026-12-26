/* Report the footprint of src/: bytes and gzip per file, and the total. Fails over the size README.md promises. */
import { gzipSync } from "node:zlib";
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../src/", import.meta.url);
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
console.log("total".padEnd(16), String(total).padStart(6), "bytes", String(gzip).padStart(5), "gzip");

const limit = Number(readFileSync(new URL("../README.md", import.meta.url), "utf8").match(/Under (\d+) KB gzipped/)?.[1]);
if (!(gzip < limit * 1024)) throw new Error(`src/ is ${(gzip / 1024).toFixed(1)} KB gzipped, README.md promises under ${limit}`);
