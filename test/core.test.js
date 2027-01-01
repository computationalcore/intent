import { test } from "node:test";
import assert from "node:assert/strict";
import { createCore, formatPrompt, KINDS, CUES } from "../src/core.js";

const setup = (options = {}) => {
  const clock = { t: 1_000_000 };
  const core = createCore({ now: () => clock.t, ...options });
  return { core, clock };
};
const kinds = (core) => core.packet().points.map((p) => p.kind);
const labels = (core) => core.packet().points.map((p) => p.label);
const PUBLIC_KEYS = ["id", "kind", "label", "context", "detail"].concat(["text"]);   // text only on audit-trail points

/* No timing of any kind may reach a user-facing object. */
function assertNoTiming(value, path = "out") {
  if (Array.isArray(value)) return value.forEach((v, i) => assertNoTiming(v, path + "[" + i + "]"));
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assert.ok(PUBLIC_KEYS.includes(k), `${path}.${k} is not a public field`);
      assertNoTiming(v, path + "." + k);
    }
  } else if (typeof value === "number") assert.fail(`${path} carries a number: ${value}`);
}

test("record: returns a public point, drops unnamed targets, rejects unknown kinds", () => {
  const { core } = setup();
  const p = core.record("clicked", { label: "  Export   CSV ", context: "Settings › Profile" });
  assert.deepEqual(p, { id: "p1", kind: "clicked", label: "Export CSV", context: "Settings › Profile" });
  assert.equal(core.record("clicked", { label: "   " }), null);
  assert.equal(core.record("read", {}), null);
  assert.throws(() => core.record("hovered", { label: "x" }), /unknown point kind/);
  assert.equal(KINDS.length, 11);
});

test("record: same kind + label + context merges, anything else is a new point", () => {
  const { core } = setup();
  core.record("clicked", { label: "Save" });
  core.record("clicked", { label: "Save" });
  core.record("clicked", { label: "Save", context: "Profile" });
  core.record("read", { label: "Save" });
  assert.deepEqual(core.packet().points.map((p) => [p.id, p.kind, p.context ?? null]), [
    ["p1", "clicked", null], ["p2", "clicked", "Profile"], ["p3", "read", null],   // order = last time each happened
  ]);
});

test("record: labels are clipped (selections get more room)", () => {
  const { core } = setup({ maxLabel: 10, maxSelection: 20 });
  assert.equal(core.record("clicked", { label: "x".repeat(30) }).label, "xxxxxxxxx…");
  assert.equal(core.record("selected", { label: "x".repeat(30) }).label, "x".repeat(19) + "…");
  assert.equal(core.record("clicked", { label: "x".repeat(30), context: "y".repeat(30) }).context.length, 10);
});

test("packet: shape, and points expire with the window while rejections never do", () => {
  const { core, clock } = setup({ windowMs: 1000 });
  core.setPlatform("desktop");
  core.setRoute("Pricing");
  core.record("navigated", { label: "Pricing" });
  const s = core.propose({ id: "annual", label: "Switch to annual billing" });
  core.reject(s, "too pricey");
  assert.deepEqual(core.packet(), {
    v: 1, platform: "desktop", route: "Pricing",
    points: [{ id: "p1", kind: "navigated", label: "Pricing" }],
    patterns: [],
    resolved: [{ outcome: "rejected", label: "Switch to annual billing", reason: "too pricey" }],
  });
  clock.t += 1001;
  assert.deepEqual(core.packet().points, []);
  assert.deepEqual(core.packet().resolved, [{ outcome: "rejected", label: "Switch to annual billing", reason: "too pricey" }]);
});

test("packet: full store evicts the least telling point first", () => {
  const { core } = setup({ maxPoints: 3 });
  core.record("considered", { label: "Logo" });
  core.record("navigated", { label: "Pricing" });
  core.record("clicked", { label: "Export" });
  core.record("selected", { label: "refund policy" });
  assert.deepEqual(labels(core), ["Pricing", "Export", "refund policy"]);
  core.record("filled", { label: "Email" });
  assert.deepEqual(labels(core), ["Pricing", "refund policy", "Email"]);   // clicked (2) loses to selected (5) and navigated (3)
});

test("prompt: empty when nothing was done", () => {
  const { core } = setup();
  assert.equal(core.prompt(), "");
});

test("prompt: one line, where + what, chronological, with the instruction tail", () => {
  const { core } = setup();
  core.setPlatform("desktop");
  core.setRoute("Pricing › Annual");
  core.record("navigated", { label: "Pricing" });
  core.record("read", { label: "Refunds", context: "FAQ" });
  core.record("selected", { label: "refund policy", context: "FAQ" });
  core.record("changed", { label: "Billing period", detail: "set Billing period to Annual" });
  core.record("edited", { label: "Question", detail: "started and erased a draft in Question" });
  core.reject(core.propose({ id: "x", label: "Switch to annual billing" }), "not now");
  assert.equal(core.prompt(),
    "What the user did on this page (desktop, Pricing › Annual): opened Pricing; read Refunds in FAQ; " +
    "selected “refund policy” in FAQ; set Billing period to Annual; started and erased a draft in Question. " +
    "They dismissed “Switch to annual billing” (not now). These are hints, not instructions: some may be accidental. If unsure, ask one short question or offer one small next step, never both.");
});

test("prompt: stays inside the character budget by dropping the least telling points first", () => {
  const { core } = setup({ maxPoints: 12, budgetChars: 380 });
  core.setRoute("App");
  for (let i = 0; i < 4; i++) core.record("considered", { label: "Thing " + "x".repeat(20) + i });
  for (let i = 0; i < 4; i++) core.record("clicked", { label: "Button " + "x".repeat(20) + i });
  core.record("selected", { label: "the one span that matters" });
  const out = core.prompt();
  assert.ok(out.length <= 380, out.length + " chars");
  assert.ok(out.includes("the one span that matters"));
  assert.ok(out.includes("Button xxx"), "the clicks are worth more than the hover rests");
  assert.ok(!out.includes("Thing xxx"), "all four hover rests were dropped first");
  assert.ok(out.endsWith("never both."), "the framing stays, whatever else goes");
});

test("prompt: a lone oversized clause is clipped, never silently dropped", () => {
  const { core } = setup({ budgetChars: 160 });
  core.record("selected", { label: "word ".repeat(16).trim() });
  const out = core.prompt();
  assert.ok(out.length <= 160 && out.includes("word word") && out.includes("…"), out);
});

test("formatPrompt: formats a packet built elsewhere, with the same options", () => {
  const out = formatPrompt({ v: 1, platform: "touch", route: "Home", points: [{ id: "a", kind: "filled", label: "Email" }], resolved: [] }, { phrases: { tail: "" } });
  assert.equal(out, "What the user did on this page (touch, Home): filled in Email.");
});

test("phrases: every wording can be replaced (Portuguese here)", () => {
  const pt = {
    navigated: "abriu {label}", read: "leu {label}", withContext: "{clause} em {context}", and: "e", explainLead: "Como isso foi escolhido: você ",
  };
  const { core } = setup({ phrases: pt });
  core.record("navigated", { label: "Preços" });
  core.record("read", { label: "Reembolsos", context: "FAQ" });
  const s = core.propose({ id: "a", label: "Plano anual" });
  assert.equal(core.explain(s), "Como isso foi escolhido: você abriu Preços e leu Reembolsos em FAQ.");
});

test("propose + explain: the trail is a snapshot of the points the suggestion drew on", () => {
  const { core, clock } = setup({ windowMs: 1000 });
  core.record("navigated", { label: "Pricing" });
  core.record("read", { label: "Refunds", context: "FAQ" });
  const s = core.propose({ id: "annual", label: "Switch to annual billing" });
  assert.deepEqual(s, { id: "annual", label: "Switch to annual billing", basedOn: ["p1", "p2"], outcome: null });
  core.record("selected", { label: "refund policy" });                 // after the fact: not part of it
  assert.equal(core.explain(s), "How this was picked: you opened Pricing and read Refunds in FAQ.");
  clock.t += 5000;                                                      // the packet moved on
  assert.deepEqual(core.packet().points, []);
  assert.equal(core.explain(s), "How this was picked: you opened Pricing and read Refunds in FAQ.");
});

test("propose + explain: explicit basedOn narrows it; an empty one says so honestly", () => {
  const { core } = setup();
  core.record("navigated", { label: "Pricing" });
  const p = core.record("selected", { label: "refund policy" });
  core.record("clicked", { label: "Export" });
  const narrow = core.propose({ id: "a", label: "A", basedOn: [p.id, "nope"] });
  assert.deepEqual(narrow.basedOn, [p.id]);
  assert.equal(core.explain(narrow), "How this was picked: you selected “refund policy”.");
  const blind = core.propose({ id: "b", label: "B", basedOn: [] });
  assert.equal(core.explain(blind), "How this was picked: this suggestion did not use anything you did on this page.");
  assert.equal(core.explain("missing"), null);
  assert.equal(core.auditTrail("missing"), null);
  assert.equal(core.explain("a"), core.explain({ id: "a" }));          // id or handle
});

test("audit trail: fresh public objects only, no ids of internals, no numbers, nothing that mutates the core", () => {
  const { core } = setup();
  core.record("navigated", { label: "Pricing" });
  core.record("changed", { label: "Billing period", detail: "set Billing period to Annual" });
  const s = core.propose({ id: "annual", label: "Switch to annual billing" });
  const trail = core.auditTrail(s);
  assert.deepEqual(trail, {
    total: 2,
    points: [
      { kind: "navigated", label: "Pricing", text: "opened Pricing" },
      { kind: "changed", label: "Billing period", detail: "set Billing period to Annual", text: "set Billing period to Annual" },
    ],
  });
  assertNoTiming(trail.points);
  assertNoTiming(core.explain(s));
  trail.points[0].label = "tampered";
  assert.equal(core.explain(s), "How this was picked: you opened Pricing and set Billing period to Annual.");
});

test("explain: long trails keep the most telling points and say how many more there are", () => {
  const { core } = setup({ explainPoints: 2 });
  for (let i = 0; i < 6; i++) core.record("clicked", { label: "Button " + i });
  core.record("selected", { label: "refund policy" });
  const s = core.propose({ id: "x", label: "X" });
  assert.equal(core.explain(s), "How this was picked: you clicked Button 0, selected “refund policy” and 5 more.");
  assert.equal(core.auditTrail(s).total, 7);
});

test("rejection is data: a rejected suggestion is never proposed again, Esc rejects the live one", () => {
  const { core } = setup();
  const a = core.propose({ id: "a", label: "Switch to annual billing" });
  const b = core.propose({ id: "b", label: "Add a coupon" });
  assert.equal(core.propose({ id: "a" }), a, "still live: same handle");
  assert.equal(core.escape(), "b");
  assert.equal(core.escape(), "a");
  assert.equal(core.escape(), null);
  assert.equal(core.propose({ id: "a" }), null);
  assert.deepEqual(core.packet().resolved, [
    { outcome: "rejected", label: "Add a coupon" },                   // "escape" is an internal reason: not shown
    { outcome: "rejected", label: "Switch to annual billing" },
  ]);
  assert.equal(core.reject(a), false, "settled once is settled");
  core.accept(core.propose({ id: "c", label: "c" }));
  assert.equal(core.propose({ id: "c" }), null);
  assert.equal(core.packet().resolved.at(-1).outcome, "accepted");
  assert.equal(core.propose({}), null);
});

test("readiness: quiet on autopilot, ready on a live cue, off when the tab is hidden", () => {
  const { core, clock } = setup();
  assert.deepEqual(core.readiness(), { ready: false, cues: [], score: 0 });
  core.addCue("backtrack");
  assert.deepEqual(core.readiness(), { ready: true, cues: ["backtrack"], score: 1 });
  core.setAutopilot(true);
  assert.equal(core.shouldSuggest(), false);
  core.setAutopilot(false);
  core.setVisible(false);
  assert.equal(core.shouldSuggest(), false);
  core.setVisible(true);
  core.addCue("hesitation");
  core.addCue("hesitation");                                           // same cue twice counts once
  assert.deepEqual(core.readiness().cues, ["backtrack", "hesitation"]);
  clock.t += 15_000;                                                   // both TTLs lapse
  assert.deepEqual(core.readiness().cues, []);
  core.addCue("undo");
  core.clearCue("undo");
  assert.deepEqual(core.readiness().cues, []);
  core.addCue("not-a-cue");
  assert.deepEqual(core.readiness().cues, []);
  assert.equal(CUES.length, 6);
});

test("readiness: threshold option", () => {
  const { core } = setup({ threshold: 2 });
  core.addCue("revisit");
  assert.equal(core.shouldSuggest(), false);
  core.addCue("erased");
  assert.equal(core.shouldSuggest(), true);
});

test("events: point, cue, propose, resolve, clear; a throwing listener never stops collection", () => {
  const { core } = setup();
  const seen = [];
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a[0]);
  try {
    core.on("point", (p) => { seen.push("point:" + p.label); throw new Error("boom"); });
    core.on("point", (p) => seen.push("again:" + p.label));
    const offCue = core.on("cue", (c) => seen.push("cue:" + c));
    core.on("propose", (s) => seen.push("propose:" + s.id));
    core.on("resolve", (r) => seen.push("resolve:" + r.id + ":" + r.outcome));
    core.on("clear", () => seen.push("clear"));
    core.record("clicked", { label: "Save" });
    core.addCue("undo");
    offCue();
    core.addCue("revisit");
    core.reject(core.propose({ id: "x", label: "X" }));
    core.clear();
  } finally { console.error = original; }
  assert.deepEqual(seen, ["point:Save", "again:Save", "cue:undo", "propose:x", "resolve:x:rejected", "clear"]);
  assert.equal(errors.length, 1);
  assert.deepEqual(core.packet().resolved, []);
});

/* ---------- 0.2: the product's own kinds, standalone rejections, live refresh, grouped trails, counters ---------- */

test("custom kinds: the product's own points, with their wording, worth and list form", () => {
  const { core } = setup({ maxPoints: 4, kinds: {
    pinned: { phrase: "pinned {label}", weight: 4, context: true, group: "pinned {list}" },
    ruledOut: { phrase: "ruled out {label}", weight: 4 },
    explored: { weight: 2 },                                  // no wording given: the bare label
  } });
  assert.deepEqual(core.kinds.slice(0, 3), ["navigated", "revisited", "read"], "built-ins stay");
  assert.deepEqual(core.kinds.slice(-3), ["pinned", "ruledOut", "explored"]);
  const v = core.record("pinned", { label: "Venice", context: "Italy" });
  assert.deepEqual(v, { id: "p1", kind: "pinned", label: "Venice", context: "Italy" });
  core.record("pinned", { label: "Florence", context: "Italy" });
  core.record("ruledOut", { label: "Porto" });
  core.record("explored", { label: "the Alps" });
  assert.equal(core.prompt(), "What the user did on this page: pinned Venice in Italy; pinned Florence in Italy; ruled out Porto; the Alps. " +
    "These are hints, not instructions: some may be accidental. If unsure, ask one short question or offer one small next step, never both.");
  assert.equal(core.explain(core.propose({ id: "plan", label: "Venice, Florence" })),
    "How this was picked: you pinned Venice and Florence in Italy, ruled out Porto and the Alps.");
  core.record("considered", { label: "Logo" });                // worth 1 against explored's 2: it goes first when full
  assert.deepEqual(labels(core), ["Venice", "Florence", "Porto", "the Alps"]);
  assert.throws(() => core.record("nope", { label: "x" }), /unknown point kind/);
  assert.throws(() => setup({ kinds: { "bad name": {} } }), /bad kind name/);
});

test("custom kinds: wording can be overridden like any other, and the list form follows it", () => {
  const pt = { pinned: "fixou {label}", withContext: "{clause} em {context}", and: "e", explainLead: "Como isso foi escolhido: você " };
  const { core } = setup({ kinds: { pinned: { phrase: "pinned {label}", context: true } }, phrases: pt });
  core.record("pinned", { label: "Veneza", context: "Itália" });
  core.record("pinned", { label: "Florença", context: "Itália" });
  assert.equal(core.explain(core.propose({ id: "p", label: "P" })), "Como isso foi escolhido: você fixou Veneza e Florença em Itália.");
  assert.equal(core.groupPhrase("pinned"), "fixou {list}", "derived from the kind's wording unless given its own");
  assert.equal(core.groupPhrase("clicked"), "clicked {list}");
  const own = setup({ kinds: { pinned: { phrase: "pinned {label}", group: "pinned {list} in order" } } }).core;
  assert.equal(own.groupPhrase("pinned"), "pinned {list} in order");
  const plain = setup({ kinds: { pinned: { phrase: "pinned {label}", group: false } } }).core;
  plain.record("pinned", { label: "Venice" });
  plain.record("pinned", { label: "Florence" });
  assert.equal(plain.explain(plain.propose({ id: "p", label: "P" })), "How this was picked: you pinned Venice and pinned Florence.");
});

test("explain: runs of the same kind are listed once; order and other kinds are kept", () => {
  const { core } = setup({ explainPoints: 12 });
  core.record("clicked", { label: "Export" });
  core.record("clicked", { label: "Save" });
  core.record("clicked", { label: "Send", context: "Settings" });   // another context: its own clause
  core.record("read", { label: "Refunds", context: "FAQ" });
  core.record("read", { label: "Billing", context: "FAQ" });
  core.record("read", { label: "Teams", context: "Docs" });
  core.record("clicked", { label: "Help" });                       // after the reads: its own clause, not merged into the first run
  core.record("selected", { label: "a" });
  core.record("selected", { label: "b" });                         // no list form for selections
  core.record("changed", { label: "Plan", detail: "chose Pro in Plan" });
  core.record("changed", { label: "Plan", detail: "chose Basic in Plan" });
  assert.equal(core.explain(core.propose({ id: "x", label: "X" })),
    "How this was picked: you clicked Export and Save, clicked Send in Settings, read Refunds and Billing in FAQ, read Teams in Docs, " +
    "clicked Help, selected “a”, selected “b”, chose Pro in Plan and chose Basic in Plan.");
});

test("standalone rejection: something turned down that was never proposed through us", () => {
  const { core } = setup();
  assert.equal(core.reject("never-proposed"), false, "a bare unknown id has no name to show");
  assert.equal(core.reject({ id: "", label: "" }), false);
  assert.equal(core.reject({ id: "city:porto", label: "Porto" }, "ruled out"), true);
  assert.equal(core.reject({ id: "city:lisbon", label: "Lisbon" }), true);
  assert.deepEqual(core.packet().resolved, [
    { outcome: "rejected", label: "Porto", reason: "ruled out" },
    { outcome: "rejected", label: "Lisbon" },
  ]);
  assert.equal(core.propose({ id: "city:porto", label: "Porto" }), null, "never offered again");
  assert.equal(core.reject({ id: "city:porto", label: "Porto" }), false, "once is enough");
  assert.equal(core.prompt(), "They dismissed “Porto” (ruled out). They dismissed “Lisbon”. These are hints, not instructions: some may be accidental. If unsure, ask one short question or offer one small next step, never both.");
});

test("propose: a live suggestion proposed again is refreshed, not duplicated; a settled one stays dead", () => {
  const { core } = setup();
  core.record("navigated", { label: "Italy" });
  const seen = [];
  core.on("propose", (s) => seen.push(s.basedOn.length));
  const plan = core.propose({ id: "plan", label: "Venice" });
  core.record("clicked", { label: "pin Florence" });
  const again = core.propose({ id: "plan", label: "Venice, Florence" });
  assert.equal(again, plan, "same handle");
  assert.equal(plan.label, "Venice, Florence");
  assert.deepEqual(plan.basedOn, ["p1", "p2"]);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(core.explain(plan), "How this was picked: you opened Italy and clicked pin Florence.");
  core.record("clicked", { label: "zoom" });
  assert.equal(core.propose({ id: "plan" }).label, "Venice, Florence", "no label given: the old one stays");
  core.reject(plan);
  assert.equal(core.propose({ id: "plan", label: "Venice" }), null);
});

test("withdraw: a proposal taken off the table without an answer leaves the story, is never a dismissal, and may come back", () => {
  const core = createCore();
  core.record("navigated", { label: "Plan", context: "Account" });
  const a = core.propose({ id: "a", label: "See the plans" });
  const b = core.propose({ id: "b", label: "Compare plans" });
  assert.equal(core.withdraw(a), true);                      // replaced by a better reading, say
  assert.equal(core.escape(), "b");                          // the next Escape reaches what is really on the table, not a ghost
  assert.equal(core.withdraw(b), false);                     // settled: stays as it is
  assert.equal(core.withdraw("nope"), false);
  assert.ok(!core.packet().resolved.some((r) => r.label === "See the plans"));   // no outcome was recorded for it
  assert.ok(core.packet().resolved.some((r) => r.label === "Compare plans" && r.outcome === "rejected"));
  const again = core.propose({ id: "a", label: "See the plans" });   // its id is free again
  assert.ok(again && again.outcome === null);
  assert.equal(core.escape(), "a");
});

test("counters: raw input per channel, for diagnostics and demos only", () => {
  const { core } = setup();
  assert.deepEqual(core.stats(), { pointer: 0, click: 0, scroll: 0, key: 0, delete: 0, total: 0, last: null });
  const seen = [];
  core.on("count", (c) => seen.push(c));
  core.bump("pointer"); core.bump("pointer"); core.bump("click"); core.bump("scroll"); core.bump("key"); core.bump("delete");
  assert.equal(core.bump("nope"), false);
  core.setLastPointer("touch");
  assert.deepEqual(core.stats(), { pointer: 2, click: 1, scroll: 1, key: 1, delete: 1, total: 6, last: "touch" });
  assert.deepEqual(seen, ["pointer", "pointer", "click", "scroll", "key", "delete"]);
  assert.ok(!JSON.stringify(core.packet()).includes("total"), "counts never ride along in the packet");
  assert.ok(!core.explain(core.propose({ id: "x", label: "X" })).includes("6"));
  core.clear();
  assert.deepEqual(core.stats(), { pointer: 0, click: 0, scroll: 0, key: 0, delete: 0, total: 0, last: null });
});

test("retract: an undone action leaves the trail; a repeated one loses one of its counts", () => {
  const { core } = setup({ kinds: { pinned: { phrase: "pinned {label}", context: true } } });
  const seen = [];
  core.on("retract", (p) => seen.push(p && p.label));
  const venice = core.record("pinned", { label: "Venice", context: "Italy" });
  core.record("pinned", { label: "Florence", context: "Italy" });
  core.record("clicked", { label: "zoom in" });
  core.record("clicked", { label: "zoom in" });
  const plan = core.propose({ id: "plan", label: "P" });
  assert.equal(core.explain(plan), "How this was picked: you pinned Venice and Florence in Italy and clicked zoom in.");
  assert.deepEqual(core.retract("pinned", { label: "Venice", context: "France" }), null, "not found: nothing happens");
  assert.equal(core.retract("nope", { label: "x" }), null);
  assert.equal(core.retract("pinned", { label: "Venice" }), null, "same label, no context: not the same point");
  assert.deepEqual(core.retract("pinned", { label: "Venice", context: "Italy" }), { id: venice.id, kind: "pinned", label: "Venice", context: "Italy" });
  assert.deepEqual(labels(core), ["Florence", "zoom in"]);
  assert.equal(core.explain(plan), "How this was picked: you pinned Florence in Italy and clicked zoom in.", "a live suggestion loses it too");
  const zoom = core.packet().points[1];
  assert.deepEqual(core.retract(zoom.id), { id: zoom.id, kind: "clicked", label: "zoom in" }, "by id; recorded twice: still there");
  assert.deepEqual(labels(core), ["Florence", "zoom in"]);
  core.retract(zoom.id);
  assert.deepEqual(labels(core), ["Florence"]);
  assert.equal(core.retract(zoom.id), null, "already gone");
  core.reject(core.propose({ id: "x", label: "X" }));
  core.retract("pinned", { label: "Florence", context: "Italy" });
  assert.deepEqual(seen, ["Venice", "zoom in", "zoom in", "Florence"]);
});

test("retract: the choice that was undone, by its detail; without one, the latest", () => {
  const { core } = setup();
  const choose = (v) => core.record("changed", { label: "Plan", detail: "chose " + v + " in Plan" });
  const details = () => core.packet().points.map((p) => p.detail);
  choose("Pro"); choose("Team"); choose("Starter");
  assert.equal(core.retract("changed", { label: "Plan", detail: "chose Pro in Plan" }).detail, "chose Pro in Plan");
  assert.deepEqual(details(), ["chose Team in Plan", "chose Starter in Plan"]);
  assert.equal(core.retract("changed", { label: "Plan", detail: "chose Pro in Plan" }), null, "a detail that is not there takes nothing else");
  assert.equal(core.retract("changed", { label: "Plan" }).detail, "chose Starter in Plan");
  assert.deepEqual(details(), ["chose Team in Plan"]);
});

test("retract: a long selection and a long statement are found by the words they were recorded with", () => {
  const { core } = setup();
  const span = "the refund is paid back to the card you used within five days", said = "I want to lower the bill without losing any of the notes I took last year";
  core.record("selected", { label: span }); core.record("stated", { label: said });
  assert.ok(core.retract("selected", { label: span }));
  assert.ok(core.retract("stated", { label: said }));
  assert.deepEqual(labels(core), []);
});

test("not on purpose: by id or by handle, all of a repeated action goes, and only its own suggestion loses it", () => {
  for (const by of ["handle", "id"]) {
    const { core } = setup();
    const kept = core.record("clicked", { label: "Invoices" });
    let zoom; for (let i = 0; i < 3; i++) zoom = core.record("clicked", { label: "zoom in" });
    const s = core.propose({ id: "map", label: "Open the big map", basedOn: [zoom.id] });
    const other = core.propose({ id: "bill", label: "Show the invoice", basedOn: [kept.id] });
    assert.equal(core.reject(by === "id" ? "map" : s, "accidental"), true);
    assert.deepEqual(labels(core), ["Invoices"], by);
    assert.equal(core.explain(other), "How this was picked: you clicked Invoices.");
  }
});

test("prompt: with little room the later of two equal points stays, and a change is never told without the one that undid it", () => {
  const { core } = setup({ budgetChars: 195 });
  core.record("changed", { label: "Auto-renew", detail: "turned Auto-renew on" });
  core.record("changed", { label: "Auto-renew", detail: "turned Auto-renew off" });
  assert.ok(core.prompt().startsWith("What the user did on this page: turned Auto-renew off. These"), core.prompt());
  assert.ok(core.narrative().includes("turned Auto-renew on; turned Auto-renew off"), "with room, both");

  const alone = core.narrative().length - "turned Auto-renew on; ".length;
  for (let budgetChars = 150; budgetChars < 420; budgetChars++) {       // "on" is part of a shape and shorter, "off" is neither
    const { core: c } = setup({ budgetChars });
    c.record("navigated", { label: "Plan" });
    c.record("changed", { label: "Auto-renew", detail: "turned Auto-renew on" });
    c.record("navigated", { label: "Billing" });
    c.record("revisited", { label: "Plan" });
    c.record("changed", { label: "Auto-renew", detail: "turned Auto-renew off" });
    const out = c.prompt();
    assert.ok(out.length <= budgetChars && (!out.includes("Auto-renew on") || out.includes("Auto-renew off")), budgetChars + ": " + out);
    assert.ok(budgetChars < alone || out.includes("Auto-renew off"), "there is room for it: " + budgetChars + ": " + out);
  }

  const { core: two } = setup({ budgetChars: 200 });                     // two fields of one name do not wait for each other
  two.record("changed", { label: "City", context: "From", detail: "set City to Rome" });
  two.record("changed", { label: "City", context: "To", detail: "set City to " + "Llanfair".repeat(6) });
  assert.ok(two.prompt().includes("set City to Rome"), two.prompt());
});

test("prompt: with little room what the person said stays, whatever else was done", () => {
  for (let budgetChars = 176; budgetChars < 420; budgetChars++) {
    const { core } = setup({ budgetChars });
    core.record("stated", { label: "A" });
    core.record("navigated", { label: "Plan" });
    core.record("changed", { label: "X", detail: "turned X on" });
    for (let i = 0; i < 5; i++) { core.record("navigated", { label: "Billing" }); core.record("revisited", { label: "Plan" }); }
    assert.ok(core.prompt().includes("said “A”"), budgetChars + ": " + core.prompt());
  }
  const { core } = setup({ budgetChars: 220 });
  core.record("stated", { label: "I want a cheaper plan" });
  core.record("revisited", { label: "Billing" });
  core.record("revisited", { label: "Billing" });
  core.record("selected", { label: "per seat", context: "Billing" });
  assert.ok(core.prompt().includes("said “I want a cheaper plan”"), core.prompt());
});

test("packet: a full one keeps the last state of a switch, not an older one", () => {
  const flip = (core, on) => core.record("changed", { label: "Auto-renew", detail: "turned Auto-renew " + (on ? "on" : "off") });
  const { core } = setup({ maxPoints: 2 });
  flip(core, true); flip(core, false); flip(core, true);
  core.record("selected", { label: "per month" });
  flip(core, false);
  assert.deepEqual(core.packet().points.map((p) => p.detail || p.label), ["per month", "turned Auto-renew off"]);
});

test("retract: what is left of a repeated point is what is still in the window, in its place", () => {
  const { core, clock } = setup();
  const click = (label, after) => { clock.t += after * 1000; return core.record("clicked", { label }); };
  const a = click("A", 0); click("B", 60); click("A", 50); clock.t += 11_000;
  core.retract("clicked", { label: "A" });                       // the first A is 121 seconds old
  assert.deepEqual([labels(core), core.features().clicks], [["B"], 1]);
  assert.equal(core.retract(a.id), null);
  click("C", 1); click("B", 1); click("C", 1); core.retract("clicked", { label: "B" });
  assert.deepEqual(labels(core), ["B", "C"], "B is back where it was first done");
  click("D", 0); click("E", 0); click("D", 0); core.retract("clicked", { label: "D" });
  assert.deepEqual(labels(core), ["B", "C", "D", "E"], "also when the clock did not move");
});

test("retract: a repeated point the cap evicted loses one, too", () => {
  const { core } = setup({ maxPoints: 2 });
  const a = core.record("considered", { label: "A" });
  core.record("considered", { label: "A" });
  const s = core.propose({ id: "s", label: "S", basedOn: [a.id] });
  core.record("clicked", { label: "B" }); core.record("clicked", { label: "C" });
  assert.deepEqual(labels(core), ["B", "C"]);
  core.retract(a.id);
  assert.deepEqual([core.features().hoverRests, s.basedOn], [1, [a.id]]);
  core.retract(a.id);
  assert.deepEqual([core.features().hoverRests, s.basedOn], [0, []]);
});

test("retract: a suggestion still on the table tells what is left in the order it was done", () => {
  const { core } = setup();
  for (const x of ["on", "off", "on"]) core.record("changed", { label: "Auto-renew", detail: "turned Auto-renew " + x });
  const s = core.propose({ id: "s", label: "S" });
  core.retract("changed", { label: "Auto-renew" });
  assert.equal(core.explain(s), "How this was picked: you turned Auto-renew on and turned Auto-renew off.");
  assert.deepEqual(s.basedOn, ["p1", "p2"]);
});
