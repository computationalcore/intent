/* intent — core.
 *
 * Turns what a user already did on a page into three things:
 *   packet()   a compact structured context packet for a model or rule engine
 *   prompt()   the same packet as one text fragment, ready to inject
 *   explain()  the on-demand audit trail behind one suggestion: "you opened Y,
 *              read Z, selected X" — actionable points, nothing else
 *
 * No DOM here. Collectors (collectors.js) feed it plain records, or the product
 * calls record() itself. Timing is used internally to decide *when* a suggestion
 * is welcome (readiness()) and never appears in any user-facing output: the
 * public point objects carry no timestamps, durations, counts or sequence info.
 */

export const VERSION = 1;

/** Built-in point kinds. Each one is something a person did, in plain words.
 *  weight: worth when the packet is full or over budget. context: whether "… in FAQ"
 *  reads naturally after it. group: how a run of the same kind is listed in explain(). */
export const KIND_DEFS = Object.freeze({
  navigated: { weight: 3, context: true, group: "opened {list}" },
  revisited: { weight: 3, context: true, group: "went back to {list}" },
  read: { weight: 3, context: true, group: "read {list}" },
  clicked: { weight: 2, context: true, group: "clicked {list}" },
  changed: { weight: 4, context: false },
  filled: { weight: 2, context: true, group: "filled in {list}" },
  selected: { weight: 5, context: true },
  considered: { weight: 1, context: true, group: "looked at {list}" },
  edited: { weight: 4, context: false },
});
export const KINDS = Object.freeze(Object.keys(KIND_DEFS));

/** Timing cues. Internal only: callers read them through readiness(). */
export const CUES = Object.freeze(["hesitation", "correction", "erased", "backtrack", "revisit", "undo"]);

/** How much each built-in kind is worth when the packet is full or over budget. */
export const WEIGHT = Object.freeze(Object.fromEntries(Object.entries(KIND_DEFS).map(([k, d]) => [k, d.weight])));

const GROUP_PHRASES = Object.fromEntries(Object.entries(KIND_DEFS).filter(([, d]) => d.group).map(([k, d]) => ["group:" + k, d.group]));

/** Default wording (English). Override any key through `phrases`; {x} slots are filled in. */
export const PHRASES = Object.freeze({
  navigated: "opened {label}",
  revisited: "went back to {label}",
  read: "read {label}",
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
  lead: "What the user already did on this page",
  tail: " Take these as given; do not ask about them again.",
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
/** A list in words: "A", "A and B", "A, B and C". */
const listJoin = (items, and) => items.length < 2 ? (items[0] ?? "")
  : items.length === 2 ? items[0] + " " + and + " " + items[1]
  : items.slice(0, -1).join(", ") + " " + and + " " + items[items.length - 1];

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
  let route = null;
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
    const label = clip(norm(fields.label), kind === "selected" ? o.maxSelection : o.maxLabel);
    if (!label) return null;                                  // an unnamed target carries no meaning: dropped
    const context = clip(norm(fields.context), o.maxLabel) || undefined;
    const detail = fields.detail ? clip(norm(fields.detail), o.maxLabel * 2) : undefined;
    const t = now();
    const hit = pts.find((p) => p.kind === kind && p.label === label &&
      (p.context || "") === (context || "") && (p.detail || "") === (detail || ""));
    if (hit) { hit.at = t; hit.count++; pts.splice(pts.indexOf(hit), 1); pts.push(hit); return pub(hit); }
    const p = { id: "p" + (++seq), kind, label, context, detail, at: t, count: 1 };
    pts.push(p);
    while (pts.length > o.maxPoints) {                       // full: drop the least telling point
      let worst = 0;
      for (let i = 1; i < pts.length; i++) if (lower(pts[i], pts[worst])) worst = i;
      pts.splice(worst, 1);
    }
    emit("point", pub(p));
    return pub(p);
  }

  function addCue(name) {
    if (!CUES.includes(name)) return;
    expire();
    cues = cues.filter((c) => c.cue !== name);
    cues.push({ cue: name, at: now() });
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

  function packet() {
    expire();
    return {
      v: VERSION,
      platform,
      route,
      points: pts.map(pub),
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
  function resolvedClause(r) {
    let text = phrase(r.outcome === "rejected" ? "rejected" : "accepted", r);
    if (r.outcome === "rejected" && r.reason && r.reason !== "escape") text = phrase("withReason", { clause: text, reason: r.reason });
    return text;
  }

  /** The packet as one text fragment. Newest and most telling points survive the budget. */
  function prompt(pkt = packet()) {
    const items = pkt.points.map((p) => ({ w: weightOf(p.kind), text: clause(p) }))
      .concat(pkt.resolved.map((r) => ({ w: 3, text: resolvedClause(r) })));
    if (!items.length) return "";
    const where = [pkt.platform && pkt.platform !== "unknown" ? pkt.platform : null, pkt.route].filter(Boolean).join(", ");
    const head = phrase("lead") + (where ? " (" + where + ")" : "") + ": ";
    const tail = phrase("tail");
    const fit = () => head.length + items.map((i) => i.text).join("; ").length + 1 + tail.length;
    while (items.length > 1 && fit() > o.budgetChars) {
      let worst = 0;
      for (let i = 1; i < items.length; i++) if (items[i].w < items[worst].w) worst = i;
      items.splice(worst, 1);
    }
    let body = items.map((i) => i.text).join("; ");
    const room = o.budgetChars - head.length - 1 - tail.length;
    if (body.length > room && room > 0) body = clip(body, room);
    return head + body + "." + tail;
  }

  /** Put a suggestion on the table: it can be explained, and once settled it never comes back.
   *  Proposing a live id again refreshes it (a plan that keeps changing as the user acts). */
  function propose(spec = {}) {
    const label = clip(norm(spec.label ?? spec.id), o.maxLabel * 2);
    const id = String(spec.id ?? label);
    if (!id) return null;
    const prev = suggestions.get(id);
    if (prev?.outcome) return null;                           // settled: never again
    const current = packet().points;
    const byId = new Map(current.map((p) => [p.id, p]));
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

  /** Take a point back: the user undid it (unpinned a city, unticked a box).
   *  Accepts a point id, or a kind with the same fields it was recorded with.
   *  A point recorded several times loses one; it is gone when the last one is taken back. */
  function retract(ref, fields = {}) {
    expire();
    let p = null;
    if (typeof ref === "object" && ref) ref = ref.id;
    const byId = !Object.keys(fields).length && typeof ref === "string" && /^p\d+$/.test(ref);
    if (byId) p = pts.find((q) => q.id === ref) || null;
    else {
      const label = clip(norm(fields.label), o.maxLabel), context = clip(norm(fields.context), o.maxLabel) || undefined;
      p = pts.find((q) => q.kind === ref && q.label === label && (q.context || "") === (context || "")) || null;
    }
    if (!p) return null;
    const out = pub(p), remains = p.count > 1;
    if (remains) p.count--; else pts.splice(pts.indexOf(p), 1);
    for (const [id, used] of snapshots) {                      // a suggestion still on the table loses it too
      const s = suggestions.get(id);
      if (!s || s.outcome) continue;
      const i = used.findIndex((q) => q.id === p.id);
      if (i < 0) continue;
      if (remains) used[i] = { ...out };
      else { used.splice(i, 1); s.basedOn = s.basedOn.filter((k) => k !== p.id); }
    }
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
    const kept = (all.length > o.explainPoints
      ? all.map((p, i) => ({ p, i })).sort((a, b) => weightOf(b.p.kind) - weightOf(a.p.kind) || a.i - b.i).slice(0, o.explainPoints).sort((a, b) => a.i - b.i).map((x) => x.p)
      : all);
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

  /** Forget everything recorded in this tab. Platform detection stays. */
  function clear() {
    pts = []; cues = []; resolved = []; suggestions.clear(); snapshots.clear(); order.length = 0;
    for (const k of Object.keys(counts)) counts[k] = 0;
    lastPointer = null;
    autopilot = false;
    emit("clear");
  }

  return {
    record, addCue, clearCue, readiness, shouldSuggest, packet, prompt, phrase, groupPhrase,
    propose, reject, accept, escape, retract, auditTrail, explain, clear,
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
  return createCore(options).prompt(pkt);
}
