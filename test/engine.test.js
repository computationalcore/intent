import { test } from "node:test";
import assert from "node:assert/strict";
import { localDecide, modelDecide, modelVerdict, contract, SYSTEM, STEP_ACTS, productStep, normalizeAnswer } from "../demo/engine.js";

/* The demo's engine: which local reading comes first, what the page asks a model, and what the page makes of the answer. */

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

test("contract: one text for the page and the eval; a few words, two confidences, a step that is one of the product's acts", () => {
  assert.ok(SYSTEM.endsWith(contract()), "the page's system prompt is its framing and the contract");
  assert.match(contract(), /at most 8 words, present continuous/);
  assert.match(contract(), /confidence is "high" or "low", nothing else/);
  assert.match(contract(), /the reading as a guess to confirm/);
  for (const a of STEP_ACTS) assert.ok(contract().includes(JSON.stringify(a)), a);
  assert.ok(!contract().includes('"none"'), "an act that does nothing is not offered to the model");
  assert.ok(STEP_ACTS.every((a) => a !== "none") && STEP_ACTS.length === 7);
});

test("contract: one look with nothing said is a question, not a step, and the line says no more than that (thin moments: the model asked from the line alone and stepped once it had the trail, measured 2026-12-20/21; fixed 2026-12-22, 4 of 4 in 3 of 3 runs; its first sentence dropped 2026-12-23)", () => {
  assert.match(contract(), /only opened and looked, once each, and said nothing that states what they want, there is no guess to confirm/);
  assert.match(contract(), /"low", "step": null, and one short question/);
  // The handoff's first line ("packet.patterns is empty and they said nothing that states what they want") was measured first and
  // moved nothing: the model reads one section as enough for a guess, and three ambiguous moments have no pattern either.
  assert.ok(!/packet\.patterns is empty and they said nothing/.test(contract()), "the condition is what backs a guess, not the shape list alone");
  // The first sentence of 12-22 ("A guess needs something behind it: a pattern in packet.patterns, something they chose or changed, a
  // return to something they read, or their words.") read as licence to be sure whenever a change sits behind the reading. On the live
  // page, in 15 runs: the sure step after a choice was plans 8 times (compare 11 of 12 without the line), and a sure model replaced the
  // page's reading with a restatement of a change 3 times (0 of 12). Without the sentence the readings and the steps are the same and the
  // confidence is low, so the page keeps its own: 0 of 9 and 0 of 9. The eval did not move (thin 4, 4, 4 on flash; 3, 4 on glm-5.3).
  assert.ok(!/A guess needs something behind it/.test(contract()), "what backs a guess is not listed: the list was read as licence to be sure");
});

test("productStep: the words on the button are the product's; two-factor on gives the backup codes; an act it does not perform is no step", () => {
  assert.deepEqual(productStep("compare", {}), { label: "See monthly and annual side by side", act: "compare", basedOn: [] });
  assert.deepEqual(productStep("export", {}, ["p9"]), { label: "Export your notes before the plan ends", act: "export", basedOn: ["p9"] });
  assert.equal(productStep("tfa", { tfa: () => true }).label, "Show your backup codes");
  assert.equal(productStep("tfa", { tfa: () => false }).label, "Turn on two-factor authentication");
  assert.equal(productStep("tfa", {}).label, "Turn on two-factor authentication", "no state given: the plain step");
  for (const bad of ["none", "discount", undefined, null, ""]) assert.equal(productStep(bad), null, String(bad));
  const on = { ...product, tfa: () => true };
  const pts = [pt("p1", "read", "Two-factor recovery", { context: "Security" })];
  assert.equal(localDecide({ points: pts, patterns: [] }, on).step.label, "Show your backup codes", "the local engine reads the same rule");
  assert.equal(localDecide({ points: pts, patterns: [] }, product).step.label, "Turn on two-factor authentication");
});

test("normalizeAnswer: any answer is held to the contract, and `notes` says what was changed", () => {
  const pkt = { points: [pt("p1", "changed", "Pro", { detail: "chose Pro in Plan tier" })], patterns: [{ kind: "reconsidering", label: "Plan", support: ["p2", "p1"] }], resolved: [] };
  const clean = normalizeAnswer({ reading: " weighing Pro monthly against annual ", confidence: "high", step: { act: "compare", basedOn: ["p1"] }, ask: null }, pkt);
  assert.deepEqual(clean, { reading: "weighing Pro monthly against annual", confidence: "high", step: { label: "See monthly and annual side by side", act: "compare", basedOn: ["p1"] }, ask: null, basedOn: ["p1"], notes: [] });
  const medium = normalizeAnswer({ reading: "x", confidence: "medium", step: null, ask: "Which?" }, pkt);
  assert.equal(medium.confidence, "low", "a confidence the contract does not offer is not sure");
  assert.deepEqual(medium.notes, ['confidence "medium" read as low']);
  const none = normalizeAnswer({ reading: "about to leave", confidence: "high", step: { label: "Offer a discount", act: "none", basedOn: ["p999"] }, ask: null }, pkt);
  assert.equal(none.step, null, "a step the product cannot perform is no step: never a button that does nothing");
  assert.deepEqual(none.basedOn, []);
  assert.deepEqual(none.notes, ['step "Offer a discount" dropped: no act the product performs']);
  const worded = normalizeAnswer({ reading: "x", confidence: "low", step: { label: "Compare Pro with current plan before confirming", act: "compare", basedOn: ["p1", "p999", "p2"] }, ask: "Sure?" }, pkt);
  assert.equal(worded.step.label, "See monthly and annual side by side", "the product's words, never the model's: the click does what the button says");
  assert.deepEqual(worded.step.basedOn, ["p1", "p2"], "only ids that exist reach the trail");
  assert.equal(worded.ask, "Sure?", "unsure: the step for a yes and the question for a no both stay");
  assert.deepEqual(worded.notes, ["the step's words replaced by the product's"]);
  const sureBoth = normalizeAnswer({ reading: "x", confidence: "high", step: { act: "plans", basedOn: "no list" }, ask: "Which?" }, pkt);
  assert.equal(sureBoth.ask, null, "sure: the step is shown at once, the question is noise");
  assert.equal(sureBoth.step.act, "plans");
  assert.deepEqual(sureBoth.step.basedOn, [], "no list of ids: the trail says it rests on nothing");
  assert.deepEqual(sureBoth.notes, ["question dropped: sure, and it has a step"]);
  const bare = normalizeAnswer({ reading: "x", confidence: "low", step: "tfa", ask: "  " }, { points: [] }, { ...product, tfa: () => true });
  assert.deepEqual(bare.step, { label: "Show your backup codes", act: "tfa", basedOn: [] }, "a bare act is a step; the product's state decides the words");
  assert.equal(bare.ask, null, "a blank question is no question");
  const nothing = normalizeAnswer({}, pkt);
  assert.deepEqual(nothing, { reading: "", confidence: "low", step: null, ask: null, basedOn: [], notes: ['confidence null read as low'] });
});

test("normalizeAnswer: what the person already settled is not offered again, by its words (the model was told, and does not always keep it)", () => {
  const pkt = { points: [], patterns: [], resolved: [{ outcome: "rejected", label: "Show the plan comparison", reason: "not-now" }, { outcome: "rejected", label: "changing your plan tier" }, { outcome: "accepted", label: "Download all your invoices" }] };
  const again = normalizeAnswer({ reading: "deciding between plans", confidence: "low", step: { act: "plans", basedOn: [] }, ask: "Starter or Team?" }, pkt);
  assert.equal(again.step, null, "the step the person dismissed comes back from the model: it is not put on the table");
  assert.equal(again.ask, "Starter or Team?", "its question stays");
  assert.deepEqual(again.notes, ["step dropped: the person already settled it"]);
  const repeat = normalizeAnswer({ reading: "Changing  your plan tier", confidence: "high", step: { act: "plans", basedOn: [] }, ask: null }, pkt);
  assert.equal(repeat.reading, "", "a reading dismissed before, word for word (case and spacing aside), is nothing to offer");
  assert.equal(repeat.step, null, "and its step with it");
  const taken = normalizeAnswer({ reading: "getting the paperwork together", confidence: "high", step: { act: "invoices", basedOn: [] }, ask: null }, pkt);
  assert.equal(taken.step, null, "a step the person took a moment ago is not offered again either");
  assert.equal(taken.reading, "getting the paperwork together", "the reading itself was never settled");
  const sureSettled = normalizeAnswer({ reading: "changing your plan tier", confidence: "high", step: { act: "plans", basedOn: [] }, ask: "Which plan?" }, pkt);   // sure, and everything it offers was settled before
  assert.deepEqual([sureSettled.reading, sureSettled.step, sureSettled.ask], ["", null, "Which plan?"], "nothing left to offer: the question is what stays, even from a sure answer");
  assert.deepEqual(sureSettled.notes, ["step dropped: the person already settled it", "reading dropped: the person already settled it"]);
  const stepOnly = normalizeAnswer({ reading: "weighing the options", confidence: "high", step: { act: "plans", basedOn: [] }, ask: "Starter or Team?" }, pkt);
  assert.deepEqual([stepOnly.reading, stepOnly.step, stepOnly.ask], ["weighing the options", null, "Starter or Team?"], "the step settled before, the reading new: the reading stands as a guess and the question is kept for a no");;
  const fresh = normalizeAnswer({ reading: "looking for their invoices", confidence: "high", step: { act: "invoices", basedOn: [] }, ask: null }, { points: [], patterns: [], resolved: [] });
  assert.equal(fresh.step.act, "invoices", "nothing settled: the step stands");
});

test("modelVerdict: an unsure model does not overrule a reading the page can explain", () => {
  const step = { label: "Export your notes before the plan ends", act: "export", basedOn: ["p9"] };
  const m = (reading, confidence, step = null, ask = null) => ({ source: "model", reading, confidence, step, ask });
  const sure = { source: "local", id: "export", reading: "ending the subscription", confidence: "high", step };
  assert.equal(modelVerdict(sure, m("reconsidering an upgrade to Pro", "low", null, "Switching to Pro, or leaving?")), "keep", "the engine's best reading stays; the model's question is kept for when the assistant asks");
  assert.equal(modelVerdict(sure, m("about to leave", "high")), "revise", "as sure as the page: the model's reading replaces it");
  assert.equal(modelVerdict(sure, m("ending the subscription", "low")), "agree", "the same reading, unsure or not");
  assert.equal(modelVerdict({ ...sure, confidence: "low" }, m("reconsidering an upgrade to Pro", "low")), "revise", "a guess gives way to a guess");
  assert.equal(modelVerdict({ ...sure, step: null }, m("thinking about the bill", "low", null, "Which?")), "revise", "a reading with no step explains nothing to click: not surer than the model");
});

test("modelDecide: the answer that reaches the page is the product's (step words, ids that exist, no step the product cannot perform)", async () => {
  const answers = [
    '{"reading":"weighing Starter against Team","confidence":"medium","step":{"label":"Compare Starter and Team plans","act":"plans","basedOn":["p1","p77"]},"ask":"Which one?"}',
    '{"reading":"about to leave","confidence":"high","step":{"label":"Offer a discount","act":"none","basedOn":["p1"]},"ask":null}',
  ];
  let i = 0;
  const fake = async () => new Response(JSON.stringify({ choices: [{ message: { content: answers[i++] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  const pkt = { points: [pt("p1", "considered", "Starter", { context: "Plan tier" })], patterns: [], resolved: [] };
  const d = await modelDecide(pkt, "story", { model: "m", key: "k", base: "http://x/v1", stream: false, product }, fake);
  assert.deepEqual([d.reading, d.confidence, d.step, d.ask, d.basedOn], ["weighing Starter against Team", "low", { label: "Show the plan comparison", act: "plans", basedOn: ["p1"] }, "Which one?", ["p1"]]);
  assert.deepEqual(d.notes, ['confidence "medium" read as low', "the step's words replaced by the product's"]);
  const dead = await modelDecide(pkt, "story", { model: "m", key: "k", base: "http://x/v1", stream: false }, fake);
  assert.deepEqual([dead.reading, dead.step, dead.basedOn], ["about to leave", null, []]);
  assert.deepEqual(dead.notes, ['step "Offer a discount" dropped: no act the product performs']);
});
