/* Report the footprint of src/: bytes and gzip per file, and the total. */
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
console.log("total".padEnd(16), String(total).padStart(6), "bytes", String(gzipSync(Buffer.concat(blobs), { level: 9 }).length).padStart(5), "gzip");
