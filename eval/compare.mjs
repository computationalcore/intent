/* intent — eval comparison: several raw files side by side, per arm.
 *
 *   node eval/compare.mjs eval/results/raw-<model>-<date>-a*.json eval/results/raw-<model>-<date>-b*.json
 *
 * For each file: the goal counts per arm and per group, scored by score.mjs (what the page would make of each answer).
 * Then the mean, the lowest and the highest over the files. One run of 20 moments moves by several answers from run to
 * run at temperature 0 (measured 2026-12-20: the same prompts scored 10, 14 and 9 of 20 in the packet arm), so a
 * difference inside that spread is no finding.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { TASKS, GROUPS } from "./tasks.mjs";
import { score } from "./score.mjs";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!files.length) { console.error("usage: node eval/compare.mjs <raw files>"); process.exit(2); }
const by = new Map(TASKS.map((t) => [t.id, t]));
const runs = files.map((f) => {
  const raw = JSON.parse(readFileSync(f, "utf8"));
  const { samples, arms } = score(raw);
  const goal = (pred, arm) => samples.filter((x) => x.arm === arm && pred(x)).reduce((n, x) => n + x.s.goal, 0);
  const n = (pred, arm) => samples.filter((x) => x.arm === arm && pred(x)).length;
  const row = (arm) => ({
    goal: [goal(() => true, arm), n(() => true, arm)],
    groups: Object.fromEntries(Object.keys(GROUPS).map((g) => [g, [goal((x) => x.group === g, arm), n((x) => x.group === g, arm)]])),
    restraint: [samples.filter((x) => x.arm === arm).reduce((k, x) => k + x.s.restraint, 0), n(() => true, arm)],
    premise: [samples.filter((x) => x.arm === arm && x.s.premise !== null).reduce((k, x) => k + x.s.premise, 0), samples.filter((x) => x.arm === arm && x.s.premise !== null).length],
    grounded: [samples.filter((x) => x.arm === arm && x.s.grounded !== null).reduce((k, x) => k + x.s.grounded, 0), samples.filter((x) => x.arm === arm && x.s.grounded !== null).length],
    words: samples.filter((x) => x.arm === arm && x.s.words > 0).map((x) => x.s.words).sort((a, b) => a - b),
    conf: samples.filter((x) => x.arm === arm && x.s.parse).reduce((o, x) => { const c = String(x.json?.confidence ?? "null"); o[c] = (o[c] || 0) + 1; return o; }, {}),
    settled: samples.filter((x) => x.arm === arm).reduce((k, x) => k + (x.s.notes || []).filter((m) => /already settled/.test(m)).length, 0),
    errors: samples.filter((x) => x.arm === arm && x.error).length,
  });
  return { file: basename(f).replace(/^raw-glm-5\.3-flash-/, "").replace(/\.json$/, "", ), arms: Object.fromEntries(arms.map((a) => [a, row(a)])), diff: row(arms[1]) ? goal(() => true, arms[1]) - goal(() => true, arms[0]) : null };
});
const mean = (xs) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length) : NaN);
const rng = (xs) => (xs.length ? `${Math.min(...xs)}-${Math.max(...xs)}` : "-");
const arms = Object.keys(runs[0].arms);
for (const arm of arms) {
  console.log(`== arm ${arm}`);
  console.log("run".padEnd(22) + "goal  " + Object.keys(GROUPS).map((g) => g.slice(0, 9).padEnd(10)).join("") + "restraint premise grounded  words(med/max)  confidence            settled-steps-dropped");
  for (const r of runs) {
    const a = r.arms[arm];
    const w = a.words;
    console.log(r.file.padEnd(22) + `${a.goal[0]}/${a.goal[1]}`.padEnd(6) + Object.keys(GROUPS).map((g) => `${a.groups[g][0]}/${a.groups[g][1]}`.padEnd(10)).join("") + `${a.restraint[0]}/${a.restraint[1]}`.padEnd(10) + `${a.premise[0]}/${a.premise[1]}`.padEnd(8) + `${a.grounded[0]}/${a.grounded[1]}`.padEnd(10) + `${w.length ? w[Math.floor(w.length / 2)] + "/" + w.at(-1) : "-"}`.padEnd(18) + JSON.stringify(a.conf).padEnd(22) + a.settled);
  }
  const g = runs.map((r) => r.arms[arm].goal[0]);
  const groups = Object.keys(GROUPS).map((k) => mean(runs.map((r) => r.arms[arm].groups[k][0])).toFixed(1));
  const w = runs.flatMap((r) => r.arms[arm].words).sort((a, b) => a - b);
  console.log("mean".padEnd(22) + mean(g).toFixed(1).padEnd(6) + groups.map((x) => x.padEnd(10)).join("") + "        " + "        " + "         " + `${w[Math.floor(w.length / 2)]}/${w.at(-1)}`.padEnd(18) + `goal range ${rng(g)}`);
}
if (runs[0].diff !== null) console.log("\npacket minus typed, per run: " + runs.map((r) => `${r.file}: ${r.diff >= 0 ? "+" : ""}${r.diff}`).join("  "));
