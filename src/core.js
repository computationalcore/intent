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

/** Point kinds. Each one is something a person did, in plain words. */
export const KINDS = Object.freeze([
  "navigated", "revisited", "read", "clicked", "changed",
  "filled", "selected", "considered", "edited",
]);

/** Timing cues. Internal only: callers read them through readiness(). */
export const CUES = Object.freeze(["hesitation", "correction", "erased", "backtrack", "revisit", "undo"]);

/** How much a kind is worth when the packet is full or over budget. */
export const WEIGHT = Object.freeze({
  selected: 5, changed: 4, edited: 4, navigated: 3, read: 3, revisited: 3,
  clicked: 2, filled: 2, considered: 1,
});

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
  now: () => Date.now(),
});

const CONTEXTED = new Set(["navigated", "revisited", "read", "clicked", "selected", "filled", "considered"]);
const norm = (s) => String(s ?? "").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/\s+/g, " ").trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const rankOf = (p) => [WEIGHT[p.kind] ?? 1, p.count > 1 ? 1 : 0, p.at];
const lower = (a, b) => {
  const ra = rankOf(a), rb = rankOf(b);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i];
  return false;
};

export function createCore(options = {}) {
  const o = {
    ...DEFAULTS, ...options,
    cueTtl: { ...DEFAULTS.cueTtl, ...(options.cueTtl || {}) },
    phrases: { ...PHRASES, ...(options.phrases || {}) },
  };
  const now = o.now;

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
    if (!KINDS.includes(kind)) throw new TypeError("intent: unknown point kind " + kind);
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

  function phrase(name, fields = {}) {
    const tpl = o.phrases[name] ?? "";
    const str = typeof tpl === "function" ? tpl(fields) : String(tpl);
    return str.replace(/\{(\w+)\}/g, (m, k) => (fields[k] ?? m));
  }

  function clause(p) {
    let text = phrase(p.kind, p);
    if (p.context && CONTEXTED.has(p.kind)) text = phrase("withContext", { clause: text, context: p.context });
    return text;
  }
  function resolvedClause(r) {
    let text = phrase(r.outcome === "rejected" ? "rejected" : "accepted", r);
    if (r.outcome === "rejected" && r.reason && r.reason !== "escape") text = phrase("withReason", { clause: text, reason: r.reason });
    return text;
  }

  /** The packet as one text fragment. Newest and most telling points survive the budget. */
  function prompt(pkt = packet()) {
    const items = pkt.points.map((p) => ({ w: WEIGHT[p.kind] ?? 1, text: clause(p) }))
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

  /** Register a suggestion so it can be explained and never repeated once rejected. */
  function propose(spec = {}) {
    const label = clip(norm(spec.label ?? spec.id), o.maxLabel * 2);
    const id = String(spec.id ?? label);
    if (!id) return null;
    const prev = suggestions.get(id);
    if (prev) return prev.outcome ? null : prev;              // settled: never again; live: same handle
    const current = packet().points;
    const byId = new Map(current.map((p) => [p.id, p]));
    const used = Array.isArray(spec.basedOn)
      ? spec.basedOn.map((k) => byId.get(String(k))).filter(Boolean)
      : current;
    const s = { id, label: label || id, basedOn: used.map((p) => p.id), outcome: null };
    suggestions.set(id, s);
    snapshots.set(id, used.map((p) => ({ ...p })));
    order.push(s);
    emit("propose", s);
    return s;
  }

  function resolve(ref, outcome, reason) {
    const s = typeof ref === "object" && ref ? ref : suggestions.get(String(ref));
    if (!s || s.outcome) return false;
    s.outcome = outcome;
    resolved.push({ outcome, label: s.label, reason: outcome === "rejected" && reason ? clip(norm(reason), o.maxReason) : undefined });
    if (resolved.length > o.maxResolved) resolved.shift();
    emit("resolve", { id: s.id, outcome });
    return true;
  }
  const reject = (ref, reason) => resolve(ref, "rejected", reason);
  const accept = (ref) => resolve(ref, "accepted");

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
      ? all.map((p, i) => ({ p, i })).sort((a, b) => (WEIGHT[b.p.kind] ?? 1) - (WEIGHT[a.p.kind] ?? 1) || a.i - b.i).slice(0, o.explainPoints).sort((a, b) => a.i - b.i).map((x) => x.p)
      : all);
    return { points: kept, total: all.length };
  }

  /** Plain-language trail behind one suggestion. No timing, no internals. */
  function explain(ref) {
    const trail = auditTrail(ref);
    if (!trail) return null;
    if (!trail.points.length) return phrase("explainEmpty");
    const texts = trail.points.map((p) => p.text);
    const more = trail.total - texts.length;
    let sentence;
    if (more > 0) sentence = texts.join(", ") + ", " + phrase("and") + " " + phrase("explainMore", { n: more });
    else if (texts.length === 1) sentence = texts[0];
    else sentence = texts.slice(0, -1).join(", ") + ", " + phrase("and") + " " + texts[texts.length - 1];
    return phrase("explainLead") + sentence + ".";
  }

  /** Forget everything recorded in this tab. Platform detection stays. */
  function clear() {
    pts = []; cues = []; resolved = []; suggestions.clear(); snapshots.clear(); order.length = 0;
    autopilot = false;
    emit("clear");
  }

  return {
    record, addCue, clearCue, readiness, shouldSuggest, packet, prompt, phrase,
    propose, reject, accept, escape, auditTrail, explain, clear,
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
