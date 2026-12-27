/* intent — patterns: the shape of what happened.
 *
 * Points say what a person did, one action at a time. What a model or a rule engine needs
 * is the shape those actions make: going back to the same choice, going in circles, opening
 * a view and leaving at once, reading a section twice, weighing options, erasing a draft
 * again and again. This module reads the library's own occurrence log and names those
 * shapes in neutral words. It never reads content, and timing stays inside: a pattern's
 * public form is { kind, label?, context?, text, support: [point ids], strength }.
 *
 * A "view" is a navigated or revisited route or in-page view (tab, data-signal-nav); every
 * other point is attributed to the view that was open when it happened, so "went back to
 * Plan after changing something there" can be said without knowing what Plan is.
 *
 * Words (overridable through `phrases` like every wording):
 *   reconsidering      went back to {label}{ times}
 *   reconsideringActed went back to {label} after changing something there
 *   reconsideringDid   went back to {label} after doing something there
 *   loop               were going in circles between {list}
 *   deadEnd            opened {label} but left right away
 *   rereading          read {label} more than once
 *   weighing           looked at {list} without choosing
 *   weighingChosen     weighed {list} before choosing
 *   drafts             erased {n} drafts in {label}
 */

export const PATTERN_KINDS = Object.freeze(["reconsidering", "loop", "dead-end", "rereading", "weighing", "drafts"]);

/** Kinds that do something in the product (as opposed to reading or resting on it). Only two of them are known to change something: what a button did, nobody can tell. */
const ACTED = new Set(["changed", "selected", "filled", "clicked", "edited", "stated"]);
const changes = (q) => q.kind === "changed" || q.kind === "filled";

export const DEFAULTS = Object.freeze({
  quickMs: 1500,        // a view left sooner than this, without doing anything there, was a wrong turn
  maxLog: 240,          // occurrences kept (the packet caps points; shapes need the whole recent story)
});

export function createPatterns(options = {}) {
  const o = { ...DEFAULTS, ...options };
  const phrase = options.phrase;                       // (name, fields) => string, from the core's wording table
  let log = [];                                        // { id, kind, label, context, detail, at, view, isView }
  let curView = null;

  const isViewKind = (kind) => kind === "navigated" || kind === "revisited";

  /** Another occurrence of a point. Views set the current view; everything else is attributed to it. */
  function note(p) {
    const isView = p.kind === "navigated" || p.kind === "revisited";
    if (isView) curView = byPlace(p);
    log.push({ id: p.id, kind: p.kind, label: p.label, context: p.context || null, detail: p.detail || null, at: p.at, view: curView, isView });
    if (log.length > o.maxLog) log.splice(0, log.length - o.maxLog);
  }
  /** Take occurrences back (an undone action, a "not on purpose"): all, or just the latest one. */
  function forget(id, one = false) {
    if (!one) { log = log.filter((q) => q.id !== id); return; }
    const i = log.map((q) => q.id === id).lastIndexOf(true);
    if (i >= 0) log.splice(i, 1);
  }
  function expire(cutoff) { log = log.filter((q) => q.at >= cutoff); }
  function clear() { log = []; curView = null; }

  const list = (items, and) => items.length < 2 ? (items[0] ?? "")
    : items.length === 2 ? items[0] + " " + and + " " + items[1]
    : items.slice(0, -1).join(", ") + " " + and + " " + items[items.length - 1];
  const times = (n) => (n >= 2 ? " " + phrase("times", { n }) : "");
  const groups = (pred, key = (q) => q.kind + "\u0000" + q.label + "\u0000" + (q.context || "")) => {
    const out = new Map();
    for (const q of log) if (pred(q)) {
      const k = key(q);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(q);
    }
    return [...out.values()];
  };
  const byPlace = (q) => q.label + "\u0000" + (q.context || "");        // same label and context, whatever the kind
  const byContext = (q) => q.context || "";                             // everything that happened in one place

  function detect() {
    const out = [];
    const and = phrase("and");
    const views = groups((q) => q.isView, byPlace);           // a view is a place: navigated and revisited count together           // a view is a place: navigated and revisited count together

    // going back to a view: twice or more, or once after doing something there
    for (const occ of views) {
      const first = occ[0], last = occ[occ.length - 1], returns = occ.length - 1;
      const did = log.slice(log.indexOf(first), log.indexOf(last)).filter((q) => !q.isView && ACTED.has(q.kind) && q.view === first.view), change = did.filter(changes).pop();
      const acted = did.slice(-2);   // the visits and the latest things done there: that is what the shape rests on
      if (change && !acted.includes(change)) acted[0] = change;     // what the words claim is in the evidence
      if (returns < 1 || (returns < 3 && !acted.length)) continue;   // without anything done there, only a real pace of returning counts
      const text = returns >= 2 ? phrase("reconsidering", { label: first.label, times: times(returns) })
        : phrase(change ? "reconsideringActed" : "reconsideringDid", { label: first.label });
      out.push({ kind: "reconsidering", label: first.label, context: first.context, text, support: [...new Set([...occ, ...acted].sort((a, b) => log.indexOf(a) - log.indexOf(b)).map((q) => q.id))], strength: occ.length + acted.length });
    }

    // three or more views, each seen at least twice
    const circling = views.filter((occ) => occ.length >= 2);
    if (circling.length >= 3 && circling.reduce((n, occ) => n + occ.length, 0) >= 9) {   // three views, and real ground covered
      out.push({ kind: "loop", text: phrase("loop", { list: list(circling.map((occ) => occ[0].label), and) }), support: [...new Set(circling.flat().map((q) => q.id))], strength: circling.reduce((n, occ) => n + occ.length, 0) });
    }

    // a view opened for the first time and left at once, without doing anything there
    const arrival = log.findIndex((r) => r.isView);            // the page they landed on was not a wrong turn
    for (let i = 0; i < log.length; i++) {
      const q = log[i];
      if (i === arrival || q.kind !== "navigated" || log.slice(0, i).some((r) => r.isView && r.label === q.label && (r.context || "") === (q.context || ""))) continue;
      const j = log.findIndex((r, k) => k > i && r.isView);
      if (j < 0) continue;
      const stay = log[j].at - q.at;
      if (stay < 1 || stay >= o.quickMs) continue;              // no time at all is the page switching, not the person
      if (log.slice(i + 1, j).some((r) => !r.isView)) continue;
      out.push({ kind: "dead-end", label: q.label, context: q.context, text: phrase("deadEnd", { label: q.label }), support: [q.id, log[j].id], strength: 2 });
    }

    // a section read, then read again: on the same stay in its view (scrolled away and back), or twice anyway.
    // Coming back to a tab re-reads its section after a few seconds away; that alone is not re-reading.
    for (const occ of groups((q) => q.kind === "read")) {
      const again = log.filter((r) => r.kind === "reread" && r.label === occ[0].label && (r.context || "") === (occ[0].context || ""));
      const between = (a, b) => log.slice(log.indexOf(a) + 1, log.indexOf(b)).some((r) => r.isView);
      const real = again.filter((r, i) => i >= 1 || !between(occ[occ.length - 1], r));
      if (!real.length) continue;
      out.push({ kind: "rereading", label: occ[0].label, context: occ[0].context, text: phrase("rereading", { label: occ[0].label }), support: [...new Set([...occ, ...real].map((q) => q.id))], strength: occ.length + real.length });
    }

    // options rested on (desktop), chosen or not
    for (const occ of groups((q) => q.kind === "considered" && q.context, byContext)) {   // options of one named group
      if (occ.length < 2) continue;
      const group = occ[0].context, names = [...new Set(occ.map((q) => q.label))];
      const among = (r) => names.includes(r.label) || r.label === group || r.detail === phrase("chose", { value: r.label, label: group });   // one of them, or another of the same group: never an unrelated switch
      const after = log.filter((r) => r.kind === "changed" && r.at > occ[occ.length - 1].at), chosen = after.find(among);
      out.push({ kind: "weighing", context: occ[0].context, text: phrase(chosen ? "weighingChosen" : after.length ? "weighingOther" : "weighing", { list: list(names, and) }), support: [...new Set([...occ, ...(chosen ? [chosen] : [])].map((q) => q.id))], strength: occ.length + (chosen ? 1 : 0) });
    }

    // drafts erased in the same field, more than once
    for (const occ of groups((q) => q.kind === "edited" && q.detail === phrase("erasedDraft", { label: q.label }))) {
      if (occ.length < 2) continue;
      out.push({ kind: "drafts", label: occ[0].label, text: phrase("drafts", { n: occ.length, label: occ[0].label }), support: [...new Set(occ.map((q) => q.id))], strength: occ.length });
    }

    return out.sort((a, b) => b.strength - a.strength);
  }

  /** Numbers for a classifier: what and how often, never what was typed. */
  function features(cues = {}) {
    const n = (pred) => log.filter(pred).length;
    return {
      occurrences: log.length,
      views: n((q) => q.isView),
      distinctViews: new Set(log.filter((q) => q.isView).map((q) => q.label)).size,
      returns: n((q) => q.kind === "revisited" && q.isView),
      reads: n((q) => q.kind === "read"),
      rereads: n((q) => q.kind === "reread"),
      changes: n((q) => q.kind === "changed"),
      clicks: n((q) => q.kind === "clicked"),
      selections: n((q) => q.kind === "selected"),
      filled: n((q) => q.kind === "filled"),
      draftsErased: n((q) => q.kind === "edited" && q.detail === phrase("erasedDraft", { label: q.label })),
      formsAbandoned: n((q) => q.kind === "edited" && q.detail !== phrase("erasedDraft", { label: q.label })),
      hoverRests: n((q) => q.kind === "considered"),
      stated: n((q) => q.kind === "stated"),
      cues: { ...cues },
    };
  }

  /** The latest occurrence of a point still in the story (also one the packet's cap evicted). */
  function last(id) { for (let i = log.length - 1; i >= 0; i--) if (log[i].id === id) return log[i]; return null; }
  function lastMatching(fits) {
    for (let i = log.length - 1; i >= 0; i--) if (fits(log[i])) return log[i];
    return null;
  }
  return { note, forget, expire, clear, detect, features, last, lastMatching, log: () => log.slice() };
}
