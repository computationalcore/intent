/* intent — browser entry point.
 *
 *   import intent from "@jbvsmo/intent";
 *   const ip = intent({ pointer: true });
 *   ip.on("cue", () => { if (ip.shouldSuggest()) show(model(ip.prompt())); });
 *   const s = ip.propose({ id: "annual", label: "Switch to annual billing" });
 *   howPicked.onclick = () => { howPicked.textContent = ip.explain(s); };
 *
 * Also exported as createImplicitPrompt / createIntent. In Node (no DOM) use createCore()
 * and feed it record() calls yourself.
 */
import { createCore } from "./core.js";
import { createCollectors, DEFAULTS as COLLECTOR_DEFAULTS } from "./collectors.js";
import { createPage } from "./page.js";

export * from "./core.js";
export { createCollectors, COLLECTOR_DEFAULTS };
export { createImplicitPrompt as createIntent };
export { createPage, SEL } from "./page.js";
export default createImplicitPrompt;

/**
 * One instance per tab. Options: every core option (windowMs, maxPoints, budgetChars,
 * phrases, ...) plus `collectors: { navigation, controls, reading, edits, pointer, ... }`
 * and `start: false` to attach listeners later with start().
 */
export function createImplicitPrompt(options = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("intent: create a browser instance, not in Node; use createCore() here.");
  }
  const { start = true, collectors = {}, ...rest } = options;
  const page = rest.page || createPage(window, document);
  // collector options may sit at the top level (pointer: true) or under `collectors: { ... }`
  const coreOptions = {}, collectorOptions = { ...collectors };
  for (const [k, v] of Object.entries(rest)) {
    if (k !== "page" && Object.hasOwn(COLLECTOR_DEFAULTS, k) && !Object.hasOwn(collectorOptions, k)) collectorOptions[k] = v;
    else coreOptions[k] = v;
  }
  const core = createCore({ ...coreOptions, now: () => page.now() });
  let running = null;

  const api = {
    ...core,
    start() { running ??= createCollectors(core, page, collectorOptions); return api; },
    stop() { running?.stop(); running = null; return api; },
    /** The view that is open when the page loads (a tab selected by default): a later click on it
     *  then counts as going back. Call it once after start(), and whenever your code switches views. */
    visit(label, context) { running?.visit(label, context); return api; },
    /** Forget everything and let go of the page. */
    destroy() { api.stop(); page.destroy?.(); core.clear(false); },
    get collecting() { return !!running; },
  };
  if (start) api.start();
  return api;
}
