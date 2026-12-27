import { test } from "node:test";
import assert from "node:assert/strict";
import { createCore } from "../src/core.js";
import { createCollectors } from "../src/collectors.js";
import { FakePage, el, ctl } from "./fake-page.js";

const setup = (collectors = {}, coreOptions = {}) => {
  const page = new FakePage();
  const core = createCore({ now: () => page.now(), ...coreOptions });
  const c = createCollectors(core, page, collectors);
  return { page, core, c };
};
const points = (core) => core.packet().points.map((p) => [p.kind, p.label, p.context ?? null, p.detail ?? null]);
const cues = (core) => core.readiness().cues;

/* ---------- navigation ---------- */

test("navigation: arriving, moving on, and coming back (a backtrack is a cue)", () => {
  const { page, core } = setup();
  assert.deepEqual(points(core), [["navigated", "Home", null, null]]);
  page.go("Pricing");
  page.go("FAQ");
  page.go("FAQ");                                            // same view again: nothing new
  page.go("Pricing");
  assert.deepEqual(points(core), [
    ["navigated", "Home", null, null], ["navigated", "Pricing", null, null],
    ["navigated", "FAQ", null, null], ["revisited", "Pricing", null, null],
  ]);
  assert.equal(core.packet().route, "Pricing");
  assert.deepEqual(cues(core), ["backtrack"]);
  assert.equal(core.shouldSuggest(), true);
});

test("navigation: tabs are in-page views; a return to a tab is a revisit", () => {
  const { page, core } = setup();
  const reviews = el(), specs = el(), body = el();
  page.actions.set(reviews, { label: "Reviews", nav: "tab", context: "Product" });
  page.actions.set(specs, { label: "Specs", nav: "tab", context: "Product" });
  page.actions.set(body, null);
  page.click(reviews);
  page.click(reviews);
  page.click(specs);
  page.click(reviews);
  page.click(body);
  assert.deepEqual(points(core).slice(1), [
    ["navigated", "Reviews", "Product", null], ["navigated", "Specs", "Product", null], ["revisited", "Reviews", "Product", null],
  ]);
  assert.deepEqual(cues(core), ["backtrack"]);
});

/* ---------- controls ---------- */

test("clicks: the target's name, with its section; controls and ignored subtrees are not clicks", () => {
  const { page, core } = setup();
  const save = el(), icon = el(), box = el(), pw = el();
  page.actions.set(save, { label: "Export CSV", nav: null, context: "Settings › Profile" });
  page.actions.set(icon, { label: "Save", nav: null, context: null });
  page.actions.set(box, { control: true, label: "Annual" });
  page.actions.set(pw, { label: "hunter2", nav: null, context: null });
  page.ignored.add(pw);
  page.click(save);
  page.click(icon);
  page.click(icon);
  page.click(box);
  page.click(pw);
  page.click(el());
  assert.deepEqual(points(core).slice(1), [["clicked", "Export CSV", "Settings › Profile", null], ["clicked", "Save", null, null]]);
});

test("clicks: a real link is recorded only when no route change follows it", () => {
  const { page, core } = setup();
  const nav = el(), out = el();
  page.actions.set(nav, { label: "FAQ", nav: null, link: true, context: null });
  page.actions.set(out, { label: "Docs", nav: null, link: true, context: null });
  page.click(nav);
  page.go("Faq");                                              // the link navigated: the route says it
  page.advance(300);
  page.click(out);                                             // opened elsewhere: still a click
  page.advance(299);
  assert.deepEqual(points(core).slice(1), [["navigated", "Faq", null, null]]);
  page.advance(1);
  assert.deepEqual(points(core).at(-1), ["clicked", "Docs", null, null]);
});

test("choices: an ARIA radio group names its group; a bare radio does not", () => {
  const { page, core } = setup();
  const a = el(), b = el();
  page.controls.set(a, ctl(a, { type: "radio", label: "comfort", value: "comfort", group: "budget", context: "budget" }));
  page.controls.set(b, ctl(b, { type: "radio", label: "Annual", value: "Annual", context: null }));
  page.change(a); page.advance(300);
  page.change(b); page.advance(300);
  assert.deepEqual(points(core).slice(1), [["changed", "budget", null, "chose comfort in budget"], ["changed", "Annual", null, "chose Annual"]]);   // the group is the point's name, like a select's: another option is the same thing changed again
});

test("choices: a select, a checkbox, a radio, a slider and a file input each become one plain sentence", () => {
  const { page, core } = setup();
  const sel = el(), chk = el(), radio = el(), range = el(), file = el();
  page.controls.set(sel, ctl(sel, { type: "select", label: "Billing period", value: "Annual" }));
  page.controls.set(chk, ctl(chk, { type: "checkbox", label: "Auto-renew", value: true }));
  page.controls.set(radio, ctl(radio, { type: "radio", label: "Annual", value: "Annual", context: "Plan" }));
  page.controls.set(range, ctl(range, { type: "value", label: "Volume", value: "60" }));
  page.controls.set(file, ctl(file, { type: "file", label: "Invoice", value: null }));
  page.input(sel); page.change(sel);                         // both events, one settle window, one point
  page.advance(300);
  page.input(sel); page.advance(300);                        // same value again: nothing new
  page.change(chk); page.advance(300);
  page.change(radio); page.advance(300);
  page.input(range); page.input(range); page.input(range); page.advance(300);
  page.change(file); page.advance(300);
  page.controls.set(chk, ctl(chk, { type: "checkbox", label: "Auto-renew", value: false }));
  page.change(chk); page.advance(300);
  assert.deepEqual(points(core).slice(1), [
    ["changed", "Billing period", null, "chose Annual in Billing period"],
    ["changed", "Auto-renew", null, "turned Auto-renew on"],
    ["changed", "Annual", null, "chose Annual"],
    ["changed", "Volume", null, "set Volume to 60"],
    ["changed", "Invoice", null, "attached a file in Invoice"],
    ["changed", "Auto-renew", null, "turned Auto-renew off"],
  ]);
});

test("text fields: filled-in is recorded on commit, as the field's name only, never its content", () => {
  const { page, core } = setup();
  const q = el(), secret = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Question", len: 12, filled: true }));
  page.controls.set(secret, ctl(secret, { type: "text", label: "Card number", len: 16, filled: true }));
  page.ignored.add(secret);
  page.input(q);                                             // still typing: nothing
  page.advance(300);
  page.change(secret);
  page.controls.set(q, ctl(q, { type: "text", label: "Question", len: 0, filled: false }));
  page.change(q);                                            // committed empty: nothing
  page.controls.set(q, ctl(q, { type: "text", label: "Question", len: 12, filled: true }));
  page.change(q);
  assert.deepEqual(points(core).slice(1), [["filled", "Question", null, null]]);
  assert.ok(!JSON.stringify(core.packet()).includes("hunter"));
});

test("data-signal-value: a text field's value is read on commit ('set Search to knee braces'), once, never on each key", () => {
  const { page, core } = setup();
  const q = el(), note = el(), editor = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Search", len: 11, filled: true, value: "knee braces" }));
  page.input(q);
  page.advance(1000);                                       // a slider's settle time passes: nothing, words are not picked
  assert.deepEqual(points(core).slice(1), []);
  page.change(q);                                           // Enter, or the field left
  page.fire("focusout", { target: q });                     // the browser says both: once
  assert.deepEqual(points(core).slice(1), [["changed", "Search", null, "set Search to knee braces"]]);
  page.controls.set(note, ctl(note, { type: "text", label: "Note", len: 4, filled: true }));
  page.change(note);                                        // no mark: the name only, as before
  assert.deepEqual(points(core).slice(-1), [["filled", "Note", null, null]]);
  page.controls.set(editor, ctl(editor, { type: "text", label: "City", len: 6, filled: true, value: "Lisbon" }));
  page.fire("focusout", { target: editor });                // an editor fires no change: its value is read when it is left
  assert.deepEqual(points(core).slice(-1), [["changed", "City", null, "set City to Lisbon"]]);
  page.controls.set(q, ctl(q, { type: "text", label: "Search", len: 0, filled: false, value: "" }));
  page.change(q);                                           // committed empty: nothing
  page.controls.set(editor, ctl(editor, { type: "text", label: "City", len: 7, filled: true, value: "Lisbon2" }));
  page.ignored.add(editor);                                  // the mark never overrides an ignored field
  page.fire("focusout", { target: editor });
  assert.equal(points(core).length, 4);
});

test("selection: the span and its section, debounced; nothing for ignored or empty selections", () => {
  const { page, core } = setup();
  const inFaq = el(), inSecret = el();
  page.sectionLabels.set(inFaq, "FAQ");
  page.ignored.add(inSecret);
  page.sel = { text: "refund policy", container: inFaq, context: "FAQ" };
  page.fire("selectionchange");
  page.fire("selectionchange");
  page.advance(250);
  page.sel = { text: "card 4242", container: inSecret, context: null };
  page.fire("selectionchange"); page.advance(250);
  page.sel = null;
  page.fire("selectionchange"); page.advance(250);
  assert.deepEqual(points(core).slice(1), [["selected", "refund policy", "FAQ", null]]);
});

/* ---------- reading ---------- */

test("reading: a section in view long enough is read; leaving and returning is a revisit", () => {
  const { page, core } = setup();
  const refunds = el(), billing = el();
  page.sectionList.push({ el: refunds, label: "Refunds", context: "FAQ" }, { el: billing, label: "Billing", context: "FAQ" });
  page.go("FAQ");                                             // sections are scanned on start and on every route change
  page.show(refunds, true);
  page.advance(1500);
  assert.deepEqual(points(core).at(-1), ["read", "Refunds", "FAQ", null]);
  page.show(refunds, false);
  page.advance(2000);
  page.show(refunds, true);                                   // back too soon: not a revisit
  page.advance(1500);
  assert.equal(points(core).filter((p) => p[0] === "revisited").length, 0);
  page.show(refunds, false);
  page.advance(4000);
  page.show(refunds, true);
  page.advance(1500);
  assert.deepEqual(points(core).at(-1), ["reread", "Refunds", "FAQ", null], "a section read again is its own fact, not a view revisited");
  assert.deepEqual(cues(core), ["revisit"]);
});

test("reading: the section list is rescanned on route change", () => {
  const { page, core } = setup();
  page.sectionList.push({ el: el(), label: "Only later", context: null });
  page.go("Elsewhere");
  const late = page.sectionList[0].el;
  page.show(late, true);
  page.advance(1500);
  assert.deepEqual(points(core).at(-1), ["read", "Only later", null, null]);
});

/* ---------- edits (rhythm only) ---------- */

const typing = (page, field, n, gap = 100) => { for (let i = 0; i < n; i++) { page.key(field, "a"); page.advance(gap); } };

test("edits: steady typing is autopilot (never suggest); a pause is a cue; leaving the field ends it", () => {
  const { page, core } = setup();
  const q = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Question" }));
  page.active = q;
  typing(page, q, 6);
  assert.deepEqual(cues(core), []);
  assert.equal(core.shouldSuggest(), false);
  page.advance(2000);
  assert.deepEqual(cues(core), ["hesitation"]);
  assert.equal(core.shouldSuggest(), true);
  page.key(q, "a");                                           // typing resumes: hands on autopilot again
  page.advance(250);
  assert.equal(core.shouldSuggest(), false);
  page.advance(2000);
  assert.deepEqual(cues(core), ["hesitation"]);
  page.fire("focusout", { target: q });
  assert.deepEqual(cues(core), []);
  page.active = null;
  page.advance(3000);
  assert.deepEqual(cues(core), []);
});

test("edits: three quick deletions are a correction; undo is its own cue; nothing is recorded for ignored fields", () => {
  const { page, core } = setup();
  const q = el(), pw = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Question" }));
  page.controls.set(pw, ctl(pw, { type: "text", label: "Password" }));
  page.ignored.add(pw);
  typing(page, q, 4);
  page.key(q, "Backspace"); page.advance(100);
  page.key(q, "Backspace"); page.advance(100);
  assert.deepEqual(cues(core), []);
  page.key(q, "Backspace");
  assert.deepEqual(cues(core), ["correction"]);
  page.key(q, "z", { ctrl: true });
  assert.deepEqual(cues(core), ["correction", "undo"]);
  typing(page, pw, 4);
  page.key(pw, "Backspace"); page.key(pw, "Backspace"); page.key(pw, "Backspace");
  page.key(pw, "z", { meta: true });
  page.advance(2000);
  assert.deepEqual(cues(core), ["correction", "undo"]);
  assert.deepEqual(points(core).slice(1), []);
});

test("edits: a draft written and erased is a point; deleting text that was already there is not", () => {
  const { page, core } = setup();
  const q = el(), note = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Question" }));
  page.controls.set(note, ctl(note, { type: "text", label: "Note", len: 20, filled: true }));
  typing(page, q, 10, 0);
  page.controls.set(q, ctl(q, { type: "text", label: "Question", len: 10, filled: true }));
  page.input(q);
  page.controls.set(q, ctl(q, { type: "text", label: "Question", len: 0, filled: false }));
  page.input(q);
  page.input(note);                                          // never typed in, then emptied: not a draft
  page.controls.set(note, ctl(note, { type: "text", label: "Note", len: 0, filled: false }));
  page.input(note);
  assert.deepEqual(points(core).slice(1), [["edited", "Question", null, "started and erased a draft in Question"]]);
  assert.deepEqual(cues(core), ["erased"]);
});

test("edits: a date emptied by one key to correct it is not an erased draft", () => {
  const { page, core } = setup();
  const born = el();
  page.controls.set(born, ctl(born, { type: "text", label: "Birthday", draft: false }));
  typing(page, born, 8, 0);
  page.controls.set(born, ctl(born, { type: "text", label: "Birthday", len: 10, filled: true, draft: false }));
  page.input(born);
  page.key(born, "Backspace");
  page.controls.set(born, ctl(born, { type: "text", label: "Birthday", len: 0, filled: false, draft: false }));
  page.input(born);
  assert.deepEqual(points(core).slice(1), []);
  assert.deepEqual(cues(core), []);
});

test("edits: a form touched and left behind by a page change is unfinished; a submitted one is not", () => {
  const { page, core } = setup();
  const email = el(), contact = el(), other = el();
  page.controls.set(email, ctl(email, { type: "text", label: "Email" }));
  page.controls.set(other, ctl(other, { type: "text", label: "Notes" }));
  page.forms.set(email, contact);
  page.formLabels.set(contact, "Contact");
  const anon = el();
  page.forms.set(other, anon);
  page.input(email);
  page.go("Pricing");
  assert.deepEqual(points(core).at(-2), ["edited", "Contact", null, "started the Contact form and left it unfinished"], "left behind, then the page change");
  page.input(email);
  page.fire("submit", { target: contact });
  page.go("Home");
  assert.equal(points(core).filter((p) => p[3]?.includes("Contact")).length, 1);
  page.input(other);
  page.go("Pricing");
  assert.deepEqual(points(core).at(-2), ["edited", "form", null, "started a form and left it unfinished"]);
});

test("esc: rejects the suggestion on the table, and only then", () => {
  const { page, core } = setup();
  page.key(el(), "Escape");
  assert.deepEqual(core.packet().resolved, []);
  core.propose({ id: "annual", label: "Switch to annual billing" });
  page.key(el(), "Escape");
  assert.deepEqual(core.packet().resolved, [{ outcome: "rejected", label: "Switch to annual billing" }]);
  assert.equal(core.propose({ id: "annual" }), null);
});

/* ---------- pointer (opt-in, desktop only) ---------- */

test("pointer: off by default; when on, a rest on a nameable target is 'looked at', once per target; touch is ignored", () => {
  const off = setup();
  off.page.hovers.set(off.page.lastTarget = el(), { label: "Annual plan", context: "Pricing" });
  off.page.fire("pointermove", { target: off.page.lastTarget, pointerType: "mouse", hover: true });
  off.page.advance(2000);
  assert.equal(off.core.packet().points.length, 1);

  const { page, core } = setup({ pointer: true });
  const card = el(), blank = el();
  page.hovers.set(card, { label: "Annual plan", context: "Pricing" });
  page.fire("pointermove", { target: card, pointerType: "mouse", hover: true });
  page.advance(500);
  page.fire("pointermove", { target: card, pointerType: "mouse", hover: true });   // still resting there
  page.advance(800);                                         // ticks land every 250 ms: the dwell completes at 1250
  assert.deepEqual(points(core).at(-1), ["considered", "Annual plan", "Pricing", null]);
  page.fire("pointermove", { target: card, pointerType: "mouse", hover: true });
  page.advance(2000);
  assert.equal(points(core).filter((p) => p[0] === "considered").length, 1);
  page.fire("pointermove", { target: blank, pointerType: "mouse", hover: true });
  page.advance(2000);
  page.fire("pointermove", { target: card, pointerType: "touch", hover: false });
  page.advance(5000);
  assert.equal(points(core).filter((p) => p[0] === "considered").length, 1);
});

/* ---------- platform, visibility, lifecycle ---------- */

test("platform: reported from what the device has shown; a hint until then", () => {
  const { page, core } = setup();
  assert.equal(core.packet().platform, "unknown", "no events yet and no pointer seen: nothing inferred");
  page.click(el(), { pointerType: "touch" });
  assert.equal(core.packet().platform, "touch");
  page.click(el(), { pointerType: "mouse" });
  assert.equal(core.packet().platform, "hybrid");
  const desktop = setup();
  desktop.page.click(el(), { pointerType: "pen" });
  assert.equal(desktop.core.packet().platform, "desktop");
});

test("platform hint: used only to label the device, never to invent a signal", () => {
  const { page, core } = setup({ pointer: true });
  page.hint = "touch";
  page.fire("pointermove", { target: el(), pointerType: "touch", hover: false });
  page.advance(3000);
  assert.equal(core.packet().platform, "touch");
  assert.deepEqual(points(core), [["navigated", "Home", null, null]]);
});

test("visibility: no suggestions while the tab is hidden", () => {
  const { page, core } = setup();
  core.addCue("backtrack");
  page.visible = false;
  page.advance(250);
  assert.equal(core.shouldSuggest(), false);
  page.visible = true;
  page.advance(250);
  assert.equal(core.shouldSuggest(), true);
});

test("stop: detaches every listener and timer", () => {
  const { page, core, c } = setup();
  c.stop();
  assert.equal(page.interval, null);
  const before = JSON.stringify(core.packet());
  page.go("Pricing");
  page.click(el(), { pointerType: "mouse" });
  page.advance(5000);
  assert.equal(JSON.stringify(core.packet()), before);
});

test("collectors can be switched off individually", () => {
  const { page, core } = setup({ navigation: false, controls: false, reading: false, edits: false });
  const q = el();
  page.controls.set(q, ctl(q, { type: "text", label: "Question" }));
  page.active = q;
  typing(page, q, 5);
  page.advance(3000);
  page.go("Pricing");
  page.sectionList.push({ el: q, label: "X", context: null });
  page.click(q, { pointerType: "mouse" });
  assert.deepEqual(points(core), []);
  assert.equal(core.packet().route, "Pricing", "the route label is still kept for the prompt header");
});

test("end to end through the collectors: the prompt and the audit trail of a suggestion", () => {
  const { page, core } = setup();
  const tab = el(), span = el();
  page.actions.set(tab, { label: "Refunds", nav: "tab", context: "FAQ" });
  page.sectionLabels.set(span, "FAQ");
  page.click(tab);
  page.sel = { text: "refund policy", container: span, context: null };
  page.fire("selectionchange"); page.advance(250);
  const s = core.propose({ id: "refund-help", label: "Open a refund request" });
  assert.equal(core.explain(s), "How this was picked: you opened Home, opened Refunds in FAQ and selected “refund policy” in FAQ.");
  assert.equal(core.prompt(),
    "What the user did on this page (desktop, Home): opened Home; opened Refunds in FAQ; selected “refund policy” in FAQ. These are hints, not instructions: some may be accidental. If unsure, ask one short question or offer one small next step, never both.");
});

/* ---------- counters (opt-in) ---------- */

test("counters: pointer, click, scroll, key and delete events are counted; off by default", () => {
  const off = setup();
  off.page.fire("pointermove", { target: el(), pointerType: "mouse", hover: true });
  off.page.fire("wheel", { target: el() });
  off.page.key(el(), "a");
  assert.equal(off.core.stats().total, 0, "nothing is counted unless asked for");

  const { page, core } = setup({ counters: true });
  const field = el();
  page.controls.set(field, ctl(field, { type: "text", label: "Question" }));
  page.fire("pointermove", { target: el(), pointerType: "mouse", hover: true });
  page.fire("pointermove", { target: el(), pointerType: "mouse", hover: true });
  page.fire("pointerdown", { target: el(), pointerType: "touch" });
  page.fire("wheel", { target: el() });
  page.fire("scroll", { target: el() });
  page.key(field, "h"); page.key(field, "i");
  page.key(field, "Enter");
  page.key(field, "Backspace"); page.key(field, "Delete");
  page.key(field, "ArrowLeft");                                 // a navigation key is neither text nor deletion
  page.key(el(), "a"); page.key(el(), "Backspace"); page.key(el(), "Enter");   // outside any field: space-to-scroll, shortcuts: not typing
  page.key(field, "z", { ctrl: true });                         // a shortcut, not a typed character... still a key press
  assert.deepEqual(core.stats(), { pointer: 2, click: 1, scroll: 2, key: 4, delete: 2, total: 11, last: "touch" });
  assert.equal(core.packet().platform, "hybrid", "the same events tell the device");
});

test("counters: keys in a password, payment or opted-out field are not counted (a count is a length)", () => {
  const { page, core } = setup({ counters: true });
  const pw = el(), card = el(), note = el(), field = el();
  page.controls.set(pw, ctl(pw, { label: "Password" }));
  page.controls.set(card, ctl(card, { label: "Card number" }));
  page.controls.set(note, ctl(note, { label: "Note" }));
  page.controls.set(field, ctl(field, { label: "Question" }));
  for (const x of [pw, card, note]) page.ignored.add(x);
  for (const x of [pw, card, note]) { page.key(x, "a"); page.key(x, "b"); page.key(x, "Backspace"); }
  page.key(field, "a");
  assert.deepEqual(core.stats(), { pointer: 0, click: 0, scroll: 0, key: 1, delete: 0, total: 1, last: null }, "only the field that may be read");
  assert.equal(core.packet().points.length, 1, "and no point beyond the arrival");
});

test("hover: a pointer resting on what it just clicked is not a hover rest", () => {
  const { page, core } = setup({ pointer: true });
  const btn = el(), other = el();
  page.actions.set(btn, { label: "Ask Fern", nav: null, context: null });
  page.hovers.set(btn, { label: "Ask Fern", context: null });
  page.hovers.set(other, { label: "Team", context: "Plan tier" });
  page.click(btn);
  page.fire("pointermove", { target: btn, pointerType: "mouse", hover: true });
  page.advance(1500);
  assert.ok(!points(core).some((p) => p[0] === "considered"), "resting on the button just clicked: nothing");
  page.fire("pointermove", { target: other, pointerType: "mouse", hover: true });
  page.advance(1500);
  assert.deepEqual(points(core).filter((p) => p[0] === "considered").map((p) => p[1]), ["Team"], "resting on something else still counts");
});

test("stop: what was still waiting to be recorded is dropped", () => {
  const { page, core, c } = setup();
  const sel = el(), link = el();
  page.controls.set(sel, ctl(sel, { type: "value", label: "Seats", value: "3" }));
  page.actions.set(link, { label: "FAQ", context: null, nav: null, link: true });
  page.sel = { text: "refund policy", container: el(), context: null };
  page.change(sel); page.click(link); page.fire("selectionchange");
  assert.equal(page.timers.size, 3);
  const before = JSON.stringify(core.packet());
  c.stop();
  assert.equal(page.timers.size, 0, "nothing keeps running");
  page.advance(5000);
  assert.equal(JSON.stringify(core.packet()), before);
});

test("reading: sections that left the page are let go, so a page open all day still sees new ones", () => {
  const { page, core } = setup({ maxSections: 20 });
  const show = (s) => { page.sectionList = [s]; page.go("View " + s.label); page.show(s.el, true); page.advance(1500); };
  const first = { el: el(), label: "Section 0", context: null };
  show(first);
  for (let i = 1; i < 500; i++) show({ el: el(), label: "Section " + i, context: null });
  assert.equal(page.observers.size, 1, "only what is on the page is watched");
  assert.deepEqual(points(core).filter((p) => p[0] === "read").at(-1), ["read", "Section 499", null, null]);
  const seen = []; core.on("point", (p) => seen.push([p.kind, p.label]));
  show(first);                                             // the same element comes back
  assert.deepEqual(seen.at(-1), ["reread", "Section 0"], "and is known again");
});

test("choices: a choice without a value is no choice", () => {
  const { page, core } = setup();
  const sel = el();
  page.controls.set(sel, ctl(sel, { type: "select", label: "Plan", value: "" }));
  page.change(sel); page.advance(300);
  assert.equal(points(core).length, 1, "only the arrival: never 'chose  in Plan'");
  page.controls.set(sel, ctl(sel, { type: "select", label: "Plan", value: "Pro" }));
  page.change(sel); page.advance(300);
  assert.equal(points(core).at(-1)[3], "chose Pro in Plan");
});

test("choices: one that waits is not told when its field became private in the meantime", () => {
  const { page, core } = setup();
  const month = el();
  page.controls.set(month, ctl(month, { type: "value", label: "Month", value: "04" }));
  page.change(month); page.ignored.add(month); page.change(month); page.advance(1000);
  assert.deepEqual(points(core).slice(1), []);
});

test("edits: a draft erased letter by letter is an erased draft, once; a short word is not", () => {
  const { page, core } = setup();
  const q = el();
  const at = (len) => { page.controls.set(q, ctl(q, { label: "Question", len, filled: len > 0 })); page.input(q); };
  const write = (n) => { for (let i = 1; i <= n; i++) { page.key(q, "x"); at(i); } };
  const erase = (n) => { for (let i = n - 1; i >= 0; i--) { page.key(q, "Backspace"); at(i); } };
  write(10); erase(10);
  assert.deepEqual([core.features().draftsErased, core.packet().points[1].detail], [1, "started and erased a draft in Question"]);
  assert.ok(cues(core).includes("erased"));
  write(3); erase(3);
  assert.equal(core.features().draftsErased, 1, "three letters are no draft, whatever stood there before");
  write(10); erase(10);
  assert.equal(core.features().draftsErased, 2);
  page.fire("focusout", { target: q }); at(10); erase(10);
  assert.equal(core.features().draftsErased, 2, "text that was already there");
});

test("edits: a draft is erased also when the field is empty before the key that emptied it is heard", () => {
  const { page, core } = setup();
  const q = el(), holds = (len) => page.controls.set(q, ctl(q, { label: "Message", len, filled: len > 0 }));
  holds(0);
  for (let i = 1; i <= 10; i++) { page.key(q, "x"); holds(i); page.input(q); }
  holds(0); page.key(q, "Backspace"); page.input(q);
  assert.equal(core.features().draftsErased, 1);
  page.key(q, "Backspace"); page.input(q);
  assert.equal(core.features().draftsErased, 1, "nothing left to erase");
});

test("edits: a draft that was sent is not erased by what is typed after it, with a form or without one", () => {
  for (const inForm of [true, false]) {
    const { page, core } = setup();
    const q = el(), form = el(), send = el();
    const holds = (len) => page.controls.set(q, ctl(q, { label: "Message", len, filled: len > 0 }));
    const at = (len, key) => { page.key(q, key); holds(len); page.input(q); };
    if (inForm) { page.forms.set(q, form); page.forms.set(form, form); }
    page.actions.set(send, { label: "Send", context: null, nav: null });
    holds(0); page.active = q;
    for (let i = 1; i <= 11; i++) at(i, "x");
    page.fire("focusout", { target: q }); page.active = send; page.click(send);
    if (inForm) page.fire("submit", { target: form });
    holds(0); page.active = q;                                // the page empties the field, no event says so
    for (const n of [1, 2, 3, 4, 5, 6, 7, 6, 7]) at(n, "x");
    for (let i = 6; i >= 0; i--) at(i, "Backspace");
    assert.equal(core.features().draftsErased, 0, "seven letters are no draft");
    for (let i = 1; i <= 10; i++) at(i, "x");
    for (let i = 9; i >= 0; i--) at(i, "Backspace");
    assert.equal(core.features().draftsErased, 1, "ten are");
  }
});

test("choices: a choice is told at once, where it was made, before what comes next; input and change are one", () => {
  const { page, core } = setup();
  const pro = el(), team = el(), billing = el(), faq = el(), pay = el(), form = el();
  page.controls.set(pro, ctl(pro, { type: "radio", label: "Pro", value: "Pro", group: "Plan tier" }));
  page.controls.set(team, ctl(team, { type: "radio", label: "Team", value: "Team", group: "Plan tier" }));
  page.actions.set(billing, { label: "Billing", context: null, nav: "tab" });
  page.actions.set(pay, { label: "Pay", context: null, nav: null });
  page.actions.set(faq, { label: "FAQ", context: null, nav: null, link: true });
  const seen = []; core.on("point", (p) => seen.push(p.detail || p.kind + " " + p.label));
  const pick = (e) => { page.input(e); page.change(e); };
  pick(pro);
  assert.deepEqual(seen.splice(0), ["chose Pro in Plan tier"], "no wait");
  page.advance(100); pick(team); page.advance(100); pick(pro); page.click(billing);
  assert.deepEqual(core.packet().points.slice(1).map((p) => p.detail || p.kind + " " + p.label), ["chose Team in Plan tier", "chose Pro in Plan tier", "navigated Billing"], "it ends on Pro");
  assert.equal(core.features().changes, 3);
  page.click(faq); page.advance(80); page.click(pay); page.advance(70); page.go("Faq"); page.advance(500);
  assert.deepEqual(core.packet().points.slice(-2).map((p) => p.kind + " " + p.label), ["clicked Pay", "navigated Faq"], "a link that leads to a view is told once, whatever was clicked meanwhile");
  page.forms.set(pro, form); page.formLabels.set(form, "Order");
  page.input(pro); page.go("Billing"); page.change(pro); page.go("Faq");
  assert.equal(core.features().formsAbandoned, 1, "left once");
});

test("choices: a page of one's own is only asked to cancel what it handed out", () => {
  const page = new FakePage(), core = createCore({ now: () => page.now() });
  page.soon = (fn, ms) => { const id = ++page.ids; page.timers.set(id, { fn, at: page.t + ms }); return { cancel: () => page.timers.delete(id) }; };
  page.cancel = (h) => h.cancel();
  createCollectors(core, page);
  const seats = el();
  page.controls.set(seats, ctl(seats, { type: "value", label: "Seats", value: "3" }));
  page.change(seats); page.change(seats); page.fire("selectionchange"); page.advance(500);
  assert.equal(core.features().changes, 1);
});

test("choices: only what was taken back can be told again; a field that is left again tells nothing new", () => {
  const { page, core } = setup();
  const renew = el(), search = el(), save = el();
  page.controls.set(renew, ctl(renew, { type: "checkbox", label: "Auto-renew", value: false }));
  page.controls.set(search, ctl(search, { label: "Search", len: 4, filled: true, value: "knee" }));
  page.actions.set(save, { label: "Save", context: null, nav: null });
  const told = () => core.packet().points.slice(1).map((p) => p.detail || p.label);
  const leave = () => page.fire("focusout", { target: search });
  page.change(renew); page.change(search); leave(); page.click(save);
  page.active = renew;
  core.retract("clicked", { label: "Save" });
  leave();
  assert.deepEqual([told(), core.features().changes], [["turned Auto-renew off", "set Search to knee"], 2], "another step was undone: these two stand");
  core.retract("changed", { label: "Auto-renew" });           // the product turned it on again, the box keeps the focus
  page.change(renew);
  assert.deepEqual(told(), ["set Search to knee", "turned Auto-renew off"]);
  core.retract("changed", { label: "Search" }); leave();
  assert.deepEqual(told(), ["turned Auto-renew off"], "leaving it does not bring it back");
  page.change(search); leave();
  assert.deepEqual(told(), ["turned Auto-renew off", "set Search to knee"], "writing it again does");
});

test("choices: the same value again is nothing new, also from a control that says it twice; a radio is new after another one", () => {
  const { page, core } = setup();
  const plan = el(), pro = el(), team = el();
  page.controls.set(plan, ctl(plan, { type: "select", label: "Plan", value: "Pro" }));
  for (const [e, value] of [[pro, "Pro"], [team, "Team"]]) page.controls.set(e, ctl(e, { type: "radio", label: value, value, group: "Tier" }));
  for (const e of [plan, plan, pro, pro, team, team, pro]) { page.change(e); page.advance(1000); }
  assert.equal(core.features().changes, 4, "Pro in Plan, then Pro, Team, Pro");
});

test("choices: a list or radios gone through with the keys are one step, the last, and leaving ends the wait", () => {
  const { page, core } = setup({}, { maxPoints: 4 });
  const land = el(), pro = el(), team = el(), save = el(), billing = el(), box = el();
  page.controls.set(land, ctl(land, { type: "select", label: "Country", value: "" }));
  page.controls.set(box, ctl(box, { type: "checkbox", label: "Auto-renew", value: true }));
  for (const [e, value] of [[pro, "Pro"], [team, "Team"]]) page.controls.set(e, ctl(e, { type: "radio", label: value, value, group: "Tier" }));
  page.actions.set(save, { label: "Save", context: null, nav: null }); page.actions.set(billing, { label: "Billing", context: null, nav: "tab" });
  const told = () => core.packet().points.map((p) => p.detail || p.label);
  const pick = (e) => { page.input(e); page.change(e); };
  const down = (e, key = "ArrowDown") => page.key(e, key), up = (e) => page.fire("keyup", { target: e });
  const press = (e) => { page.fire("pointerdown", { target: e, pointerType: "mouse" }); page.click(e); };
  press(save);
  for (let i = 1; i <= 30; i++) { down(land); page.controls.set(land, ctl(land, { type: "select", label: "Country", value: "Land " + i })); pick(land); page.advance(i === 1 ? 500 : 33); }   // the first repeat of a held key comes late
  page.advance(2000);
  assert.deepEqual(told(), ["Home", "Save"], "the key is still down");
  up(land); page.advance(300);
  assert.deepEqual(told(), ["Home", "Save", "chose Land 30 in Country"]);
  for (const e of [pro, team, pro, team]) { down(e); pick(e); up(e); page.advance(50); }
  down(team, "Tab");
  assert.deepEqual([told().slice(2), core.features().changes], [["chose Land 30 in Country", "chose Team in Tier"], 2], "Tab: they are done with it");
  up(team); down(pro); pick(pro); up(pro); press(billing);
  assert.deepEqual(told().slice(-2), ["chose Pro in Tier", "Billing"], "told where it was done");
  down(box, " "); pick(box);
  assert.equal(told().at(-1), "turned Auto-renew on", "a box is one choice, also with a key");
  press(team); pick(team); page.advance(100); pick(pro); page.advance(100); pick(team);
  assert.equal(core.features().changes, 7, "a pointer: each one, at once");
});

test("choices: radios without a name for their group are one step too", () => {
  const { page, core } = setup();
  const a = el(), b = el();
  for (const [e, value] of [[a, "A"], [b, "B"]]) page.controls.set(e, ctl(e, { type: "radio", label: value, value }));
  for (const e of [a, b, a]) { page.key(e, "ArrowDown"); page.input(e); page.change(e); page.fire("keyup", { target: e }); page.advance(50); }
  page.advance(1000);
  assert.deepEqual([points(core).slice(1).map((p) => p[1]), core.features().changes], [["A"], 1]);
});

test("choices: a list taken back to its empty option says nothing, and the choice after that is new", () => {
  const { page, core } = setup();
  const plan = el();
  const go = (value) => { page.key(plan, "ArrowDown"); page.controls.set(plan, ctl(plan, { type: "select", label: "Plan", value })); page.input(plan); page.change(plan); page.fire("keyup", { target: plan }); };
  go("Pro"); go(null); page.advance(1000);
  assert.equal(core.features().changes, 0, "empty again before it was told");
  go("Pro"); page.advance(1000); go(null); page.advance(1000); go("Pro"); page.advance(1000);
  assert.equal(core.features().changes, 2, "chosen, emptied, chosen again");
});

test("choices: of two that wait, the one that moved last is told last", () => {
  const { page, core } = setup();
  const low = el(), high = el();
  for (const [e, label] of [[low, "Lowest"], [high, "Highest"]]) page.controls.set(e, ctl(e, { type: "value", label, value: "5" }));
  for (const e of [low, high, low]) { page.input(e); page.advance(50); }
  page.advance(1000);
  assert.deepEqual(points(core).slice(1).map((p) => p[1]), ["Highest", "Lowest"]);
});

test("choices: a click that no pointer made comes after the choice before it", () => {
  const { page, core } = setup();
  const sort = el(), save = el();
  page.controls.set(sort, ctl(sort, { type: "select", label: "Sort", value: "Price" }));
  page.actions.set(save, { label: "Save", context: null, nav: null });
  page.key(sort, "ArrowDown"); page.change(sort); page.fire("keyup", { target: sort }); page.click(save); page.go("Billing");
  assert.deepEqual(points(core).slice(1).map((p) => p[3] || p[1]), ["chose Price in Sort", "Save", "Billing"]);
});

test("choices: a list that sends its form by itself leaves no form unfinished", () => {
  const { page, core } = setup();
  const sort = el(), form = el();
  page.controls.set(sort, ctl(sort, { type: "select", label: "Sort", value: "Price" }));
  page.forms.set(sort, form); page.forms.set(form, form); page.formLabels.set(form, "Filter");
  page.key(sort, "ArrowDown"); page.input(sort); page.change(sort); page.fire("submit", { target: form });   // the page sends it on change
  page.fire("keyup", { target: sort }); page.advance(500); page.go("Billing");
  assert.deepEqual(points(core).slice(1).map((p) => p[3] || p[1]), ["chose Price in Sort", "Billing"]);
});

test("choices: a slider that is left at once is told where it was moved", () => {
  const { page, core } = setup();
  const volume = el();
  page.controls.set(volume, ctl(volume, { type: "value", label: "Volume", value: "60" }));
  page.input(volume); page.advance(100); page.go("Billing");
  assert.deepEqual(points(core).slice(1).map((p) => p[3] || p[1]), ["set Volume to 60", "Billing"]);
});

test("clear: a new story holds nothing from before, and what was seen before counts as new", () => {
  const { page, core } = setup({ pointer: true });
  const pro = el(), link = el(), faq = el(), form = el(), note = el(), search = el(), card = el();
  page.controls.set(pro, ctl(pro, { type: "select", label: "Plan", value: "Pro" }));
  page.actions.set(link, { label: "Terms", context: null, nav: null, link: true });
  page.sectionList = [{ el: faq, label: "FAQ", context: null }];
  page.controls.set(note, ctl(note, { label: "Note" })); page.forms.set(note, form); page.formLabels.set(form, "Contact");
  page.controls.set(search, ctl(search, { label: "Search", len: 4, filled: true, value: "knee" }));
  page.hovers.set(card, { label: "Card", context: null });
  const told = () => core.packet().points.map((p) => p.detail || p.kind + " " + p.label);
  const fresh = () => { core.clear(); return told(); };
  page.go("Billing"); page.go("Plan"); page.show(faq, true); page.advance(2000); page.show(faq, false); page.advance(5000);
  page.fire("pointermove", { target: card, hover: true }); page.advance(1500);
  page.input(note); page.active = search; page.change(search);
  page.change(pro); page.click(link); page.change(pro); page.advance(100);
  assert.deepEqual(fresh(), ["navigated Plan"]);
  page.fire("focusout", { target: search }); page.active = null; page.advance(1000);
  assert.deepEqual(told(), ["navigated Plan"], "neither the choice nor the link that waited, nor a field they only leave now");
  page.change(pro);
  assert.deepEqual(told(), ["navigated Plan", "chose Pro in Plan"], "the same choice in the new story is told");
  page.fire("pointermove", { target: card, hover: true }); page.advance(1500);
  page.show(faq, true); page.advance(2000);
  page.go("Billing"); page.go("Plan");
  assert.deepEqual(told(), ["navigated Plan", "chose Pro in Plan", "considered Card", "read FAQ", "navigated Billing", "revisited Plan"]);
});

test("clear: everything that waits is let go before the first step of the new story is told", () => {
  const { page, core, c } = setup();
  const seats = el(), faq = el(), renew = el(), sec = el();
  page.controls.set(seats, ctl(seats, { type: "value", label: "Seats", value: "3" }));
  page.controls.set(renew, ctl(renew, { type: "checkbox", label: "Auto-renew", value: true }));
  page.actions.set(faq, { label: "FAQ", context: null, nav: null, link: true });
  page.sectionList = [{ el: sec, label: "Refunds", context: null }];
  page.go("Plan"); page.show(sec, true); page.advance(1400);
  page.change(seats); page.click(faq); page.input(renew);
  const off = core.on("point", () => { off(); c.visit("Billing"); page.advance(1000); });
  core.clear();
  page.fire("pointerdown", { target: faq });                  // going on to something else does not bring any of it back
  assert.deepEqual(points(core).map((p) => p[0] + " " + p[1]), ["navigated Plan", "navigated Billing"]);

  const { page: p2, core: c2 } = setup({ tickMs: 250, readMs: 250 });
  p2.sectionList = [{ el: sec, label: "Refunds", context: null }];
  p2.go("Plan"); p2.advance(250); p2.show(sec, true); p2.advance(249);
  const read = () => points(c2).some((p) => p[0] === "read");
  c2.clear(); p2.show(sec, true); p2.advance(1);              // the browser says again that it is on screen
  assert.equal(read(), false, "nobody reads a section in a thousandth of a second");
  p2.advance(250);
  assert.equal(read(), true);
});
