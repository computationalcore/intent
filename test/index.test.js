import { test } from "node:test";
import assert from "node:assert/strict";
import * as sdk from "../src/index.js";
import { FakePage, el } from "./fake-page.js";

test("entry point: the public surface (default export = intent), and a clear error outside a browser", () => {
  assert.deepEqual(Object.keys(sdk).sort(), [
    "CUES", "DEFAULTS", "KINDS", "KIND_DEFS", "PHRASES", "REASONS", "VERSION", "WEIGHT", "COLLECTOR_DEFAULTS", "SEL", "default", "sanitizeProposal",
    "createCollectors", "createCore", "createImplicitPrompt", "createIntent", "createPage", "formatPrompt",
  ].sort());
  assert.equal(sdk.VERSION, 1);
  assert.throws(() => sdk.createImplicitPrompt(), /use createCore\(\) here/);
  assert.equal(sdk.default, sdk.createImplicitPrompt);
  assert.equal(sdk.createIntent, sdk.createImplicitPrompt);
  assert.equal(typeof sdk.formatPrompt({ points: [], resolved: [] }), "string");
});

test("browser instance: visit() declares the view open at load, so a later click on it counts as going back", () => {
  // the factory insists on a browser; the page itself is the fake from the collector tests
  globalThis.window = {}; globalThis.document = {};
  try {
    const page = new FakePage();
    const tab = el();
    page.actions.set(tab, { label: "Plan", nav: "tab", context: "Account" });
    const ip = sdk.createImplicitPrompt({ page });
    assert.deepEqual(ip.packet().points.map((p) => [p.kind, p.label, p.context ?? null]), [["navigated", "Home", null]]);
    ip.visit("Plan", "Account");                       // the tab that is selected by default
    ip.visit("Billing", "Account");                    // the product switched views itself
    assert.deepEqual(ip.packet().points.map((p) => [p.kind, p.label]), [["navigated", "Home"], ["navigated", "Plan"], ["navigated", "Billing"]]);
    page.click(tab);                                   // the user comes back to Plan: a revisit, with its cue
    assert.deepEqual(ip.packet().points.slice(-1).map((p) => [p.kind, p.label, p.context]), [["revisited", "Plan", "Account"]]);
    assert.deepEqual(ip.readiness().cues, ["backtrack"]);
    ip.visit();                                        // nothing named: nothing recorded
    assert.equal(ip.packet().points.length, 4);
    ip.stop();
    ip.visit("Help", "Account");                       // not collecting: a no-op, not an error
    assert.equal(ip.packet().points.length, 4);
    ip.destroy();
  } finally {
    delete globalThis.window; delete globalThis.document;
  }
});
