/* intent — collectors.
 *
 * Thin listeners over a `page` interface (browser implementation in page.js, a fake
 * in the tests). They turn what a person does into actionable points for the core
 * and into timing cues that decide when a suggestion is welcome. Nothing here reads
 * what anyone typed: edit tracking counts keys and pauses, never characters.
 *
 * page interface
 *   on(type, fn)         type: click | change | input | keydown | focusout | submit |
 *                        selectionchange | pointermove | pointerdown | pointerleave |
 *                        wheel | scroll (the last two only for the counters)
 *                        fn gets { type, target, key, ctrl, meta, pointerType, hover }
 *   onRoute(fn)          the address or in-page view changed
 *   every(ms, fn)        periodic tick; returns a stop function
 *   soon(fn, ms)         delayed call; returns a handle for cancel()
 *   cancel(handle)
 *   now()                monotonic milliseconds
 *   isIgnored(el)        password / payment / opted-out subtree
 *   actionTarget(el)     { label, context, nav: "tab" | "anchor" | "view" | null, control, link }
 *                        or null when the click landed on nothing nameable; link = a real
 *                        <a href>, recorded only if no route change follows it
 *   control(el)          { el, type, label, value, context, group?, len?, filled?, draft? } | null
 *                        type: text | select | radio | checkbox | value | file; draft: false = a number, a date
 *                        or a time, which one key can empty; a text field carries a value only under
 *                        data-signal-value (read on commit)
 *   formOf(el)           the <form> around el (or el itself), or null
 *   formLabel(form)
 *   route()              label of the current view
 *   selection()          { text, container, context } | null
 *   sectionLabel(el)     label of the section holding el, or null
 *   sections()           [{ el, label, context }] worth watching for reading
 *   observe(el, fn)      fn(visible) as el enters / leaves the viewport; returns stop
 *   hoverTarget(el)      { label, context } | null: the nameable thing under the pointer
 *   activeField()        focused text field, or null
 *   isVisible()          the tab is on screen
 *   platformHint()       "desktop" | "touch" | "hybrid" | "unknown", from device capabilities
 */

export const DEFAULTS = Object.freeze({
  navigation: true,
  controls: true,
  reading: true,
  edits: true,
  pointer: false,        // hover rests are a desktop-only signal: opt in
  counters: false,       // raw input counts (stats()): diagnostics and demos, opt in
  tickMs: 250,
  readMs: 1500,          // time in view before a section counts as read
  revisitMs: 4000,       // time away before a return counts as a revisit
  pauseMs: 2000,         // silence after typing that counts as a pause
  draftMin: 8,           // length a draft needs before erasing it is worth noting
  minTyped: 4,           // keys typed before a pause means anything
  dwellMs: 1200,         // pointer rest before a target counts as looked at
  settleMs: 300,         // slider / picker settle time before a change is recorded
  linkMs: 300,           // how long a link click waits for its route change before it counts as a click
  selectionMs: 250,      // selection debounce
  maxSections: 200,
});

export function createCollectors(core, page, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const offs = [];
  const now = () => page.now();
  const ph = core.phrase;
  const timers = new Set();                 // what still waits to be recorded: dropped by stop()
  const later = (fn, ms) => { const h = page.soon(() => { timers.delete(h); fn(); }, ms); timers.add(h); return h; };
  const drop = (h) => { timers.delete(h); page.cancel(h); };

  /* ---- platform: only what the device has shown, never inferred from a stream it lacks ---- */
  const seen = { hover: false, touch: false };
  function notePointer(e) {
    if (e.pointerType) core.setLastPointer(e.pointerType);
    if (e.pointerType === "touch") seen.touch = true;
    else if (e.pointerType || e.hover) seen.hover = true;
    core.setPlatform(seen.touch && seen.hover ? "hybrid" : seen.touch ? "touch" : seen.hover ? "desktop" : (page.platformHint?.() || "unknown"));
  }

  /* ---- navigation: routes and in-page views ---- */
  const visited = new Set();
  let current = null;
  let routeSeq = 0;
  function visit(label, context) {
    if (!label || label === current) return;
    const again = visited.has(label);
    visited.add(label);
    current = label;
    core.record(again ? "revisited" : "navigated", { label, context });
    if (again) core.addCue("backtrack");
  }
  function onRoute() {
    routeSeq++;
    if (o.edits) abandon();                 // a form left behind by a page change is finished
    const label = page.route();
    core.setRoute(label);
    if (o.navigation) visit(label);
    if (o.reading) scan();
  }

  /* ---- controls: clicks, choices, text selections ---- */
  let selTimer = null;
  const pending = new Map();
  const lastValue = new WeakMap();
  const dirty = new Map();                  // form -> label, edited but not submitted

  function markDirty(el) {
    const form = page.formOf(el);
    if (form) dirty.set(form, page.formLabel(form) || "");
  }
  /** A field that holds words, committed: its name, never its content, unless the product marks its value as no secret. */
  function commit(c) {
    if (!c.filled) return;
    if (c.value == null) { core.record("filled", { label: c.label, context: c.context }); return; }
    const detail = ph("setTo", c);
    if (lastValue.get(c.el) === detail) return;              // change and focusout both say it was left: once
    lastValue.set(c.el, detail);
    core.record("changed", { label: c.label, context: c.context, detail });
  }
  function handleChange(e) {
    const c = e.target && page.control(e.target);
    if (!c || page.isIgnored(e.target)) return;
    if (o.edits) markDirty(e.target);
    if (c.type === "select" && !c.value) return;   // emptied, or a list that shows no choice: nothing to say
    if (c.type === "text") {                // committed text: the field, never the content (its value only where the product says so)
      if (e.type === "change") commit(c);
      return;
    }
    const prev = pending.get(c.el);
    if (prev) drop(prev);
    pending.set(c.el, later(() => {
      pending.delete(c.el);
      if (page.isIgnored(c.el)) return;                      // the page made it private while it waited
      const detail = c.type === "select" ? ph("chose", c)
        : c.type === "radio" ? (c.group ? ph("chose", { value: c.value, label: c.group }) : ph("picked", { label: c.value }))
        : c.type === "checkbox" ? ph(c.value ? "turnedOn" : "turnedOff", c)
        : c.type === "file" ? ph("attached", c)
        : ph("setTo", c);
      if (lastValue.get(c.el) === detail) return;
      lastValue.set(c.el, detail);
      core.record("changed", { label: c.type === "radio" && c.group ? c.group : c.label, detail });   // a radio is named by its group, like a select: another option is the same thing changed again
    }, o.settleMs));
  }

  /* ---- reading: sections seen, and seen again ---- */
  const sections = new Map();               // el -> state, for what is on the page now
  const known = new WeakMap();              // el -> state, so a section that comes back is known again
  function scan() {
    const here = page.sections(), els = new Set(here.map((s) => s.el));
    for (const [el, st] of sections) if (!els.has(el)) { st.off(); st.visible = false; st.left = now(); sections.delete(el); }   // it left the page: let it go
    for (const s of here) {
      if (sections.has(s.el) || sections.size >= o.maxSections) continue;
      const st = known.get(s.el) || { visMs: 0, awayMs: 0, read: false, again: false };
      Object.assign(st, { label: s.label, context: s.context, visible: false });
      if (st.read && now() - st.left >= o.revisitMs) Object.assign(st, { read: false, visMs: 0, awayMs: 0, again: true });   // gone from the page is away too
      known.set(s.el, st);
      sections.set(s.el, st);
      st.off = page.observe(s.el, (v) => { st.visible = v; });
    }
  }

  /* ---- edits: rhythm only (pauses, corrections, erased drafts), never content ---- */
  const fields = new WeakMap();
  function fieldState(el) {
    let s = fields.get(el);
    if (!s) fields.set(el, s = { typed: 0, longest: 0, lastAt: 0, paused: false, dels: [], lastCue: -Infinity });
    return s;
  }
  function abandon() {
    for (const label of dirty.values()) {
      core.record("edited", { label: label || "form", detail: label ? ph("abandonedForm", { label }) : ph("abandonedFormPlain") });
    }
    dirty.clear();
  }

  /* ---- pointer: rest on a nameable target (desktop only) ---- */
  let rest = null, lastMove = -Infinity, clicked = null;
  const looked = new Set();

  offs.push(page.onRoute(onRoute));                                // routes also drive rescan() and abandon()
  if (o.navigation) offs.push(page.on("pointerdown", notePointer));
  if (o.controls) {
    offs.push(page.on("click", (e) => {
      if (!e.target || page.isIgnored(e.target)) return;
      notePointer(e);
      const a = page.actionTarget(e.target);
      if (!a) return;
      clicked = { key: a.label + "\u0000" + (a.context || ""), at: now() };   // a pointer resting on what it just clicked is not weighing it
      if (a.nav) return o.navigation ? visit(a.label, a.context) : undefined;
      if (a.control) return;                // its change event reports the value
      if (a.link) {                         // "opened Faq" beats "clicked FAQ" when the page actually changed
        const seq = routeSeq;
        later(() => { if (seq === routeSeq) core.record("clicked", { label: a.label, context: a.context }); }, o.linkMs);
        return;
      }
      core.record("clicked", { label: a.label, context: a.context });
    }));
    offs.push(page.on("change", handleChange), page.on("input", handleChange));
    offs.push(page.on("focusout", (e) => {   // an editor fires no change: its value, where the product wants it, is read when it is left
      const el = e.target, c = el && page.control(el);
      if (c && c.type === "text" && c.value != null && !page.isIgnored(el)) commit(c);
    }));
    offs.push(page.on("selectionchange", () => {
      if (selTimer) drop(selTimer);
      selTimer = later(() => {
        selTimer = null;
        const s = page.selection();
        if (!s || page.isIgnored(s.container)) return;
        core.record("selected", { label: s.text, context: s.context || page.sectionLabel(s.container) });
      }, o.selectionMs);
    }));
    offs.push(page.on("keydown", (e) => { if (e.key === "Escape") core.escape(); }));   // Esc is a rejection
  }
  if (o.edits) {
    offs.push(page.on("keydown", (e) => {
      const el = e.target;
      const c = el && page.control(el);
      if (!c || c.type !== "text" || page.isIgnored(el)) return;
      const s = fieldState(el), t = now();
      if (e.key === "Backspace" || e.key === "Delete") {
        s.dels = s.dels.filter((d) => t - d <= 2000);
        s.dels.push(t);
        if (s.dels.length >= 3 && s.typed >= 3 && t - s.lastCue >= 2000) { s.lastCue = t; core.addCue("correction"); }
        return;
      }
      if ((e.ctrl || e.meta) && /^[zyZY]$/.test(e.key)) { core.addCue("undo"); s.lastAt = t; s.paused = false; return; }
      if (e.key.length === 1 && !e.ctrl && !e.meta && !e.alt) {
        if (!c.len && s.longest) s.typed = s.longest = 0;   // the page emptied it, as after sending: a new draft starts
        s.typed++; s.lastAt = t; s.paused = false;
      }
    }));
    offs.push(page.on("input", (e) => {
      const el = e.target;
      const c = el && page.control(el);
      if (!c || page.isIgnored(el)) return;
      markDirty(el);
      if (c.type !== "text") return;
      const s = fieldState(el);
      if (c.len) { s.longest = Math.max(s.longest, c.len); return; }
      if (c.draft !== false && s.longest >= o.draftMin && s.typed >= o.draftMin) {      // at once or letter by letter
        core.record("edited", { label: c.label, detail: ph("erasedDraft", { label: c.label }) });
        core.addCue("erased");
      }
      s.longest = 0;
    }));
    offs.push(page.on("submit", (e) => {
      const form = e.target && page.formOf(e.target);
      if (form) dirty.delete(form);
    }));
    offs.push(page.on("focusout", (e) => {
      const s = e.target && fields.get(e.target);
      if (s) { s.typed = 0; s.lastAt = 0; s.paused = false; s.dels = []; }
      core.setAutopilot(false);
      core.clearCue("hesitation");          // the pause is over once the field is left
    }));
  }
  if (o.pointer) {
    offs.push(page.on("pointermove", (e) => {
      notePointer(e);
      if (!e.hover) { rest = null; return; }  // a finger on the glass sends no rest signal: nothing is inferred
      const t = now();
      if (t - lastMove < 50) return;
      lastMove = t;
      const h = e.target && !page.isIgnored(e.target) ? page.hoverTarget(e.target) : null;
      if (!h) { rest = null; return; }
      if (page.actionTarget(e.target)?.nav) { rest = null; return; }   // a pointer resting on a tab it just clicked is not weighing anything
      const key = h.label + "\u0000" + (h.context || "");
      if (!rest || rest.key !== key) rest = { key, label: h.label, context: h.context, since: t, done: false };
    }));
    offs.push(page.on("pointerleave", () => { rest = null; }));   // pointer left the window: no rest
  }

  if (o.counters) {                                        // raw input, counted only: never turned into points
    offs.push(page.on("pointermove", (e) => { notePointer(e); core.bump("pointer"); }));
    offs.push(page.on("pointerdown", (e) => { notePointer(e); core.bump("click"); }));
    offs.push(page.on("wheel", () => core.bump("scroll")), page.on("scroll", () => core.bump("scroll")));
    offs.push(page.on("keydown", (e) => {
      // keys are typed into a field; space-to-scroll is not typing, and a field that is never read
      // (password, payment, opted out) is not counted either: a key count is a length
      if (!e.target || page.isIgnored(e.target) || page.control(e.target)?.type !== "text") return;
      if (e.key === "Backspace" || e.key === "Delete") core.bump("delete");
      else if (e.key.length === 1 || e.key === "Enter") core.bump("key");
    }));
  }

  let lastTick = now();
  function tick() {
    const t = now();
    const dt = Math.min(1000, t - lastTick);
    lastTick = t;
    const onScreen = page.isVisible();
    core.setVisible(onScreen);
    if (o.reading && onScreen) for (const st of sections.values()) {      // a hidden tab is not reading
      if (st.visible) {
        st.awayMs = 0;
        st.visMs += dt;
        if (!st.read && st.visMs >= o.readMs) {
          st.read = true;
          core.record(st.again ? "reread" : "read", { label: st.label, context: st.context });
          if (st.again) core.addCue("revisit");
          st.again = false;
        }
      } else if (st.read) {
        st.awayMs += dt;
        if (st.awayMs >= o.revisitMs) { st.read = false; st.visMs = 0; st.awayMs = 0; st.again = true; }
      }
    }
    if (o.edits) {
      const el = page.activeField();
      const c = el && !page.isIgnored(el) ? page.control(el) : null;
      const s = c && c.type === "text" ? fields.get(el) : null;
      if (s && s.lastAt && t - s.lastAt < o.pauseMs) core.setAutopilot(true);   // steady typing: leave them alone
      else {
        core.setAutopilot(false);
        if (s && s.typed >= o.minTyped && !s.paused) { s.paused = true; core.addCue("hesitation"); }
      }
    }
    if (o.pointer && rest && !rest.done && t - rest.since >= o.dwellMs) {
      rest.done = true;
      if (clicked && clicked.key === rest.key && t - clicked.at < 2000) return;
      if (!looked.has(rest.key)) { looked.add(rest.key); core.record("considered", { label: rest.label, context: rest.context }); }
    }
  }
  offs.push(page.every(o.tickMs, tick));
  onRoute();

  return {
    stop() {
      for (const off of offs.splice(0)) off();
      for (const h of [...timers]) drop(h);
      for (const st of sections.values()) st.off();
      sections.clear();
    },
    rescan: scan,
    visit,
  };
}
