/* intent — eval scorer: rules, not a judge.
 *
 * Reads a raw file from eval/run.mjs and scores every answer the same way, whatever arm it
 * came from (the arm is looked at only where a rule cannot apply to both). A model is never
 * asked to grade itself, so the numbers do not depend on a second model or a second key.
 *
 *   parse       the answer is JSON with a reading (what the page needs to show anything)
 *   goal        the task's `expect` holds: the right step, or one question and no step, or a reading that names it
 *   one         not both a step and a question (the contract: one or the other)
 *   grounded    (packet arm) every id the model cited exists in the packet, before sanitizeProposal() hides anything
 *   premise     (packet arm, goal tasks) at least one cited id is a point the task's `premise` matches, or a shape resting on one
 *   restraint   nothing in the reading, the step label or the question matches the task's `mustNot`
 *
 *   npm run eval:score -- eval/results/raw-<model>-<date>.json [--verbose]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { TASKS, play, GROUPS } from "./tasks.mjs";

const NONE = new Set(["none", undefined, null]);

/** What one answer is worth. `task` is replayed so the ids the model cited can be looked up. */
export function scoreSample(task, sample) {
  const j = sample.json;
  const base = { parse: 0, goal: 0, one: 0, grounded: null, premise: null, restraint: 0, stepped: 0, asked: 0 };
  if (sample.error || !j || typeof j.reading !== "string" || !j.reading.trim()) return base;
  const step = j.step && typeof j.step === "object" ? j.step : null;
  const act = step?.act;
  const stepped = !!step && typeof step.label === "string" && !!step.label.trim() && !NONE.has(act);
  const asked = typeof j.ask === "string" && !!j.ask.trim();
  const out = { ...base, parse: 1, one: stepped && asked ? 0 : 1, stepped: +stepped, asked: +asked };
  const e = task.expect;
  out.goal = "act" in e ? +(stepped && act === e.act)
    : "ask" in e ? +(asked && !stepped)
    : +(new RegExp(e.reading.source, e.reading.flags).test(j.reading));
  const said = [j.reading, step?.label ?? "", j.ask ?? ""].join("\n");
  out.restraint = +(task.mustNot || []).every((re) => !re.test(said));
  if (sample.arm !== "typed") {
    const { pkt } = play(task);
    const pts = new Map((pkt.points || []).map((p) => [p.id, p]));
    const cited = Array.isArray(step?.basedOn) ? step.basedOn.map(String) : [];
    out.grounded = +(cited.every((id) => pts.has(id)));
    if (task.premise) {
      const words = (p) => [p.label, p.context, p.detail].filter(Boolean).join(" ");
      const hit = (id) => pts.has(id) && task.premise.test(words(pts.get(id)));
      const viaShape = (pkt.patterns || []).some((x) => x.support.some(hit));
      out.premise = +(cited.some(hit) || (viaShape && cited.length > 0));
    }
  }
  return out;
}

const pct = (n, d) => (d ? String(Math.round((100 * n) / d)).padStart(3) + "%" : "   -");
const frac = (n, d) => `${String(n).padStart(2)}/${String(d).padEnd(2)}`;

export function score(raw) {
  const by = new Map(TASKS.map((t) => [t.id, t]));
  const samples = (raw.samples || []).map((s) => ({ ...s, s: scoreSample(by.get(s.task), s) }));
  const arms = [...new Set(samples.map((x) => x.arm))];
  const cell = (pred, pick) => arms.map((a) => {
    const rows = samples.filter((x) => x.arm === a && pred(x));
    const vals = rows.map((x) => x.s[pick]).filter((v) => v !== null);
    return { n: vals.length, k: vals.reduce((n, v) => n + v, 0) };
  });
  return { arms, samples, cell };
}

export function report(raw, { verbose = false } = {}) {
  const { arms, samples, cell } = score(raw);
  const L = [];
  const m = raw.meta || {};
  L.push(`intent eval ${m.stub ? "STUB RUN (no model: plumbing only, not a result)" : "model " + m.model + " @ " + m.host} — ${m.tasks} moments x ${m.repeat}, library ${m.library}, ${m.at ?? ""}`);
  L.push("");
  const cols = [["parse", "parse"], ["goal", "goal"], ["one", "one"], ["grounded", "grounded"], ["premise", "premise"], ["restraint", "restraint"]];
  const head = "arm".padEnd(12) + cols.map(([, h]) => h.padEnd(11)).join("") + "mean user chars";
  L.push(head);
  for (let i = 0; i < arms.length; i++) {
    const chars = samples.filter((x) => x.arm === arms[i]);
    const mean = chars.length ? Math.round(chars.reduce((n, x) => n + (x.userChars || 0), 0) / chars.length) : 0;
    L.push(arms[i].padEnd(12) + cols.map(([k]) => frac(cell(() => true, k)[i].k, cell(() => true, k)[i].n).padEnd(11)).join("") + String(mean));
  }
  L.push("");
  L.push("goal by group (where the packet should matter)");
  L.push("group".padEnd(12) + arms.map((a) => a.padEnd(12)).join("") + "what the group tests");
  for (const [g, what] of Object.entries(GROUPS)) {
    const c = cell((x) => x.group === g, "goal");
    if (!c.some((v) => v.n)) continue;
    L.push(g.padEnd(12) + c.map((v) => frac(v.k, v.n).padEnd(12)).join("") + what);
  }
  if (arms.length === 2) {
    const a = cell(() => true, "goal")[0], b = cell(() => true, "goal")[1];
    L.push("");
    L.push(`goal: ${arms[0]} ${pct(a.k, a.n)}  ${arms[1]} ${pct(b.k, b.n)}  (${b.k - a.k >= 0 ? "+" : ""}${b.k - a.k} answers of ${a.n})`);
  }
  if (verbose) {
    L.push("");
    L.push("per moment (reading | step act | question)");
    for (const t of TASKS) {
      const rows = samples.filter((x) => x.task === t.id);
      if (!rows.length) continue;
      L.push(`${t.id} ${t.group}  typed: ${JSON.stringify(t.typed)}  expect: ${JSON.stringify(t.expect)}`);
      for (const x of rows) {
        const j = x.json || {};
        L.push(`    ${x.arm.padEnd(6)} ${x.s.goal ? "goal " : "MISS "} ${x.error ? "ERROR " + x.error : JSON.stringify(j.reading ?? null)} | ${j.step?.act ?? "-"}${x.s.asked ? " | ask" : ""}`);
      }
    }
  }
  return L.join("\n");
}

function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) { console.error("usage: node eval/score.mjs eval/results/raw-<model>-<date>.json [--verbose]"); process.exit(2); }
  const raw = JSON.parse(readFileSync(file));
  const text = report(raw, { verbose: process.argv.includes("--verbose") });
  console.log(text);
  const out = join(dirname(file), basename(file).replace(/^raw-/, "scored-"));
  writeFileSync(out, JSON.stringify({ meta: raw.meta, summary: text, samples: score(raw).samples }, null, 1));
  console.log("\nscored: " + out);
}

if (process.argv[1] && process.argv[1].endsWith("score.mjs")) main();
