import { test } from "node:test";
import assert from "node:assert/strict";
import * as sdk from "../src/index.js";

test("entry point: the public surface (default export = intent), and a clear error outside a browser", () => {
  assert.deepEqual(Object.keys(sdk).sort(), [
    "CUES", "DEFAULTS", "KINDS", "KIND_DEFS", "PHRASES", "VERSION", "WEIGHT", "COLLECTOR_DEFAULTS", "SEL", "default",
    "createCollectors", "createCore", "createImplicitPrompt", "createIntent", "createPage", "formatPrompt",
  ].sort());
  assert.equal(sdk.VERSION, 1);
  assert.throws(() => sdk.createImplicitPrompt(), /use createCore\(\) here/);
  assert.equal(sdk.default, sdk.createImplicitPrompt);
  assert.equal(sdk.createIntent, sdk.createImplicitPrompt);
  assert.equal(typeof sdk.formatPrompt({ points: [], resolved: [] }), "string");
});
