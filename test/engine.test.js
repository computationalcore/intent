import { test } from "node:test";
import assert from "node:assert/strict";
import { localDecide, modelDecide } from "../demo/engine.js";

/* The demo's engine: which local reading comes first, and what the page asks a model. */

const product = {
  tier: () => "Pro", period: () => "monthly", tiers: () => ["Starter", "Pro", "Team"],
  settled: () => false, consumed: () => false, offered: () => false, tfa: () => false, autoRenew: () => true,
};
const pt = (id, kind, label, extra = {}) => ({ id, kind, label, ...extra });

test("localDecide: a reading never offered comes before one already put on the table and left unanswered; otherwise the engine's order; the rest are the alternatives", () => {
  const pts = [pt("p1", "navigated", "Plan", { context: "Account" }), pt("p2", "changed", "Plan tier", { detail: "chose Pro" }), pt("p3", "revisited", "Plan", { context: "Account" }), pt("p4", "read", "Refunds", { context: "Help" })];
  const patterns = [{ kind: "reconsidering", label: "Plan", support: ["p1", "p2", "p3"] }];
  assert.equal(localDecide({ points: pts, patterns }, product).reading, "weighing Pro monthly against annual", "never offered: the engine's order (the comparison comes before the refund)");
  const replaced = localDecide({ points: pts, patterns }, { ...product, offered: (id) => id === "reading:compare" });   // a model's reading took that moment
  assert.equal(replaced.reading, "trying to get a refund", "one never offered comes first");
  assert.equal(replaced.others[0].reading, "weighing Pro monthly against annual", "and the replaced reading is the alternative, not gone");
  const gone = localDecide({ points: pts, patterns }, { ...product, offered: (id) => id === "reading:compare", settled: (id) => id === "reading:refund" });
  assert.equal(gone.reading, "weighing Pro monthly against annual", "a reading answered before never comes back");
  assert.deepEqual(localDecide({ points: pts.slice(0, 3), patterns }, product).others, [], "alone, there are no alternatives");
  const bare = { ...product, offered: undefined };
  assert.equal(localDecide({ points: pts, patterns }, bare).reading, "weighing Pro monthly against annual", "without the hook, the engine's order");
});

test("modelDecide: a reasoning model is asked not to think only when told (z.ai in the base, or noThinking for a proxy in front of it); always streamed", async () => {
  const bodies = [];
  const fake = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"reading":"weighing Pro monthly against annual","confidence":"low","step":null,"ask":null}' } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const pkt = { points: [], patterns: [] }, cfg = { model: "m", key: "k" };
  for (const base of ["http://127.0.0.1:8769/v1", "http://127.0.0.1:8769/v1", "https://api.z.ai/api/coding/paas/v4", "https://open.bigmodel.cn/api/paas/v4", "https://api.openai.com/v1"]) {
    await modelDecide(pkt, "story", { ...cfg, base, ...(base.endsWith(":8769/v1") && bodies.length === 1 ? { noThinking: true } : {}) }, fake);
  }
  assert.deepEqual(bodies.map((b) => b.thinking?.type ?? null), [null, "disabled", "disabled", "disabled", null]);
  assert.ok(bodies.every((b) => b.stream === true), "asked streamed");
  const plain = await modelDecide(pkt, "story", { ...cfg, base: "http://x/v1", stream: false }, fake);
  assert.equal(bodies.at(-1).stream, false, "stream: false is honoured");
  assert.equal(plain.reading, "weighing Pro monthly against annual");
});
