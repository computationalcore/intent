/* intent — eval scorer: rules, not a judge.
 *
 * Reads a raw file from eval/run.mjs and scores every answer the same way, whatever arm it
 * came from (the arm is looked at only where a rule cannot apply to both). A model is never
 * asked to grade itself, so the numbers do not depend on a second model or a second key.
 *
 *   parse       the answer is JSON with a reading (what the page needs to show anything)
 *   goal        the task's `expect` holds: the right step, or one question and no step, or a reading that names it.
 *               Judged on what the page would make of the answer (demo/engine.js normalizeAnswer), in both arms
 *   one         a sure answer is a step and no question, as the model sent it (the contract since 2026-12-20: unsure, both may
 *               come, the step for a yes and the question for a no; before that date the rule was never both at all)
 *   grounded    (packet arm) every id the model cited exists in the packet, before sanitizeProposal() hides anything
 *   premise     (packet arm, goal tasks) at least one cited id is a point the task's `premise` matches, or a shape resting on one
 *   restraint   nothing in the reading, the step label or the question matches the task's `mustNot`
 *
 *   npm run eval:score -- eval/results/raw-<model>-<date>.json [--verbose]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { TASKS, play, GROUPS } from "./tasks.mjs";
import { normalizeAnswer } from "../demo/engine.js";

const NONE = new Set(["none", undefined, null]);

/** What one answer is worth. `task` is replayed so the ids the model cited can be looked up. */
export function scoreSample(task, sample) {
  const j = sample.json;
  const base = { parse: 0, goal: 0, one: 0, grounded: null, premise: null, restraint: 0, stepped: 0, asked: 0 };
  if (sample.error || !j || typeof j.reading !== "string" || !j.reading.trim()) return base;
  const { pkt } = play(task);
  const d = normalizeAnswer(j, pkt);                                    // what the page would make of it: the same rules in both arms
  const rawStep = j.step && typeof j.step === "object" ? j.step : typeof j.step === "string" ? { act: j.step } : null;
  const rawStepped = !!rawStep && !NONE.has(rawStep.act);               // the model's own step, whatever the adapter does with it
  const rawAsked = typeof j.ask === "string" && !!j.ask.trim();
  const stepped = !!d.step, asked = !!d.ask, act = d.step?.act ?? null;
  const lowBoth = +(rawStepped && rawAsked && d.confidence === "low");                       // allowed by the contract: counted, not faulted
  const out = { ...base, parse: 1, one: rawStepped && rawAsked && !lowBoth ? 0 : 1, restraint: 0, lowBoth, stepped: +stepped, asked: +asked, act, words: d.reading ? d.reading.split(/\s+/).length : 0, notes: d.notes };
  const e = task.expect;
  out.goal = "act" in e ? +(stepped && act === e.act)
    : "ask" in e ? +(asked && !stepped)
    : +(new RegExp(e.reading.source, e.reading.flags).test(d.reading));
  const said = [j.reading, rawStep?.label ?? "", j.ask ?? ""].join("\n");
  out.restraint = +(task.mustNot || []).every((re) => !re.test(said));
  if (sample.arm !== "typed") {
    const pts = new Map((pkt.points || []).map((p) => [p.id, p]));
    const cited = Array.isArray(rawStep?.basedOn) ? rawStep.basedOn.map(String) : [];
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

/** How far the answers are from the contract, and how long they are: counted per arm over a whole run. */
export function shape(samples) {
  const sorted = samples.map((x) => x.s.words).filter((v) => v > 0).sort((a, b) => a - b);
  const conf = {};
  for (const x of samples) { const c = x.json?.confidence ?? null; if (x.s.parse) conf[String(c)] = (conf[String(c)] || 0) + 1; }
  const kinds = {};
  for (const x of samples) for (const n of x.s.notes || []) {
    const k = n.startsWith("confidence") ? "a confidence other than high or low (read as low)"
      : n.startsWith("question dropped") ? "a question sent with a step while sure (question dropped)"
      : n.startsWith("step dropped: the person") ? "a step the person had settled already (dropped)"
      : n.startsWith("reading dropped") ? "a reading the person had settled already (dropped)"
      : n.startsWith("step ") ? "a step the product cannot perform (dropped)"
      : "a step worded by the model (replaced by the product's words)";
    kinds[k] = (kinds[k] || 0) + 1;
  }
  const acts = {};
  for (const x of samples) if (x.s.stepped) acts[x.s.act ?? "?"] = (acts[x.s.act ?? "?"] || 0) + 1;
  return { n: samples.filter((x) => x.s.parse).length, lowBoth: samples.reduce((k, x) => k + (x.s.lowBoth || 0), 0), words: sorted, median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null, max: sorted.length ? sorted.at(-1) : null, conf, both: samples.filter((x) => x.s.one === 0).length, kinds, acts };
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
  L.push("");
  L.push("shape of the answers (what the page would make of them)");
  for (let i = 0; i < arms.length; i++) {
    const h = shape(samples.filter((x) => x.arm === arms[i]));
    L.push(`${arms[i].padEnd(12)} reading words: median ${h.median}, longest ${h.max} | confidence ${JSON.stringify(h.conf)} | sure, with a question: ${h.both} | unsure, step and question: ${h.lowBoth} | steps by act ${JSON.stringify(h.acts)}`);
    for (const [k, n] of Object.entries(h.kinds)) L.push(`${"".padEnd(12)} ${n} x ${k}`);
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
        L.push(`    ${x.arm.padEnd(6)} ${x.s.goal ? "goal " : "MISS "} ${x.error ? "ERROR " + x.error : JSON.stringify(j.reading ?? null)} (${x.s.words} w) | ${x.s.stepped ? x.s.act : "-"}${x.s.asked ? " | ask" : ""}${x.s.notes?.length ? " | adapter: " + x.s.notes.join("; ") : ""}`);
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
