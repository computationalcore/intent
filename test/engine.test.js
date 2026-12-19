import { test } from "node:test";
import assert from "node:assert/strict";
import { localDecide, modelDecide, modelVerdict } from "../demo/engine.js";

/* The demo's engine: which local reading comes first, and what the page asks a model. */

const product = {
  tier: () => "Pro", period: () => "monthly", tiers: () => ["Starter", "Pro", "Team"],
  settled: () => false, consumed: () => false, offered: () => false, tfa: () => false, autoRenew: () => true,
};
const pt = (id, kind, label, extra = {}) => ({ id, kind, label, ...extra });

test("localDecide: a reading never offered comes before one already put on the table and left unanswered; otherwise the engine's order; the rest are the alternatives", () => {
  const pts = [pt("p1", "navigated", "Plan", { context: "Account" }), pt("p2", "changed", "Plan tier", { detail: "chose Pro" }), pt("p3", "revisited", "Plan", { context: "Account" }), pt("p4", "read", "Refunds", { context: "Help" })];
  const patterns = [{ kind: "reconsidering", label: "Plan", support: ["p1", "p2", "p3"] }];
  assert.equal(localDecide({ points: pts, patterns }, product).reading, "weighing Pro monthly against annual", "never offered: the engine's order (the comparison comes before the refund)");
  const replaced = localDecide({ points: pts, patterns }, { ...product, offered: (id) => id === "reading:compare" });   // a model's reading took that moment
  assert.equal(replaced.reading, "trying to get a refund", "one never offered comes first");
  assert.equal(replaced.others[0].reading, "weighing Pro monthly against annual", "and the replaced reading is the alternative, not gone");
  const gone = localDecide({ points: pts, patterns }, { ...product, offered: (id) => id === "reading:compare", settled: (id) => id === "reading:refund" });
  assert.equal(gone.reading, "weighing Pro monthly against annual", "a reading answered before never comes back");
  assert.deepEqual(localDecide({ points: pts.slice(0, 3), patterns }, product).others, [], "alone, there are no alternatives");
  const bare = { ...product, offered: undefined };
  assert.equal(localDecide({ points: pts, patterns }, bare).reading, "weighing Pro monthly against annual", "without the hook, the engine's order");
});

test("modelVerdict: their words outrank the model; a local guess gives way to it", () => {
  const step = { label: "See monthly and annual side by side", act: "compare", basedOn: ["p2"] };
  const guess = { source: "local", id: "compare", reading: "weighing Pro monthly against annual", confidence: "high", step };
  const said = { source: "local", reading: "you said “I want to lower the bill but keep my notes”", confidence: "high", stated: true, step };
  const bare = { ...said, reading: "you said “I need the paperwork for accounting”", step: null };
  const m = (reading, confidence, step = null, ask = null) => ({ source: "model", reading, confidence, step, ask });
  const note = { label: "hold off on nudging toward Pro; clarify intent first", act: "none", basedOn: [] }, exportNotes = { label: "Export your notes before the plan ends", act: "export", basedOn: ["p9"] };
  assert.equal(modelVerdict(guess, m("Weighing Pro Monthly Against Annual", "low")), "agree", "the same reading, whatever the case: agreed, the local one stays");
  assert.equal(modelVerdict(guess, m("thinking about the bill", "high", note)), "revise", "a local guess is replaced by the model's reading");
  assert.equal(modelVerdict(null, m("thinking about the bill", "high")), "revise", "the engine had nothing: the model's reading opens the moment");
  assert.equal(modelVerdict(said, m("trying to lower the bill", "low", null, "Which plan?")), "keep", "their words on the table: a reading and a question stay out");
  assert.equal(modelVerdict(said, m("trying to lower the bill", "high", exportNotes)), "keep", "sure or not: the model never swaps the reading, nor the step their words picked");
  assert.equal(modelVerdict(bare, m("thinking it over", "high", note)), "keep", "a step that does nothing is no step");
  assert.equal(modelVerdict(bare, m("about to leave", "low", exportNotes)), "keep", "unsure: nothing is added");
  assert.equal(modelVerdict(bare, m("about to leave", "high", exportNotes)), "step", "their words matched no step and the model is sure: its step may follow their words");
  assert.equal(modelVerdict(bare, m(null, "low", null, "What for?")), "nothing", "an answer without a reading");
  assert.equal(modelVerdict(bare, null), "nothing");
  assert.equal(modelVerdict(undefined, m("about to leave", "high")), "revise", "no decision on the table: the model's reading stands");
});

test("modelDecide: a reasoning model is asked not to think only when told (z.ai in the base, or noThinking for a proxy in front of it); always streamed", async () => {
  const bodies = [];
  const fake = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"reading":"weighing Pro monthly against annual","confidence":"low","step":null,"ask":null}' } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const pkt = { points: [], patterns: [] }, cfg = { model: "m", key: "k" };
  for (const base of ["http://127.0.0.1:8769/v1", "http://127.0.0.1:8769/v1", "https://api.z.ai/api/coding/paas/v4", "https://open.bigmodel.cn/api/paas/v4", "https://api.openai.com/v1"]) {
    await modelDecide(pkt, "story", { ...cfg, base, ...(base.endsWith(":8769/v1") && bodies.length === 1 ? { noThinking: true } : {}) }, fake);
  }
  assert.deepEqual(bodies.map((b) => b.thinking?.type ?? null), [null, "disabled", "disabled", "disabled", null]);
  assert.ok(bodies.every((b) => b.stream === true), "asked streamed");
  const plain = await modelDecide(pkt, "story", { ...cfg, base: "http://x/v1", stream: false }, fake);
  assert.equal(bodies.at(-1).stream, false, "stream: false is honoured");
  assert.equal(plain.reading, "weighing Pro monthly against annual");
});
