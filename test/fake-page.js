/* A fake page for the collector tests: controllable clock, manual events, no DOM. */

let n = 0;
export const el = (name) => ({ name: name || "el" + ++n });

export const ctl = (target, props) => ({ el: target, type: "text", label: "Field", value: null, context: null, len: 0, filled: false, ...props });

export class FakePage {
  constructor() {
    this.handlers = new Map();
    this.routeFns = new Set();
    this.timers = new Map();
    this.t = 0;
    this.ids = 0;
    this.currentRoute = "Home";
    this.visible = true;
    this.hint = "desktop";
    this.active = null;
    this.ignored = new Set();
    this.actions = new Map();
    this.controls = new Map();
    this.forms = new Map();
    this.formLabels = new Map();
    this.sel = null;
    this.sectionList = [];
    this.sectionLabels = new Map();
    this.hovers = new Map();
    this.observers = new Map();
    this.interval = null;
  }

  now() { return this.t; }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }
  onRoute(fn) { this.routeFns.add(fn); return () => this.routeFns.delete(fn); }
  every(ms, fn) { this.interval = { ms, fn }; return () => { this.interval = null; }; }
  soon(fn, ms) { const id = ++this.ids; this.timers.set(id, { fn, at: this.t + ms }); return id; }
  cancel(h) { this.timers.delete(h); }

  /** Move the clock forward, firing timers and interval ticks in order. */
  advance(ms) {
    const end = this.t + ms;
    for (;;) {
      const timer = [...this.timers].map(([id, x]) => ({ id, ...x })).filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      const next = this.interval ? this.t - (this.t % this.interval.ms) + this.interval.ms : Infinity;
      const at = Math.min(timer ? timer.at : Infinity, next);
      if (at > end) break;
      this.t = at;
      if (timer && timer.at <= at) { this.timers.delete(timer.id); timer.fn(); }
      if (this.interval && next <= at) this.interval.fn();
    }
    this.t = end;
  }

  fire(type, props = {}) { for (const fn of this.handlers.get(type) || []) fn({ type, ...props }); }
  go(route) { this.currentRoute = route; for (const fn of this.routeFns) fn(); }
  click(target, extra = {}) { this.fire("click", { target, ...extra }); }
  key(target, key, extra = {}) { this.fire("keydown", { target, key, ...extra }); }
  input(target) { this.fire("input", { target }); }
  change(target) { this.fire("change", { target }); }

  isIgnored(target) { return this.ignored.has(target); }
  actionTarget(target) { return this.actions.get(target) || null; }
  control(target) { return this.controls.get(target) || null; }
  formOf(target) { return this.forms.get(target) || null; }
  formLabel(form) { return this.formLabels.get(form) || ""; }
  route() { return this.currentRoute; }
  selection() { return this.sel; }
  sectionLabel(target) { return this.sectionLabels.get(target) || null; }
  sections() { return this.sectionList; }
  observe(target, fn) { this.observers.set(target, fn); return () => this.observers.delete(target); }
  show(target, visible) { this.observers.get(target)?.(visible); }
  hoverTarget(target) { return this.hovers.get(target) || null; }
  activeField() { return this.active; }
  isVisible() { return this.visible; }
  platformHint() { return this.hint; }
}
