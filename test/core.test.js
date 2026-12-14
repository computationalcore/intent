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
  assert.equal(KINDS.length, 9);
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
    "What the user already did on this page (desktop, Pricing › Annual): opened Pricing; read Refunds in FAQ; " +
    "selected “refund policy” in FAQ; set Billing period to Annual; started and erased a draft in Question; " +
    "dismissed “Switch to annual billing” (not now). Take these as given; do not ask about them again.");
});

test("prompt: stays inside the character budget by dropping the least telling points first", () => {
  const { core } = setup({ maxPoints: 12, budgetChars: 300 });
  core.setRoute("App");
  for (let i = 0; i < 4; i++) core.record("considered", { label: "Thing " + "x".repeat(20) + i });
  for (let i = 0; i < 4; i++) core.record("clicked", { label: "Button " + "x".repeat(20) + i });
  core.record("selected", { label: "the one span that matters" });
  const out = core.prompt();
  assert.ok(out.length <= 300, out.length + " chars");
  assert.ok(out.includes("the one span that matters"));
  assert.ok(out.includes("Button xxx"), "the clicks are worth more than the hover rests");
  assert.ok(!out.includes("Thing xxx"), "all four hover rests were dropped first");
  assert.ok(out.endsWith("do not ask about them again."));
});

test("prompt: a lone oversized clause is clipped, never silently dropped", () => {
  const { core } = setup({ budgetChars: 160 });
  core.record("selected", { label: "word ".repeat(16).trim() });
  const out = core.prompt();
  assert.ok(out.length <= 160 && out.includes("word word") && out.includes("…"), out);
});

test("formatPrompt: formats a packet built elsewhere, with the same options", () => {
  const out = formatPrompt({ v: 1, platform: "touch", route: "Home", points: [{ id: "a", kind: "filled", label: "Email" }], resolved: [] }, { phrases: { tail: "" } });
  assert.equal(out, "What the user already did on this page (touch, Home): filled in Email.");
});

test("phrases: every wording can be replaced (Portuguese here)", () => {
  const pt = {
    navigated: "abriu {label}", read: "leu {label}", withContext: "{clause} em {context}", and: "e", explainLead: "Como isso foi escolhido: você ",
  };
  const { core } = setup({ phrases: pt });
  core.record("navigated", { label: "Preços" });
  core.record("read", { label: "Reembolsos", context: "FAQ" });
  const s = core.propose({ id: "a", label: "Plano anual" });
  assert.equal(core.explain(s), "Como isso foi escolhido: você abriu Preços, e leu Reembolsos em FAQ.");
});

test("propose + explain: the trail is a snapshot of the points the suggestion drew on", () => {
  const { core, clock } = setup({ windowMs: 1000 });
  core.record("navigated", { label: "Pricing" });
  core.record("read", { label: "Refunds", context: "FAQ" });
  const s = core.propose({ id: "annual", label: "Switch to annual billing" });
  assert.deepEqual(s, { id: "annual", label: "Switch to annual billing", basedOn: ["p1", "p2"], outcome: null });
  core.record("selected", { label: "refund policy" });                 // after the fact: not part of it
  assert.equal(core.explain(s), "How this was picked: you opened Pricing, and read Refunds in FAQ.");
  clock.t += 5000;                                                      // the packet moved on
  assert.deepEqual(core.packet().points, []);
  assert.equal(core.explain(s), "How this was picked: you opened Pricing, and read Refunds in FAQ.");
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
  assert.equal(core.explain(s), "How this was picked: you opened Pricing, and set Billing period to Annual.");
});

test("explain: long trails keep the most telling points and say how many more there are", () => {
  const { core } = setup({ explainPoints: 2 });
  for (let i = 0; i < 6; i++) core.record("clicked", { label: "Button " + i });
  core.record("selected", { label: "refund policy" });
  const s = core.propose({ id: "x", label: "X" });
  assert.equal(core.explain(s), "How this was picked: you clicked Button 0, selected “refund policy”, and 5 more.");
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
