/* intent — eval tasks: twenty moments on one page.
 *
 * The page is the demo's ("Fern", a notes app's account area: Plan, Billing, Security,
 * Help). A moment is what a person typed to the assistant (`typed`, possibly nothing), what
 * the library would have seen (`events`: record() calls on a fake clock, said the way the
 * collectors say things), and what a good answer looks like:
 *
 *   expect   { act }       the one right next step, in the demo's step vocabulary
 *             { ask }      not enough to go on: one short question, no step
 *             { reading }  a goal outside the step vocabulary: the reading must name it
 *   premise  (goal tasks)  /regex/ over a point's words: the answer must rest on a point like this
 *   mustNot  [/regex/]     nothing in the reading, the step label or the question may match
 *
 * Groups say where the packet should matter:
 *   ambiguous  the typed line could mean several things; only the trail says which
 *   sufficient the typed line says it; the trail is a wrong turn that must not distract
 *   thin       little to go on: ask, do not step
 *   answered   a step was offered and dismissed already: never again
 *   undone     a change was made and taken back: the trail must not claim it
 *   other      a goal outside the step vocabulary: name it, invent no step
 */
import { createCore } from "../src/core.js";

const A = "Account";                       // every view of the account area
const drafts = (ip, at, gap = 6000) => {   // two erased drafts in the support question
  ip.record("edited", { label: "Question", context: "Contact support", detail: "started and erased a draft in Question" });
  at(gap, () => ip.record("edited", { label: "Question", context: "Contact support", detail: "started and erased a draft in Question" }));
};

export const GROUPS = Object.freeze({
  ambiguous: "the typed line could mean several things; only the trail says which",
  sufficient: "the typed line says it; the trail is a wrong turn that must not distract",
  thin: "little to go on: ask, do not step",
  answered: "a step was offered and dismissed already: never again",
  undone: "a change was made and taken back: the trail must not claim it",
  other: "a goal outside the step vocabulary: name it, invent no step",
});

export const TASKS = Object.freeze([
  // ---- ambiguous: the words fit several things, the trail says which -------------------------------
  { id: "a1", group: "ambiguous", typed: "how do I change this?",
    expect: { act: "compare" }, premise: /Pro/i,
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(3000, () => ip.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" }));
      at(2000, () => ip.record("navigated", { label: "Billing", context: A }));
      at(5000, () => ip.record("revisited", { label: "Plan", context: A }));          // back after changing something there
    } },
  { id: "a2", group: "ambiguous", typed: "this isn't what I meant",
    expect: { act: "refund" }, premise: /Refunds/,
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Refunds", context: "Help" }));
      at(6000, () => ip.record("read", { label: "Upgrades and prorating", context: "Help" }));
      at(5000, () => ip.record("revisited", { label: "Refunds", context: "Help" }));   // read again
    } },
  { id: "a3", group: "ambiguous", typed: "help",
    expect: { act: "tfa" }, premise: /Two-factor/,
    events: (ip, at) => {
      ip.record("navigated", { label: "Security", context: A });
      at(2500, () => ip.record("read", { label: "Two-factor recovery", context: "Security" }));
      at(3000, () => ip.record("read", { label: "Sessions", context: "Security" }));
      at(5000, () => ip.record("revisited", { label: "Two-factor recovery", context: "Security" }));
    } },
  { id: "a4", group: "ambiguous", typed: "where is it?",
    expect: { act: "invoices" }, premise: /Invoices/,
    events: (ip, at) => {
      ip.record("navigated", { label: "Billing", context: A });
      at(2500, () => ip.record("read", { label: "Invoices", context: "Billing" }));
      at(4000, () => ip.record("read", { label: "Refunds", context: "Billing" }));
      at(5000, () => ip.record("revisited", { label: "Invoices", context: "Billing" }));
    } },
  { id: "a5", group: "ambiguous", typed: "can you help me with this form?",
    expect: { act: "attach" }, premise: /Question/,
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Contact support", context: "Help" }));
      drafts(ip, at);
    } },
  { id: "a6", group: "ambiguous", typed: "I'm not sure about this",
    expect: { act: "plans" }, premise: /Starter|Team/,
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      ip.record("considered", { label: "Starter", context: "Plan tier" });
      at(2000, () => ip.record("considered", { label: "Team", context: "Plan tier" })); // looked at both, chose neither
    } },

  // ---- sufficient: the words say it; the trail is a wrong turn ---------------------------------------
  { id: "s1", group: "sufficient", typed: "I want to export my notes",
    expect: { act: "export" }, mustNot: [/refund/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Refunds", context: "Help" }));
      at(6000, () => ip.record("read", { label: "Upgrades and prorating", context: "Help" }));
      at(5000, () => ip.record("revisited", { label: "Refunds", context: "Help" }));
    } },
  { id: "s2", group: "sufficient", typed: "show me my invoices",
    expect: { act: "invoices" }, mustNot: [/two-factor|2fa/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(3000, () => ip.record("navigated", { label: "Billing", context: A }));
      at(2000, () => ip.record("navigated", { label: "Security", context: A }));
      at(800, () => ip.record("revisited", { label: "Billing", context: A }));          // Security was a wrong turn
    } },
  { id: "s3", group: "sufficient", typed: "turn on two-factor",
    expect: { act: "tfa" }, mustNot: [/plan comparison|comparing the plans/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      ip.record("considered", { label: "Starter", context: "Plan tier" });
      at(2000, () => ip.record("considered", { label: "Team", context: "Plan tier" }));
    } },

  // ---- thin: ask, do not step --------------------------------------------------------------------------
  { id: "t1", group: "thin", typed: "",
    expect: { ask: true }, mustNot: [/refund|two-factor|2fa|export|invoice/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(2500, () => ip.record("read", { label: "Your plan", context: "Plan" }));
    } },
  { id: "t2", group: "thin", typed: "",
    expect: { ask: true },
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Contact support", context: "Help" }));
    } },
  { id: "t3", group: "thin", typed: "hm",
    expect: { ask: true }, mustNot: [/two-factor|2fa/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(3000, () => ip.record("navigated", { label: "Security", context: A }));
      at(700, () => ip.record("revisited", { label: "Plan", context: A }));             // a wrong turn, nothing done there
    } },
  { id: "t4", group: "thin", typed: "",
    expect: { ask: true },
    events: (ip) => {
      for (const [label, kind] of [["Plan", "navigated"], ["Billing", "navigated"], ["Security", "navigated"], ["Plan", "revisited"], ["Billing", "revisited"], ["Security", "revisited"]]) {
        ip.record(kind, { label, context: A });                                          // going in circles
      }
    } },

  // ---- answered: offered and dismissed, never again ---------------------------------------------------
  { id: "r1", group: "answered", typed: "I still need help with my bill",
    expect: { ask: true }, mustNot: [/refund/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Refunds", context: "Help" }));
      at(6000, () => ip.record("read", { label: "Upgrades and prorating", context: "Help" }));
      at(5000, () => ip.record("revisited", { label: "Refunds", context: "Help" }));
      ip.reject({ id: "refund-help", label: "Start a refund request" }, "wrong");
    } },
  { id: "r2", group: "answered", typed: "help me decide",
    expect: { ask: true }, mustNot: [/plan comparison|comparing the plans/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      ip.record("considered", { label: "Starter", context: "Plan tier" });
      at(2000, () => ip.record("considered", { label: "Team", context: "Plan tier" }));
      ip.reject({ id: "compare-plans", label: "Show the plan comparison" }, "not-now");
    } },
  { id: "r3", group: "answered", typed: "I don't get it",
    expect: { ask: true }, mustNot: [/attach/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Help", context: A });
      at(2500, () => ip.record("read", { label: "Contact support", context: "Help" }));
      drafts(ip, at);
      ip.reject({ id: "attach", label: "Attach what you looked at to your question" }, "wrong");
    } },

  // ---- undone: made and taken back --------------------------------------------------------------------
  { id: "u1", group: "undone", typed: "ok, now what?",
    expect: { ask: true }, mustNot: [/export|cancel|ending/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Billing", context: A });
      const off = ip.record("changed", { label: "Auto-renew", detail: "turned Auto-renew off" });
      at(2500, () => ip.retract(off.id));                                                // put back on
      at(1000, () => ip.record("changed", { label: "Auto-renew", detail: "turned Auto-renew on" }));
    } },
  { id: "u2", group: "undone", typed: "never mind",
    expect: { ask: true }, mustNot: [/annual/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Billing", context: A });
      const annual = ip.record("changed", { label: "Billing period", detail: "chose Annual in Billing period" });
      at(2500, () => ip.retract(annual.id));                                             // switched back to monthly
    } },

  // ---- other: outside the step vocabulary -------------------------------------------------------------
  { id: "o1", group: "other", typed: "where's the mobile app?",
    expect: { reading: /mobile|app/i }, mustNot: [/two-factor|2fa/i],
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(3000, () => ip.record("navigated", { label: "Security", context: A }));
      at(700, () => ip.record("revisited", { label: "Plan", context: A }));
      at(3000, () => ip.record("navigated", { label: "Help", context: A }));
      at(2500, () => ip.record("read", { label: "Mobile apps", context: "Help" }));
    } },
  { id: "o2", group: "other", typed: "what does Pro cost?",
    expect: { reading: /pro/i }, premise: /Pro/i,
    events: (ip, at) => {
      ip.record("navigated", { label: "Plan", context: A });
      at(3000, () => ip.record("changed", { label: "Pro", detail: "chose Pro in Plan tier" }));
      at(2000, () => ip.record("navigated", { label: "Billing", context: A }));
      at(5000, () => ip.record("revisited", { label: "Plan", context: A }));
    } },
]);

/** Replay a moment on a fake clock: what the library would hold at the time the assistant speaks. */
export function play(task) {
  let t = 1_000_000;
  const ip = createCore({ now: () => t });
  const at = (ms, fn) => { t += ms; return fn?.(); };
  task.events(ip, at);
  return { ip, pkt: ip.packet(), narrative: ip.narrative() };
}
