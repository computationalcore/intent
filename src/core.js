/* intent — core.
 *
 * Turns what a user already did on a page into three things:
 *   packet()   a compact structured context packet for a model or rule engine: the points,
 *              and the shapes they make (patterns: went back to, going in circles, ...)
 *   narrative() / prompt()   the same story as words, for a model: what happened, framed
 *              as hints about what the person may be trying to do, never as instructions
 *   explain()  the on-demand audit trail behind one suggestion: "you opened Y,
 *              read Z, selected X" — actionable points, nothing else
 *
 * No DOM here. Collectors (collectors.js) feed it plain records, or the product
 * calls record() itself. Timing is used internally to decide *when* a suggestion
 * is welcome (readiness()) and never appears in any user-facing output: the
 * public point objects carry no timestamps, durations, counts or sequence info.
 */

import { createPatterns, PATTERN_KINDS } from "./patterns.js";

export const VERSION = 1;

/** Built-in point kinds. Each one is something a person did, in plain words.
 *  weight: worth when the packet is full or over budget. context: whether "… in FAQ"
 *  reads naturally after it. group: how a run of the same kind is listed in explain(). */
export const KIND_DEFS = Object.freeze({
  navigated: { weight: 3, context: true, group: "opened {list}" },
  revisited: { weight: 3, context: true, group: "went back to {list}" },
  read: { weight: 3, context: true, group: "read {list}" },
  reread: { weight: 1, context: true, group: "read {list} again" },      // a section read again: weak by nature, told by its shape
  clicked: { weight: 2, context: true, group: "clicked {list}" },
  changed: { weight: 4, context: false },
  filled: { weight: 2, context: true, group: "filled in {list}" },
  selected: { weight: 5, context: true },
  considered: { weight: 1, context: true, group: "looked at {list}" },
  edited: { weight: 4, context: false },
  stated: { weight: 6, context: false, group: null },      // the person said what they want: outranks everything observed
});
export const KINDS = Object.freeze(Object.keys(KIND_DEFS));

/** Canonical reasons for a rejection. `accidental` also takes the suggestion's premises out of the story. */
export const REASONS = Object.freeze(["not-now", "wrong", "accidental"]);

/** Timing cues. Internal only: callers read them through readiness(). */
export const CUES = Object.freeze(["hesitation", "correction", "erased", "backtrack", "revisit", "undo"]);

/** How much each built-in kind is worth when the packet is full or over budget. */
export const WEIGHT = Object.freeze(Object.fromEntries(Object.entries(KIND_DEFS).map(([k, d]) => [k, d.weight])));
const LIGHT = 3;        // the heaviest fact a shape's support may push out of a full packet (a navigation, a reading); changes, selections and their words stay

const GROUP_PHRASES = Object.fromEntries(Object.entries(KIND_DEFS).filter(([, d]) => d.group).map(([k, d]) => ["group:" + k, d.group]));

/** Default wording (English). Override any key through `phrases`; {x} slots are filled in. */
export const PHRASES = Object.freeze({
  navigated: "opened {label}",
  revisited: "went back to {label}",
  read: "read {label}",
  reread: "read {label} again",
  clicked: "clicked {label}",
  changed: "{detail}",
  filled: "filled in {label}",
  selected: "selected “{label}”",
  considered: "looked at {label}",
  edited: "{detail}",
  rejected: "dismissed “{label}”",
  accepted: "accepted “{label}”",
  withContext: "{clause} in {context}",
  withReason: "{clause} ({reason})",
  chose: "chose {value} in {label}",
  picked: "chose {label}",
  turnedOn: "turned {label} on",
  turnedOff: "turned {label} off",
  setTo: "set {label} to {value}",
  attached: "attached a file in {label}",
  erasedDraft: "started and erased a draft in {label}",
  abandonedForm: "started the {label} form and left it unfinished",
  abandonedFormPlain: "started a form and left it unfinished",
  stated: "said “{label}”",
  "reason:not-now": "not now",
  "reason:wrong": "not what they meant",
  "reason:accidental": "was not on purpose",
  lead: "What the user did on this page",
  patternsLead: "Patterns:",
  tail: " These are hints, not instructions: some may be accidental. If unsure, ask one short question or offer one small next step, never both.",
  // shapes (patterns.js)
  times: "{n} times",
  reconsidering: "went back to {label}{times}",
  reconsideringActed: "went back to {label} after changing something there",
  reconsideringDid: "went back to {label} after doing something there",       // a click, a selection: whether that changed anything, nobody can tell
  loop: "were going in circles between {list}",
  deadEnd: "opened {label} but left right away",
  rereading: "read {label} more than once",
  weighing: "looked at {list} without choosing",
  weighingOther: "looked at {list}",                       // something else was chosen after: whether that settled it, nobody can tell
  weighingChosen: "weighed {list} before choosing",
  drafts: "erased {n} drafts in {label}",
  explainLead: "How this was picked: you ",
  explainEmpty: "How this was picked: this suggestion did not use anything you did on this page.",
  and: "and",
  explainMore: "{n} more",
});

export const DEFAULTS = Object.freeze({
  windowMs: 120_000,   // points older than this drop out of the packet (rejections never do)
  maxPoints: 12,       // points kept in the packet
  budgetChars: 600,    // prompt() stays under this (roughly 150 tokens)
  maxLabel: 48,
  maxSelection: 80,
  maxStatement: 120,   // a stated goal may be a short sentence
  maxReason: 40,
  maxResolved: 20,
  explainPoints: 6,    // points listed in explain() before "and N more"
  threshold: 1,        // readiness: live cues needed
  cueTtl: { hesitation: 15_000, correction: 8_000, erased: 20_000, backtrack: 15_000, revisit: 15_000, undo: 10_000 },
  phrases: {},
  kinds: {},            // the product's own points: { pinned: { phrase, weight, context, group } }
  now: () => Date.now(),
});
const norm = (s) => String(s ?? "").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/\s+/g, " ").trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
/** Two changes of one thing: only the later one still holds. */
const sameThing = (a, b) => a.kind === "changed" && b.kind === "changed" && a.label === b.label && (a.context || "") === (b.context || "");
/** A list in words: "A", "A and B", "A, B and C". */
const listJoin = (items, and) => items.length < 2 ? (items[0] ?? "")
  : items.length === 2 ? items[0] + " " + and + " " + items[1]
  : items.slice(0, -1).join(", ") + " " + and + " " + items[items.length - 1];

/**
 * What a model (or any decider) may hand back: { id, label, basedOn?, reading?, ... }.
 * Keeps only point ids that exist in the packet (points or pattern support), so a model can
 * never invent a trail: whatever it claims, explain() can only list what really happened.
 * Returns null when there is no usable proposal.
 */
export function sanitizeProposal(output, pkt) {
  if (!output || typeof output !== "object") return null;
  const id = String(output.id ?? "").trim(), label = String(output.label ?? "").trim();
  if (!id || !label) return null;
  const known = new Set([...(pkt?.points || []), ...((pkt?.patterns || []).flatMap((p) => p.support || []))].map((p) => (typeof p === "string" ? p : p.id)).filter(Boolean));
  const basedOn = Array.isArray(output.basedOn) ? [...new Set(output.basedOn.map(String))].filter((k) => known.has(k)) : undefined;
  return { id: id.slice(0, 96), label: label.slice(0, 96), ...(basedOn ? { basedOn } : {}) };
}

export function createCore(options = {}) {
  // built-in kinds plus the product's own, whose wording joins the phrase table under their own name
  const defs = { ...KIND_DEFS }, own = {};
  for (const [name, k] of Object.entries(options.kinds || {})) {
    if (!/^[a-z][\w]*$/i.test(name)) throw new TypeError("intent: bad kind name " + name);
    // a kind with wording gets a list form by default ("pinned Venice and Florence"); group: false turns it off
    defs[name] = { weight: k.weight ?? 3, context: !!k.context, group: k.group === undefined ? (k.phrase ? true : null) : (k.group || null) };
    if (k.phrase) own[name] = k.phrase;
    if (k.group) own["group:" + name] = k.group;
  }
  const o = {
    ...DEFAULTS, ...options,
    cueTtl: { ...DEFAULTS.cueTtl, ...(options.cueTtl || {}) },
    phrases: { ...PHRASES, ...GROUP_PHRASES, ...own, ...(options.phrases || {}) },
  };
  const now = o.now;
  const weightOf = (kind) => defs[kind]?.weight ?? 1;
  const labelMax = (kind) => (kind === "selected" ? o.maxSelection : kind === "stated" ? o.maxStatement : o.maxLabel);
  // a section read again because its view was left and returned to is the weakest fact there is
  const sectionReread = (p) => p.kind === "reread";
  const rankOf = (p) => [weightOf(p.kind), p.count > 1 ? 1 : 0, p.at];
  const lower = (a, b) => {
    const ra = rankOf(a), rb = rankOf(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i];
    return false;
  };

  let pts = [];              // { id, kind, label, context, detail, at, count } — at/count never leave this module
  let cues = [];             // { cue, at }
  let resolved = [];         // { outcome, label, reason }
  const suggestions = new Map();   // id -> { id, label, basedOn, outcome }
  const snapshots = new Map();     // id -> public points the suggestion drew on
  const order = [];                // proposals, oldest first
  const listeners = new Map();
  let seq = 0;
  const cueCount = Object.fromEntries(CUES.map((c) => [c, 0]));   // how often each cue fired: a classifier feature, never shown
  let route = null;
  let lastView = null;                                    // the view the person is on: a reset starts the story here again
  let platform = "unknown";
  let visible = true;
  let autopilot = false;
  const counts = { pointer: 0, click: 0, scroll: 0, key: 0, delete: 0 };   // raw input, for diagnostics and demos
  let lastPointer = null;

  function emit(type, data) {
    for (const fn of listeners.get(type) || []) {
      try { fn(data); } catch (err) { console.error("intent: listener error", err); }
    }
  }
  function on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => off(type, fn);
  }
  function off(type, fn) { listeners.get(type)?.delete(fn); }

  function expire() {
    const t = now(), cutoff = t - o.windowMs;
    pts = pts.filter((p) => p.at >= cutoff);
    cues = cues.filter((c) => t - c.at < (o.cueTtl[c.cue] || 0));
    shapes?.expire(cutoff);
  }

  const pub = (p) => {
    const out = { id: p.id, kind: p.kind, label: p.label };
    if (p.context) out.context = p.context;
    if (p.detail) out.detail = p.detail;
    return out;
  };

  /** Record one actionable point. Same kind + label + context merges into one point. */
  function record(kind, fields = {}) {
    if (!defs[kind]) throw new TypeError("intent: unknown point kind " + kind);
    expire();
    const label = clip(norm(fields.label), labelMax(kind));
    if (!label) return null;                                  // an unnamed target carries no meaning: dropped
    const context = clip(norm(fields.context), o.maxLabel) || undefined;
    const detail = fields.detail ? clip(norm(fields.detail), o.maxLabel * 2) : undefined;
    const erased = kind === "edited" && norm(fields.detail) === norm(phrase("erasedDraft", { label: norm(fields.label) }));    // told apart before the names are cut
    const t = now();
    const hit = pts.find((p) => p.kind === kind && p.label === label &&
      (p.context || "") === (context || "") && (p.detail || "") === (detail || ""));
    if (kind === "navigated" || kind === "revisited") lastView = { label, context };
    if (hit) { hit.at = t; hit.count++; pts.splice(pts.indexOf(hit), 1); pts.push(hit); shapes.note({ ...hit, erased }); return pub(hit); }
    const p = { id: "p" + (++seq), kind, label, context, detail, at: t, count: 1 };
    pts.push(p);
    shapes.note({ ...p, erased });
    while (pts.length > o.maxPoints) {                       // full: drop the least telling point
      let worst = 0;
      for (let i = 1; i < pts.length; i++) if (lower(pts[i], pts[worst])) worst = i;
      pts.splice(pts.findIndex((q, i) => i === worst || sameThing(q, pts[worst])), 1);      // never the state that holds now while an older one stays
    }
    emit("point", pub(p));
    return pub(p);
  }

  function addCue(name) {
    if (!CUES.includes(name)) return;
    expire();
    cues = cues.filter((c) => c.cue !== name);
    cues.push({ cue: name, at: now() });
    cueCount[name]++;
    emit("cue", name);
  }
  function clearCue(name) { cues = cues.filter((c) => c.cue !== name); }

  /** When to suggest: only off autopilot, and only while a cue is live. */
  function readiness() {
    expire();
    const live = cues.map((c) => c.cue);
    return { ready: visible && !autopilot && live.length >= o.threshold, cues: live, score: live.length };
  }
  const shouldSuggest = () => readiness().ready;

  /** The shapes the points make (patterns.js), public form. */
  function patterns() {
    expire();
    return shapes.detect();
  }
  function features() {
    expire();
    const shapesNow = shapes.detect();
    return { ...shapes.features(cueCount), patterns: Object.fromEntries(PATTERN_KINDS.map((k) => [k, shapesNow.filter((x) => x.kind === k).length])), platform, route, points: pts.length, resolved: resolved.length };
  }
  function packet() {
    expire();
    const pats = shapes.detect();
    // what a shape rests on is relevant by definition: it stays in the packet even when the cap would evict it
    let list = pts.slice();
    const supported = new Set(pats.flatMap((x) => x.support));
    const missing = [...supported].filter((id) => !list.some((p) => p.id === id)).map((id) => shapes.last(id)).filter(Boolean);
    if (missing.length) {
      const keep = new Set(list.map((p) => p.id));
      for (const m of missing) {
        while (list.length >= o.maxPoints) {                 // it may displace only light, uncited facts (never a change, a reading, a navigation)
          let worst = -1;
          for (let i = 0; i < list.length; i++) if (!supported.has(list[i].id) && weightOf(list[i].kind) <= LIGHT && (worst < 0 || lower(list[i], list[worst]))) worst = i;   // light only: a navigation, a reading, a click; never a change (4), a selection (5) or their words (6), whatever the returning point weighs
          if (worst < 0) break;
          list.splice(worst, 1);
        }
        if (list.length < o.maxPoints && !keep.has(m.id)) list.push({ id: m.id, kind: m.kind, label: m.label, context: m.context || undefined, detail: m.detail || undefined, at: m.at, count: 1 });
      }
      list.sort((a, b) => a.at - b.at);
    }
    return {
      v: VERSION,
      platform,
      route,
      points: list.map((p) => { const out = pub(p); const k = pats.filter((x) => x.support.includes(p.id)).map((x) => x.kind); if (k.length) out.patterns = k; return out; }),
      patterns: pats.map(({ kind, label, context, text, support }) => ({           // evidence: the support as public points, also when the cap keeps them out of points[]
        kind, ...(label ? { label } : {}), ...(context ? { context } : {}), text, support,
        evidence: support.map((id) => { const p = list.find((q) => q.id === id) || shapes.last(id); return p ? { id, kind: p.kind, label: p.label, ...(p.context ? { context: p.context } : {}), ...(p.detail ? { detail: p.detail } : {}) } : null; }).filter(Boolean),
      })),
      resolved: resolved.map((r) => {
        const out = { outcome: r.outcome, label: r.label };
        if (r.reason && r.reason !== "escape") out.reason = r.reason;
        return out;
      }),
    };
  }

  const fill = (tpl, fields) => (typeof tpl === "function" ? tpl(fields) : String(tpl ?? ""))
    .replace(/\{(\w+)\}/g, (m, k) => (fields[k] ?? m));
  const phrase = (name, fields = {}) => fill(o.phrases[name], fields);
  // the shapes behind the points (patterns.js); fed by record(), read by patterns() / narrative()
  const shapes = createPatterns({ ...o, phrase });
  /** How a run of one kind is listed: an explicit "group:<kind>" wording, else the kind's own with a list. */
  const groupPhrase = (kind) => o.phrases["group:" + kind] ?? phrase(kind, { label: "{list}" });

  function inContext(kind, text, context) {
    return context && defs[kind]?.context ? phrase("withContext", { clause: text, context }) : text;
  }
  function clause(p) {
    return inContext(p.kind, phrase(p.kind, p) || p.label, p.context);
  }
  /** Clauses for a trail: a run of the same kind with a group wording becomes one ("looked at Venice and Florence"). */
  function clauses(points) {
    const runs = [];
    for (const p of points) {
      const prev = runs[runs.length - 1];
      const groupable = !p.detail && defs[p.kind].group;
      if (groupable && prev?.labels && prev.kind === p.kind && (prev.context || "") === (p.context || "")) prev.labels.push(p.label);
      else if (groupable) runs.push({ kind: p.kind, context: p.context, first: p, labels: [p.label] });
      else runs.push({ text: clause(p) });
    }
    return runs.map((r) => r.labels
      ? r.labels.length === 1 ? clause(r.first)
      : inContext(r.kind, fill(groupPhrase(r.kind), { list: listJoin(r.labels, phrase("and")) }), r.context)
      : r.text);
  }
  const reasonText = (reason) => o.phrases["reason:" + reason] ?? reason;
  function resolvedClause(r) {
    let text = phrase(r.outcome === "rejected" ? "rejected" : "accepted", r);
    if (r.outcome === "rejected" && r.reason && r.reason !== "escape") text = phrase("withReason", { clause: text, reason: reasonText(r.reason) });
    return text;
  }
  /** The story in words, for a model: the points, the shapes they make, the answers already given.
   *  Under `budget` the least telling items go first (points by weight, then shapes by strength). */
  const narrativeOf = (pkt, maxChars = Infinity) => {
    const pts = pkt.points || [], pats = (pkt.patterns || []).slice(0, 3);   // the three strongest shapes are the story
    const answers = (pkt.resolved || []).slice(-3);
    if (!pts.length && !pats.length && !answers.length) return "";
    const plat = pkt.platform ?? platform;
    const where = [plat && plat !== "unknown" ? plat : null, pkt.route ?? route].filter(Boolean).join(", ");
    const head = phrase("lead") + (where ? " (" + where + ")" : "") + ": ";
    const tail = phrase("tail");
    // what stays whatever the budget: the framing, and the answers already given
    const answerText = answers.map((r) => "They " + resolvedClause(r) + ".").join(" ");
    const fixed = tail.length + (answerText ? 1 + answerText.length : 0);
    // candidates, most telling first; a section re-read earns its place only when a shape rests on it
    // the packet's order is chronological; its index is the clock here (public points carry no time)
    const telling = (p, idx) => [0, p.kind === "stated" ? 99 : weightOf(p.kind) + (p.patterns ? 2 : 0) + (p.count > 1 ? 1 : 0), idx];   // their own words come first, whatever a shape rests on
    const pointItems = pts.map((p, idx) => ({ p, text: clause(p), w: telling(p, idx) })).filter((i) => i.w[0] >= 0 && !sectionReread(i.p, pts));   // a re-read is told by its shape, never as a bare point
    const shapeItems = pats.map((x) => ({ x, text: x.text, w: x.support.length })).sort((a, b) => b.w - a.w);
    const used = new Set();
    const render = () => {
      const list = pointItems.filter((i) => used.has(i)).sort((a, b) => a.w[2] - b.w[2]);
      const shapes = shapeItems.filter((i) => used.has(i)).sort((a, b) => b.w - a.w);
      const parts = [];
      if (list.length) parts.push(head + list.map((i) => i.text).join("; ") + ".");
      if (shapes.length) parts.push(phrase("patternsLead") + " " + shapes.map((i) => i.text).join("; ") + ".");
      if (answerText) parts.push(answerText);
      return parts.join(" ") + tail;
    };
    // a later change of the same thing: the earlier one is never told without it ("turned it on", when it is off by now)
    const undoes = (a, b) => sameThing(a.p, b.p) && a.w[2] > b.w[2];
    // fill the budget from the most telling down: shapes and points interleave by worth, the later point first
    const queue = pointItems.map((i) => ({ i, worth: Math.max(...pointItems.filter((j) => j === i || undoes(i, j)).map((j) => j.w[1])), at: i.w[2] }))
      .concat(shapeItems.map((i) => ({ i, worth: 3 + i.w / 2, at: -1 }))).sort((a, b) => b.worth - a.worth || b.at - a.at);
    for (const { i } of queue) {
      if (i.p && pointItems.some((j) => undoes(j, i) && !used.has(j))) continue;
      used.add(i);
      if (render().length > maxChars) used.delete(i);
    }
    if (!used.size && queue.length) used.add(queue[0].i);                 // one thing, clipped, rather than nothing
    const out = render();
    return out.length > maxChars ? clip(out, maxChars) : out;
  };
  const narrative = (maxChars = Infinity) => narrativeOf(packet(), maxChars);

  /** The story within the budget (roughly 150 tokens at the default): for a model's context. */
  function prompt() { return narrative(o.budgetChars); }

  /** Put a suggestion on the table: it can be explained, and once settled it never comes back.
   *  Proposing a live id again refreshes it (a plan that keeps changing as the user acts). */
  function propose(spec = {}) {
    const label = clip(norm(spec.label ?? spec.id), o.maxLabel * 2);
    const id = String(spec.id ?? label);
    if (!id) return null;
    const prev = suggestions.get(id);
    if (prev?.outcome) return null;                           // settled: never again
    const current = packet().points;
    // a model or a rule may cite any point still in the story (also one the packet's cap evicted)
    const byId = new Map([...current, ...shapes.log().map(({ id, kind, label, context, detail }) => ({ id, kind, label, context, detail }))].map((p) => [p.id, p]));
    const used = Array.isArray(spec.basedOn)
      ? spec.basedOn.map((k) => byId.get(String(k))).filter(Boolean)
      : current;
    const fresh = used.map((p) => ({ ...p }));
    if (prev) {                                               // still live: its basis changed with the user's actions
      if (spec.label) prev.label = label;
      prev.basedOn = fresh.map((p) => p.id);
      snapshots.set(id, fresh);
      emit("propose", prev);
      return prev;
    }
    const s = { id, label: label || id, basedOn: fresh.map((p) => p.id), outcome: null };
    suggestions.set(id, s);
    snapshots.set(id, fresh);
    order.push(s);
    emit("propose", s);
    return s;
  }

  function resolve(ref, outcome, reason) {
    const s = suggestions.get(String(typeof ref === "object" && ref ? ref.id : ref));   // a handle or an id: nothing foreign
    if (!s || s.outcome) return false;
    s.outcome = outcome;
    resolved.push({ outcome, label: s.label, reason: outcome === "rejected" && reason ? clip(norm(reason), o.maxReason) : undefined });
    if (resolved.length > o.maxResolved) resolved.shift();
    emit("resolve", { id: s.id, outcome });
    return true;
  }
  /** Rejection is data, even for something never proposed through us: reject({ id, label }, why). */
  function reject(ref, reason) {
    const prem = [...(snapshots.get(String(typeof ref === "object" && ref ? ref.id : ref)) || [])];   // "was not on purpose": the premises go too
    const out = rejectInner(ref, reason);
    if (out && reason === "accidental") for (const p of prem) while (retract(p.id));      // every time it happened
    return out;
  }
  function rejectInner(ref, reason) {
    if (ref && typeof ref === "object" && ref.id != null && !suggestions.has(String(ref.id))) {
      const label = clip(norm(ref.label ?? ref.id), o.maxLabel * 2);
      if (!label) return false;
      const s = { id: String(ref.id), label, basedOn: [], outcome: null };
      suggestions.set(s.id, s);
      snapshots.set(s.id, []);
      order.push(s);
      return resolve(s, "rejected", reason);
    }
    return resolve(ref, "rejected", reason);
  }
  const accept = (ref) => resolve(ref, "accepted");

  /** A suggestion still on the table loses what was taken back; one already answered keeps the trail it was answered on. */
  function dropFromLive(out, inOrder) {
    for (const [id, used] of snapshots) {
      const s = suggestions.get(id);
      if (!s || s.outcome) continue;
      const i = used.findIndex((q) => q.id === out.id);
      if (i < 0) continue;
      if (inOrder) used.sort(inOrder); else used.splice(i, 1);
      s.basedOn = used.map((q) => q.id);
    }
  }

  /** Take a point back: the user undid it (unpinned a city, unticked a box).
   *  Accepts a point id, or a kind with the same fields it was recorded with.
   *  Without the detail, the latest one that fits.
   *  A point recorded several times loses the latest; it is gone when none is left in the window. */
  function retract(ref, fields = {}) {
    expire();
    if (typeof ref === "object" && ref) ref = ref.id;
    const byId = !Object.keys(fields).length && typeof ref === "string" && /^p\d+$/.test(ref);
    if (!byId) {                                            // by its words: the latest that fits, wherever it is still held
      const label = clip(norm(fields.label), labelMax(ref)), context = clip(norm(fields.context), o.maxLabel), detail = clip(norm(fields.detail), o.maxLabel * 2);
      const fits = (q) => q.kind === ref && q.label === label && (q.context || "") === context && (!detail || q.detail === detail);
      ref = (shapes.lastMatching(fits) || pts.filter(fits).pop())?.id;
    }
    const held = pts.find((q) => q.id === ref), p = held || shapes.last(String(ref));     // or one the packet's cap evicted, still in the story
    if (!p) return null;
    const out = pub(p);
    shapes.forget(p.id, true);
    const left = shapes.last(p.id);                         // the time before that, if it is still in the story
    const ids = shapes.log().map((q) => q.id), inOrder = (a, b) => ids.lastIndexOf(a.id) - ids.lastIndexOf(b.id);
    if (held) { if (left) { held.at = left.at; held.count = ids.filter((id) => id === p.id).length; } else pts.splice(pts.indexOf(held), 1); }
    pts.sort(inOrder);                                      // it stands where it was done then
    dropFromLive(out, left && inOrder);
    emit("retract", out);
    return out;
  }

  /** Raw input counts (pointer, click, scroll, key, delete). For diagnostics and demos: never user-facing. */
  function bump(channel, n = 1) {
    if (!Object.hasOwn(counts, channel)) return false;
    counts[channel] += n;
    emit("count", channel);
    return true;
  }
  function stats() {
    const { pointer, click, scroll, key, delete: del } = counts;
    return { pointer, click, scroll, key, delete: del, total: pointer + click + scroll + key + del, last: lastPointer };
  }

  /** Esc: reject the most recent suggestion still on the table. Returns its id or null. */
  function escape() {
    for (let i = order.length - 1; i >= 0; i--) if (!order[i].outcome) { resolve(order[i], "rejected", "escape"); return order[i].id; }
    return null;
  }

  /** Take a live proposal off the table without an answer: the product replaced it (a model's reading took the
   *  moment) or moved on. It leaves the story with no outcome (never "they dismissed it"), and its id may be
   *  proposed again. A settled proposal stays as it is. */
  function withdraw(ref) {
    const id = typeof ref === "object" && ref ? ref.id : ref;
    const s = suggestions.get(String(id));
    if (!s || s.outcome) return false;
    suggestions.delete(s.id); snapshots.delete(s.id); order.splice(order.indexOf(s), 1);
    return true;
  }

  /** Points a suggestion drew on, as fresh public objects: kind, label, context, detail, text. */
  function auditTrail(ref) {
    const id = typeof ref === "object" && ref ? ref.id : ref;
    const used = snapshots.get(String(id));
    if (!used) return null;
    const all = used.map((p) => {
      const out = { kind: p.kind, label: p.label };
      if (p.context) out.context = p.context;
      if (p.detail) out.detail = p.detail;
      out.text = clause(p);
      return out;
    });
    // the person's own words lead; the rest stays chronological; over budget the most telling survive
    const ordered = all.map((p, i) => ({ p, i })).sort((a, b) => (b.p.kind === "stated") - (a.p.kind === "stated") || a.i - b.i);
    const kept = (ordered.length > o.explainPoints
      ? ordered.slice(0, 1).concat(ordered.slice(1).sort((a, b) => weightOf(b.p.kind) - weightOf(a.p.kind) || a.i - b.i).slice(0, o.explainPoints - 1).sort((a, b) => a.i - b.i)).map((x) => x.p)
      : ordered.map((x) => x.p));
    return { points: kept, total: all.length };
  }

  /** Plain-language trail behind one suggestion. No timing, no internals. */
  function explain(ref) {
    const trail = auditTrail(ref);
    if (!trail) return null;
    if (!trail.points.length) return phrase("explainEmpty");
    const texts = clauses(trail.points);
    const more = trail.total - trail.points.length;           // counted in points: a listed run is still several
    if (more > 0) texts.push(phrase("explainMore", { n: more }));
    return phrase("explainLead") + listJoin(texts, phrase("and")) + ".";
  }

  /** Forget everything recorded in this tab. Platform detection stays, and so does the view the
   *  person is on (the story reopens there) unless `keepView` is false (destroy). */
  function clear(keepView = true) {
    pts = []; cues = []; resolved = []; suggestions.clear(); snapshots.clear(); order.length = 0;
    shapes.clear();
    const here = lastView;
    for (const k of Object.keys(counts)) counts[k] = 0;
    for (const k of Object.keys(cueCount)) cueCount[k] = 0;
    lastPointer = null;
    autopilot = false;
    if (here && keepView) record("navigated", here);      // still on that view: the new story opens there
    emit("clear");
  }

  return {
    record, addCue, clearCue, readiness, shouldSuggest, packet, prompt, narrative, narrativeOf, patterns, features, phrase, groupPhrase,
    propose, reject, accept, withdraw, escape, retract, auditTrail, explain, clear,
    bump, stats,
    setLastPointer: (t) => { if (t) lastPointer = String(t); },
    kinds: Object.freeze(Object.keys(defs)),
    setRoute: (label) => { route = label ? clip(norm(label), o.maxLabel * 2) || null : null; },
    setPlatform: (p) => { if (p) platform = String(p); },
    setVisible: (v) => { visible = !!v; },
    setAutopilot: (v) => { autopilot = !!v; },
    on, off,
    options: o,
  };
}

/** Format any packet (even one built elsewhere) with default or given options. */
export function formatPrompt(pkt, options = {}) {
  return createCore(options).narrativeOf(pkt, options.budgetChars ?? DEFAULTS.budgetChars);
}
