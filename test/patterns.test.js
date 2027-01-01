import { test } from "node:test";
import assert from "node:assert/strict";
import { createCore, sanitizeProposal, REASONS } from "../src/core.js";
import { createPatterns, PATTERN_KINDS } from "../src/patterns.js";

/* Patterns: the shapes actions make, read off the library's own log. Every shape here is a
 * thing a person does when something is not working for them; none of them names an intent. */

const setup = (options = {}) => {
  const clock = { t: 1_000_000 };
  const core = createCore({ now: () => clock.t, ...options });
  const at = (ms, fn) => { clock.t += ms; return fn(); };
  return { core, clock, at };
};
const shapes = (core) => core.patterns().map((p) => [p.kind, p.label ?? null, p.text]);

test("reconsidering: back to a view once after changing something there, or twice anyway", () => {
  const { core, at } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  assert.deepEqual(shapes(core), [], "left Plan for Billing: nothing yet");
  core.record("revisited", { label: "Plan", context: "Account" });
  assert.deepEqual(shapes(core), [["reconsidering", "Plan", "went back to Plan after changing something there"]]);
  at(3000, () => core.record("navigated", { label: "Help", context: "Account" }));
  at(3000, () => core.record("revisited", { label: "Plan", context: "Account" }));
  assert.deepEqual(shapes(core), [["reconsidering", "Plan", "went back to Plan 2 times"]]);
  const p = core.patterns()[0];
  assert.deepEqual(p.support.sort(), ["p1", "p2", "p4"], "the support is exactly the visits (merged into one point) and the change in between");
  const { core: many } = setup();
  many.record("navigated", { label: "Plan", context: "Account" });
  for (let i = 0; i < 5; i++) many.record("changed", { label: "Option " + i, detail: "set Option " + i });
  many.record("navigated", { label: "Billing", context: "Account" });
  many.record("revisited", { label: "Plan", context: "Account" });
  assert.equal(many.patterns()[0].support.length, 4, "the visits and the last two things done there, not every change ever made in that view");
  assert.ok(core.packet().points.find((x) => x.id === "p2").patterns.includes("reconsidering"), "the packet marks the points a shape rests on");
});

test("reconsidering needs a change or two returns: a single revisit with nothing done is not a shape", () => {
  const { core } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  assert.deepEqual(core.patterns(), []);
});

test("loop: three or more views, each seen at least twice", () => {
  // revisit kinds come from the collectors: say it the way they do
  const { core: c2 } = setup();
  const seq = [["Plan", "navigated"], ["Billing", "navigated"], ["Security", "navigated"], ["Plan", "revisited"], ["Billing", "revisited"], ["Security", "revisited"]];
  for (const [label, kind] of seq) c2.record(kind, { label, context: "Account" });
  assert.ok(!c2.patterns().some((p) => p.kind === "loop"), "one round of three tabs is a look around, not circling");
  assert.equal(c2.patterns().filter((p) => p.kind === "reconsidering").length, 0, "one return each is not reconsidering either (that needs a change, or three returns)");
  for (const [label, kind] of seq.slice(3)) c2.record(kind, { label, context: "Account" });
  const loop = c2.patterns().find((p) => p.kind === "loop");
  assert.equal(loop.text, "were going in circles between Plan, Billing and Security");
  assert.equal(loop.support.length, 6, "merged points: three views, two points each");
  assert.equal(c2.patterns().filter((p) => p.kind === "reconsidering").length, 0, "two returns each is circling, not yet reconsidering (three, or a change there)");
  const { core: c3 } = setup();
  for (const [label, kind] of seq.slice(0, 5)) c3.record(kind, { label, context: "Account" });
  assert.ok(!c3.patterns().some((p) => p.kind === "loop"), "two views back and forth is not going in circles");
});

test("dead end: a view opened for the first time and left at once, without doing anything there", () => {
  const { core, at } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });         // arrival: never a wrong turn
  core.record("read", { label: "Your plan", context: "Plan" });
  at(4000, () => core.record("navigated", { label: "Security", context: "Account" }));
  at(700, () => core.record("navigated", { label: "Plan", context: "Account" }));   // 0.7 s, nothing done: a wrong turn
  assert.deepEqual(shapes(core), [["dead-end", "Security", "opened Security but left right away"]]);
  at(4000, () => core.record("revisited", { label: "Security", context: "Account" }));
  at(900, () => core.record("clicked", { label: "Turn on two-factor", context: "Security" }));
  at(300, () => core.record("revisited", { label: "Plan", context: "Account" }));  // quick, but something was done: not a dead end
  assert.equal(core.patterns().filter((p) => p.kind === "dead-end").length, 1);
  at(4000, () => core.record("navigated", { label: "Help", context: "Account" }));
  at(2500, () => core.record("revisited", { label: "Plan", context: "Account" }));  // slow enough: not a dead end
  assert.equal(core.patterns().filter((p) => p.kind === "dead-end").length, 1);
});

test("rereading: a section read again on the same stay in its view, or twice anyway; a tab return alone is not re-reading", () => {
  const { core, at } = setup();
  core.record("navigated", { label: "Help", context: "Account" });
  core.record("read", { label: "Refunds", context: "Help" });
  core.record("read", { label: "Upgrades and prorating", context: "Help" });
  assert.deepEqual(core.patterns(), []);
  at(5000, () => core.record("reread", { label: "Refunds", context: "Help" }));         // scrolled away and back, still in Help
  assert.deepEqual(shapes(core), [["rereading", "Refunds", "read Refunds more than once"]]);
  const { core: c2, at: at2 } = setup();
  c2.record("navigated", { label: "Help", context: "Account" });
  c2.record("read", { label: "Refunds", context: "Help" });
  c2.record("navigated", { label: "Billing", context: "Account" });
  at2(6000, () => c2.record("revisited", { label: "Help", context: "Account" }));
  at2(1600, () => c2.record("reread", { label: "Refunds", context: "Help" }));        // the tab came back and re-read it: not by itself
  assert.deepEqual(c2.patterns(), []);
  c2.record("navigated", { label: "Billing", context: "Account" });
  at2(6000, () => c2.record("revisited", { label: "Help", context: "Account" }));
  at2(1600, () => c2.record("reread", { label: "Refunds", context: "Help" }));        // a third time: now it is re-reading
  assert.deepEqual(shapes(c2).filter((x) => x[0] === "rereading"), [["rereading", "Refunds", "read Refunds more than once"]]);
});

test("weighing: options rested on (desktop), chosen or not", () => {
  const { core, at } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("considered", { label: "Starter", context: "Plan tier" });
  core.record("considered", { label: "Team", context: "Plan tier" });
  assert.deepEqual(shapes(core), [["weighing", null, "looked at Starter and Team without choosing"]]);
  at(2000, () => core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" }));
  assert.deepEqual(shapes(core)[0], ["weighing", null, "weighed Starter and Team before choosing"]);
});

test("drafts: erased more than once in the same field", () => {
  const { core } = setup();
  core.record("edited", { label: "Question", detail: "started and erased a draft in Question" });
  assert.deepEqual(core.patterns(), []);
  core.record("edited", { label: "Question", detail: "started and erased a draft in Question" });
  core.record("edited", { label: "Question", detail: "started and erased a draft in Question" });
  assert.deepEqual(shapes(core), [["drafts", "Question", "erased 2 drafts in Question"]].map(([k, l, t]) => [k, l, t.replace("2", "3")]));
});

test("shapes expire with the window, forget undone actions, and never carry timing", () => {
  const { core, at } = setup({ windowMs: 60_000 });
  const a = core.record("navigated", { label: "Plan", context: "Account" });
  const b = core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  assert.equal(core.patterns().length, 1);
  core.retract(b.id);                                               // "not on purpose": the change leaves the story
  assert.deepEqual(core.patterns(), [], "with the change gone, one return is not a shape any more");
  core.record("revisited", { label: "Plan", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  assert.equal(core.patterns()[0].text, "went back to Plan 3 times", "without a change there it takes a real pace of returning");
  for (const p of core.patterns()) assert.deepEqual(Object.keys(p).sort(), ["context", "kind", "label", "strength", "support", "text"]);
  at(61_000, () => core.record("navigated", { label: "Help", context: "Account" }));
  assert.ok(core.patterns().every((p) => p.label === null || p.label === "Help"), "old shapes left with their points");
  assert.ok(!core.patterns().some((p) => p.support.includes(a.id)));
});

test("the narrative names the shapes after the points, inside the same budget rules", () => {
  const { core, at } = setup();
  core.setPlatform("desktop");
  core.setRoute("Demo");
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  core.record("read", { label: "Upgrades and prorating", context: "Help" });
  core.record("reread", { label: "Upgrades and prorating", context: "Help" });
  const out = core.prompt();
  assert.ok(out.startsWith("What the user did on this page (desktop, Demo): opened Plan in Account; chose Pro in Plan tier; opened Billing in Account; went back to Plan in Account; "), out);
  assert.ok(out.includes("read Upgrades and prorating in Help. Patterns: went back to Plan after changing something there; read Upgrades and prorating more than once. These are hints"), out);   // the re-read is told once, by its shape
  assert.ok(out.endsWith("never both."), out);
  core.reject(core.propose({ id: "x", label: "Something" }), "wrong");
  assert.ok(core.prompt().includes(" They dismissed “Something” (not what they meant). These are hints"), core.prompt());
  assert.ok(!/Take these as given/.test(out), "actions are never framed as settled intent");
  const { core: small } = setup({ budgetChars: 420 });
  for (const k of ["navigated", "changed", "navigated", "revisited"]) small.record(k, { label: "Plan", context: "Account" });
  assert.ok(small.prompt().length <= 420, small.prompt());
});

test("features: counts for a classifier, cues included, nothing typed", () => {
  const { core } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  core.record("selected", { label: "refund policy", context: "Refunds" });
  core.addCue("hesitation"); core.addCue("hesitation"); core.addCue("undo");
  const f = core.features();
  assert.deepEqual([f.occurrences, f.views, f.distinctViews, f.returns, f.changes, f.selections, f.cues.hesitation, f.cues.undo, f.patterns.reconsidering, f.patterns.loop], [5, 3, 2, 1, 1, 1, 2, 1, 1, 0]);
  assert.ok(!JSON.stringify(f).includes("refund policy"), "features are numbers");
});

test("stated: the person's own words are a point that outranks everything observed", () => {
  const { core } = setup({ maxPoints: 3 });
  for (let i = 0; i < 4; i++) core.record("selected", { label: "span " + i });   // weight 5: the strongest observed kind
  core.record("stated", { label: "I want to lower the bill without losing my notes" });
  const pts = core.packet().points;
  assert.equal(pts.length, 3);
  assert.ok(pts.some((p) => p.kind === "stated" && p.label === "I want to lower the bill without losing my notes"), "survives a full packet");
  const s = core.propose({ id: "goal", label: "Lower the bill" });
  assert.equal(core.explain(s), "How this was picked: you said “I want to lower the bill without losing my notes”, selected “span 2” and selected “span 3”.");
  assert.ok(core.prompt().includes("said “I want to lower the bill without losing my notes”"));
  assert.equal(core.record("stated", { label: "x".repeat(500) }).label.length, 120, "a statement is a sentence, clipped");
});

test("reasons: canonical words, and 'accidental' takes the premises out of the story", () => {
  assert.deepEqual([...REASONS], ["not-now", "wrong", "accidental"]);
  const { core } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  const cat = core.record("clicked", { label: "Refunds", context: "Help" });
  core.record("navigated", { label: "Billing", context: "Account" });
  const s = core.propose({ id: "refund", label: "Start a refund request", basedOn: [cat.id] });
  core.reject(s, "accidental");
  assert.ok(!core.packet().points.some((p) => p.id === cat.id), "the click was not on purpose: it is gone");
  assert.deepEqual(core.packet().resolved, [{ outcome: "rejected", label: "Start a refund request", reason: "accidental" }]);
  assert.ok(core.prompt().includes("They dismissed “Start a refund request” (was not on purpose)."), core.prompt());
  const s2 = core.propose({ id: "other", label: "Something else" });
  core.reject(s2, "wrong"); core.reject(core.propose({ id: "third", label: "Third" }), "not-now");
  const text = core.narrative();
  assert.ok(text.includes("(not what they meant)") && text.includes("(not now)"), text);
  const s3 = core.propose({ id: "free", label: "Free text reason" });
  core.reject(s3, "the cat did it");
  assert.ok(core.narrative().includes("(the cat did it)"), "a free reason passes through");
});

test("sanitizeProposal: a model can only cite points that exist, so it can never invent a trail", () => {
  const { core } = setup();
  const a = core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.record("revisited", { label: "Plan", context: "Account" });
  const pkt = core.packet();
  const ok = sanitizeProposal({ id: "annual", label: "Show monthly and annual side by side", basedOn: [a.id, "p999", 7], confidence: "low" }, pkt);
  assert.deepEqual(ok, { id: "annual", label: "Show monthly and annual side by side", basedOn: ["p1"] }, "unknown ids are dropped, extras ignored");
  assert.equal(sanitizeProposal({ label: "no id" }, pkt), null);
  assert.equal(sanitizeProposal("junk", pkt), null);
  const shape = sanitizeProposal({ id: "lost", label: "Lost?", basedOn: pkt.patterns[0].support }, pkt);
  assert.deepEqual(shape.basedOn.sort(), ["p1", "p2", "p4"], "a shape's support cites real points");
  const s = core.propose(sanitizeProposal({ id: "invented", label: "Invented", basedOn: ["nope"] }, pkt));
  assert.equal(core.explain(s), "How this was picked: this suggestion did not use anything you did on this page.");
});

test("createPatterns standalone: the log is bounded and forget() removes one occurrence or all", () => {
  const ph = (n, f = {}) => ({ times: "{n} times", reconsidering: "went back to {label}{ times}" }[n] ?? n).replace(/\{(\w+)\}/g, (m, k) => f[k] ?? m);
  const b = createPatterns({ phrase: ph, maxLog: 5 });
  for (let i = 0; i < 7; i++) b.note({ id: "p" + (i % 3), kind: "navigated", label: "V" + (i % 3), at: i });
  assert.equal(b.log().length, 5, "bounded");
  const p = createPatterns({ phrase: ph });
  for (let i = 0; i < 5; i++) p.note({ id: "p" + (i % 3), kind: "navigated", label: "V" + (i % 3), at: i });   // p0 p1 p2 p0 p1
  p.forget("p1", true);
  assert.equal(p.log().filter((q) => q.id === "p1").length, 1);
  p.forget("p1");
  assert.equal(p.log().filter((q) => q.id === "p1").length, 0);
  assert.deepEqual(PATTERN_KINDS.length, 6);
});

test("relevance: a supported point displaces only something no heavier; an important new fact is never evicted for a hover rest", () => {
  const { core } = setup({ maxPoints: 5 });
  for (let i = 0; i < 5; i++) core.record("changed", { label: "Option " + i, detail: "set Option " + i });   // weight 4: a full packet of real changes
  core.record("considered", { label: "Starter", context: "Plan tier" });
  core.record("considered", { label: "Team", context: "Plan tier" });                                   // a shape
  assert.equal(core.packet().points.filter((p) => p.kind === "considered").length, 0, "a hover rest cannot displace a change: the shape is still told, with its support ids");
  assert.equal(core.packet().patterns[0].kind, "weighing");
  const { core: c2 } = setup({ maxPoints: 5 });
  for (let i = 0; i < 4; i++) c2.record("clicked", { label: "Button " + i });                           // weight 2
  c2.record("considered", { label: "Starter", context: "Plan tier" });
  c2.record("considered", { label: "Team", context: "Plan tier" });
  assert.deepEqual(c2.packet().points.filter((p) => p.kind === "considered").length, 2, "it can displace clicks");
});

test("relevance: a shape's support displaces only light facts, never a change; what the cap keeps out is still told through the evidence (the cap's comment, made true)", () => {
  const { core, at } = setup({ maxPoints: 6 });
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Plan tier", detail: "chose Pro" });        // done in Plan: what the return will rest on
  core.record("navigated", { label: "Billing", context: "Account" });
  for (let i = 0; i < 6; i++) core.record("changed", { label: "Option " + i, detail: "set Option " + i });   // a full packet of changes: the cap drops both visits and the Pro choice
  at(4000, () => core.record("navigated", { label: "Plan", context: "Account" }));   // back to where the change was made: reconsidering rests on it
  const pkt = core.packet();
  const shape = pkt.patterns.find((p) => p.kind === "reconsidering");
  assert.ok(shape, "the shape is there, whatever the cap keeps");
  assert.deepEqual(pkt.points.filter((p) => p.kind === "changed").map((p) => p.detail), ["set Option 0", "set Option 1", "set Option 2", "set Option 3", "set Option 4", "set Option 5"], "no change made room for it: a shape's support displaces only light facts");
  assert.ok(shape.evidence.some((p) => p.detail === "chose Pro"), "and the change it rests on is told through its evidence");
  const { core: c2, at: at2 } = setup({ maxPoints: 6 });
  const first = c2.record("navigated", { label: "Plan", context: "Account" });
  const compare = c2.record("clicked", { label: "Compare plans", context: "Plan" });   // done in Plan, light: the first thing the cap drops
  c2.record("navigated", { label: "Billing", context: "Account" });
  for (let i = 0; i < 4; i++) c2.record("changed", { label: "Option " + i, detail: "set Option " + i });
  c2.record("navigated", { label: "Help", context: "Account" });                      // a light fact no shape cites
  at2(4000, () => c2.record("navigated", { label: "Plan", context: "Account" }));
  const q = c2.packet();
  assert.ok(q.points.some((p) => p.id === first.id), "with a light fact to displace, the first visit the shape rests on comes back");
  assert.ok(!q.points.some((p) => p.label === "Help"), "...and the visit no shape cites made room");
  assert.ok(q.points.filter((p) => p.kind === "changed").length === 4, "never a change");
  assert.ok(q.patterns[0].evidence.some((p) => p.id === compare.id), "the click that could not come back is still told through the evidence");
});

test("relevance: a point a shape rests on survives the packet's cap (hover rests in a full packet)", () => {
  const { core } = setup({ maxPoints: 6 });
  core.record("navigated", { label: "Plan", context: "Account" });
  for (let i = 0; i < 6; i++) core.record("clicked", { label: "Button " + i, context: "Plan" });   // weight 2: fills the cap
  core.record("considered", { label: "Starter", context: "Plan tier" });                        // weight 1: evicted on record
  assert.ok(!core.packet().points.some((p) => p.kind === "considered"), "alone, a hover rest is the first to go");
  core.record("considered", { label: "Team", context: "Plan tier" });                          // a second one: a shape
  const pkt = core.packet();
  assert.equal(pkt.points.length, 6, "still capped");
  assert.deepEqual(pkt.points.filter((p) => p.kind === "considered").map((p) => p.label), ["Starter", "Team"], "both rest on the shape, both back in");
  assert.ok(!pkt.points.some((p) => p.label === "Button 0"), "the least telling unsupported point made room");
  assert.deepEqual(pkt.points.map((p) => p.id), pkt.points.map((p) => p.at).map((_, i, a) => pkt.points[i].id), "chronological");
});

test("retract reaches a point the cap evicted but a shape still rests on (by id, by kind)", () => {
  const { core } = setup({ maxPoints: 5 });
  for (let i = 0; i < 5; i++) core.record("clicked", { label: "Button " + i });
  const a = core.record("considered", { label: "Starter", context: "Plan tier" });
  core.record("considered", { label: "Team", context: "Plan tier" });          // a shape: both are back in the packet
  assert.equal(core.packet().points.filter((p) => p.kind === "considered").length, 2);
  let seen = null; core.on("retract", (p) => { seen = p; });
  assert.equal(core.retract(a.id).id, a.id, "by id");
  assert.deepEqual(seen, { id: a.id, kind: "considered", label: "Starter", context: "Plan tier" });
  assert.ok(core.retract("considered", { label: "Team", context: "Plan tier" }), "by kind");
  assert.deepEqual(core.patterns(), [], "with both rests gone the shape is gone");
  assert.equal(core.retract("considered", { label: "Nobody" }), null);
});

test("undoing a point the cap evicted leaves the reasons of every other suggestion alone", () => {
  const { core } = setup({ maxPoints: 5 });
  const clicks = [];
  for (let i = 0; i < 5; i++) clicks.push(core.record("clicked", { label: "Button " + i }));
  const starter = core.record("considered", { label: "Starter", context: "Plan tier" });
  const team = core.record("considered", { label: "Team", context: "Plan tier" });          // a shape: evicted, still citable
  const other = core.propose({ id: "other", label: "Other", basedOn: [clicks[3].id, clicks[4].id] });
  const settled = core.propose({ id: "settled", label: "Settled", basedOn: [starter.id, team.id] });
  core.accept(settled);
  const plan = core.propose({ id: "plan", label: "Compare plans", basedOn: [starter.id, team.id] });
  core.retract(starter.id);
  assert.equal(core.explain(other), "How this was picked: you clicked Button 3 and Button 4.", "it never cited the undone point");
  assert.equal(core.explain(settled), "How this was picked: you looked at Starter and Team in Plan tier.", "already answered: its trail stays as it was");
  assert.equal(core.explain(plan), "How this was picked: you looked at Team in Plan tier.", "still on the table: it loses the undone point");
  assert.deepEqual(plan.basedOn, [team.id], "and the handle says so too");
});

test("'accidental' takes back every premise, also the ones the cap evicted", () => {
  const { core } = setup({ maxPoints: 5 });
  for (let i = 0; i < 5; i++) core.record("clicked", { label: "Button " + i });
  const starter = core.record("considered", { label: "Starter", context: "Plan tier" });
  const team = core.record("considered", { label: "Team", context: "Plan tier" });
  const taken = [];
  core.on("retract", (p) => taken.push(p.label));
  core.reject(core.propose({ id: "plan", label: "Compare plans", basedOn: [starter.id, team.id] }), "accidental");
  assert.deepEqual(taken, ["Starter", "Team"]);
  assert.deepEqual(core.patterns(), [], "nothing is left for the shape to rest on");
});

test("packet.patterns[].evidence: a shape's support as public points, even when the cap keeps them out of points", () => {
  const { core } = setup({ maxPoints: 4 });
  for (let i = 0; i < 4; i++) core.record("changed", { label: "Option " + i, detail: "set Option " + i });
  core.record("considered", { label: "Starter", context: "Plan tier" });
  core.record("considered", { label: "Team", context: "Plan tier" });
  const pkt = core.packet();
  assert.equal(pkt.points.filter((p) => p.kind === "considered").length, 0);
  const w = pkt.patterns.find((x) => x.kind === "weighing");
  assert.deepEqual(w.evidence.map((p) => [p.kind, p.label, p.context]), [["considered", "Starter", "Plan tier"], ["considered", "Team", "Plan tier"]]);
  assert.ok(!JSON.stringify(w).includes('"at"'), "no timing in the evidence");
});

test("clear(): the new story opens on the view the person is still on, so a return right after a reset still counts", () => {
  const { core } = setup();
  core.record("navigated", { label: "Plan", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("navigated", { label: "Billing", context: "Account" });
  core.clear();
  assert.deepEqual(core.packet().points.map((p) => [p.kind, p.label, p.context]), [["navigated", "Billing", "Account"]], "they are still on Billing");
  core.record("revisited", { label: "Billing", context: "Account" });
  core.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" });
  core.record("revisited", { label: "Billing", context: "Account" });
  assert.equal(core.patterns()[0].text, "went back to Billing 2 times", "the view after the reset counts as the first visit");
  core.clear();
  assert.deepEqual(core.packet().points.map((p) => p.label), ["Billing"]);
});

test("weighing: only a choice in the same group is what the weighing led to", () => {
  const told = (change) => {
    const { core, at } = setup();
    for (const label of ["Starter", "Team"]) core.record("considered", { label, context: "Plan tier" });
    at(2000, () => core.record("changed", change));
    const p = core.patterns().find((x) => x.kind === "weighing");
    return [p.text, p.support.length];
  };
  const open = ["looked at Starter and Team", 2], chose = ["weighed Starter and Team before choosing", 3];
  assert.deepEqual(told({ label: "Auto-renew", detail: "turned Auto-renew off" }), open, "an unrelated switch is no choice between them");
  assert.deepEqual(told({ label: "Pro", detail: "chose Pro in Plan" }), open, "a group with another name than the section: it may have been the choice, so never \"without choosing\"");
  assert.deepEqual(told({ label: "Team", detail: "chose Team" }), chose, "one of them");
  assert.deepEqual(told({ label: "Plan tier", detail: "chose Pro in Plan tier" }), chose, "a select named like the group");
  assert.deepEqual(told({ label: "Pro", detail: "chose Pro in Plan tier" }), chose, "a third one of the same group");
});

test("reconsidering: 'changing' is said only when something was changed; a click is something done", () => {
  const story = (...did) => {
    const { core, at } = setup();
    core.record("navigated", { label: "Plan" });
    for (const [kind, fields] of did) at(1000, () => core.record(kind, fields));
    at(2000, () => core.record("navigated", { label: "Billing" }));
    at(2000, () => core.record("revisited", { label: "Plan" }));
    return core.patterns()[0];
  };
  const click = (label) => ["clicked", { label }], pro = ["changed", { label: "Pro", detail: "chose Pro in Plan tier" }];
  const did = "went back to Plan after doing something there", changed = "went back to Plan after changing something there";
  assert.equal(story(click("Compare")).text, did);
  assert.equal(story(["selected", { label: "per month" }]).text, did);
  assert.equal(story(["edited", { label: "Note", detail: "started and erased a draft in Note" }]).text, did);
  assert.equal(story(pro).text, changed);
  assert.equal(story(["filled", { label: "Seats" }]).text, changed);
  const p = story(pro, click("Compare"), click("Print"));
  assert.equal(p.text, changed);
  assert.ok(p.support.includes("p2") && p.support.length === 4, "the change it speaks of is in its evidence: " + p.support);
});

test("reconsidering: only what was done on that view, before they came back to it", () => {
  const { core } = setup();                                     // the clock doesn't move: the order counts
  core.record("navigated", { label: "Plan", context: "Work" });
  core.record("navigated", { label: "Plan", context: "Home" });
  core.record("changed", { label: "Seats", detail: "set Seats to 3" });
  core.record("revisited", { label: "Plan", context: "Work" });
  core.record("clicked", { label: "Help" });
  assert.deepEqual(core.patterns(), [], "done on the other Plan, or after they were back");
  core.record("revisited", { label: "Plan", context: "Home" });
  assert.deepEqual(core.patterns().map((p) => [p.context, p.text]), [["Home", "went back to Plan after changing something there"]]);
});

test("drafts: a long field name does not turn an erased draft into an unfinished form", () => {
  for (const name of ["Q".repeat(48), "Q".repeat(49), "What would you like to tell us about your last order with us", "Q".repeat(200)]) {
    const { core, at } = setup();
    for (let i = 0; i < 2; i++) at(5000, () => core.record("edited", { label: name, detail: core.phrase("erasedDraft", { label: name }) }));
    core.record("edited", { label: name, detail: core.phrase("abandonedForm", { label: name }) });
    const f = core.features();
    assert.deepEqual([f.draftsErased, f.formsAbandoned, core.patterns().map((p) => p.kind)], [2, 1, ["drafts"]], name.length + " letters");
  }
});
