/* Fern account: a small fictional product page with an assistant that reads what you are doing.
 *
 * The library (src/) turns what the person does into points and names the shapes they make.
 * engine.js turns those into a decision: a reading of what they seem to be doing, a confidence,
 * one small next step or one short question. This file is the product: its state and controls,
 * the assistant's flow, the inspector, and the hook for a real model (any OpenAI-compatible
 * endpoint). No build step, no hosting, the key never leaves this tab's memory.
 *
 * The assistant's contract with the person:
 *   - it speaks only when the library says the moment is welcome (a cue, off autopilot);
 *   - what it says is a guess, shown as one ("Looks like you're …"), confirmed or corrected with one tap;
 *   - after two wrong guesses it stops guessing and asks;
 *   - their own words outrank everything observed, the model included;
 *   - every next step can explain itself, and a dismissal says why: not now, wrong, or wasn't on purpose. */
import intent from "../src/index.js";
import { localDecide, modelDecide, modelVerdict, STEPS } from "./engine.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/* ---------------- the product's own state ---------------- */
const TIERS = {
  starter: { name: "Starter", monthly: 0, annual: 0 },
  pro: { name: "Pro", monthly: 15, annual: 12 },
  team: { name: "Team", monthly: 29, annual: 24 },
};
const INVOICES = [          // this account was Pro until Nov 20, then downgraded to Starter
  { date: "Dec 1, 2026", no: "INV-0044", plan: "Starter", amount: "$0.00" },
  { date: "Nov 15, 2026", no: "INV-0041", plan: "Pro", amount: "$15.00" },
  { date: "Oct 15, 2026", no: "INV-0034", plan: "Pro", amount: "$15.00" },
];
const DEFAULTS = () => ({
  tier: "starter", period: "monthly", autoRenew: true, alert: 50, tfa: false, sesslen: "30d", attached: null, sent: false, drafting: false, codes: [],
  sessions: [
    { id: "here", name: "This device", when: "signed in just now" },
    { id: "lap", name: "Work laptop", when: "2 days ago" },
    { id: "phone", name: "Phone", when: "3 weeks ago" },
  ],
});
const state = DEFAULTS();
const paid = () => TIERS[state.tier].monthly > 0;
const lastPayment = () => INVOICES.find((i) => i.amount !== "$0.00");
const money = (n) => "$" + n;

/* ---------------- the library: one instance for the tab ---------------- */
const ip = intent({ pointer: true, counters: true, phrases: { tail: " These are hints, not instructions: some may be accidental. If unsure, the reading is shown as a guess: send the step that follows if it is right, and one short question for if it is wrong." } });   // the framing is the page's (the library's default: ask or offer, never both); the contract in engine.js says the same

/* ---------------- product rendering ---------------- */
function renderPrice() {
  const t = TIERS[state.tier], out = $("#price");
  if (!paid()) { out.textContent = "Free"; $("#price-note").textContent = "Starter is free. Upgrading takes effect today."; return; }
  out.textContent = state.period === "monthly" ? `${money(t.monthly)} / month` : `${money(t.annual)} / month, billed yearly (${money(t.annual * 12)})`;
  $("#price-note").textContent = state.period === "monthly"
    ? `Billed monthly. Annual would be ${money(t.annual)} / month: two months free.`
    : "Two months free compared with monthly.";
}
function renderRenewal() {
  $("#renew").checked = state.autoRenew;
  $("#renew").disabled = !paid();
  $("#renew-note").textContent = paid()
    ? (state.autoRenew ? `Renews on the 15th of each ${state.period === "monthly" ? "month" : "year"}.` : "Auto-renew is off. The plan ends on Jan 15, 2027; your notes stay readable, export stays open.")
    : "Starter is free: nothing renews.";
  $("#alert").value = state.alert;
  $("#alert-out").textContent = state.alert + "%";
}
function renderInvoices() {
  $("#invoices").innerHTML = INVOICES.map((i) => `<tr><td>${i.date}</td><td>${i.no}</td><td>${i.plan}</td><td>${i.amount}</td><td><button class="btn" data-invoice="${i.no}">Download</button></td></tr>`).join("");
  for (const b of $$("[data-invoice]")) b.onclick = () => save(invoiceText(b.dataset.invoice), b.dataset.invoice + ".txt");
}
function renderSessions() {
  $("#sessions").innerHTML = state.sessions.map((s) => `<div class="session"><span>${s.name}</span><span class="when">${s.when}</span>${s.id === "here" ? "" : `<button class="btn" data-signout="${s.id}">Sign out</button>`}</div>`).join("");
  for (const b of $$("[data-signout]")) b.onclick = () => { state.sessions = state.sessions.filter((s) => s.id !== b.dataset.signout); renderSessions(); toast("Session signed out"); };
}
function renderTfa() {
  $("#tfa").checked = state.tfa;
  const codes = $("#codes");
  codes.hidden = !state.tfa;
  codes.innerHTML = state.tfa ? state.codes.map((c) => `<code>${c}</code>`).join("") : "";
  $("#tfa-note").textContent = state.tfa ? "On. Each backup code works once; print them." : "Off. Turn it on to get backup codes.";
}
function renderTier() { for (const r of $$("input[name=tier]")) r.checked = r.value === state.tier; $("#period").value = state.period; }
function renderAlert() { $("#alert-out").textContent = state.alert + "%"; }
function renderAttached() {
  const a = $("#attached");
  a.hidden = !state.attached;
  if (state.attached) a.innerHTML = "Attached to your question, in plain words: <code>you " + state.attached.join("; ") + "</code>";
}
function renderAll() { renderTier(); renderPrice(); renderRenewal(); renderInvoices(); renderSessions(); renderTfa(); renderAlert(); renderAttached(); $("#sent").hidden = !state.sent; }

const invoiceText = (no) => { const i = INVOICES.find((x) => x.no === no); return `Fern\n${i.no}\n${i.date}\nPlan ${i.plan}\nPaid ${i.amount}\nThank you.\n`; };
const invoicesText = () => "Fern, all invoices\n\n" + INVOICES.map((i) => `${i.no}  ${i.date}  ${i.plan}  ${i.amount}`).join("\n") + "\n";
const accountJson = () => JSON.stringify({ product: "Fern", exported: new Date().toISOString().slice(0, 10), plan: TIERS[state.tier].name, period: state.period, autoRenew: state.autoRenew, usageAlert: state.alert + "%", twoFactor: state.tfa, sessionLength: state.sesslen, sessions: state.sessions.map((s) => s.name), notes: "(your notes would be here)" }, null, 2) + "\n";

/* Downloads and toasts. The tests replace save() and fetch() so headless Chrome never downloads or leaves the box. */
const hooks = { save: null, fetch: null };
function save(text, name, type = "text/plain") {
  if (hooks.save) return hooks.save(text, name, type);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); }
function spotlight(el) { el.classList.add("spotlight"); el.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(() => el.classList.remove("spotlight"), 2600); }

/* ---------------- tabs ---------------- */
const TABS = ["plan", "billing", "security", "help"];
function showTab(name, focus = false) {
  for (const t of TABS) {
    $("#tab-" + t).setAttribute("aria-selected", String(t === name));
    $("#tab-" + t).tabIndex = t === name ? 0 : -1;
    $("#panel-" + t).hidden = t !== name;
  }
  if (focus) $("#tab-" + name).focus();                     // keyboard focus follows a programmatic switch, to the tab itself
}
for (const b of $$("#account-tabs [role=tab]")) {          // the product's tabs only: the inspector has its own
  b.addEventListener("click", () => showTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(b.dataset.tab), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = TABS[(i + d + TABS.length) % TABS.length];
    showTab(next); $("#tab-" + next).focus();
  });
}

/* ---------------- controls ---------------- */
for (const r of $$("input[name=tier]")) r.addEventListener("change", () => { state.tier = r.value; renderPrice(); renderRenewal(); });
$("#period").addEventListener("change", (e) => { state.period = e.target.value; renderPrice(); renderRenewal(); });
let lastOff = null;                                   // the point "turned Auto-renew off": an undone change leaves the story
$("#renew").addEventListener("change", (e) => {
  state.autoRenew = e.target.checked;
  if (state.autoRenew && lastOff) { ip.retract(lastOff.id); lastOff = null; }
  renderRenewal();
});
$("#alert").addEventListener("input", (e) => { state.alert = +e.target.value; renderAlert(); });
$("#tfa").addEventListener("change", (e) => {
  state.tfa = e.target.checked;
  if (state.tfa) state.codes = Array.from({ length: 3 }, () => crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase());
  renderTfa();
});
$("#sesslen").addEventListener("change", (e) => { state.sesslen = e.target.value; });
$("#signout-all").addEventListener("click", () => { state.sessions = state.sessions.filter((s) => s.id === "here"); renderSessions(); toast("Signed out everywhere else"); });
$("#update-card").addEventListener("click", () => $("#card-number").focus());
$("#invoices-all").addEventListener("click", () => save(invoicesText(), "fern-invoices.txt"));
$("#export").addEventListener("click", () => { save(accountJson(), "fern-account.json", "application/json"); toast("Account data exported"); });
$("#q").addEventListener("input", (e) => { state.drafting = e.target.value.trim() !== ""; });
$("#support").addEventListener("submit", (e) => {
  e.preventDefault();
  state.sent = true; state.drafting = false;
  $("#sent").textContent = state.attached ? "Sent. We reply within one working day, with what you already looked at attached." : "Sent. We reply within one working day.";
  $("#sent").hidden = false;
});

/* ---------------- what a step does ---------------- */
const ACT = {
  compare() {
    const t = TIERS[state.tier];
    $("#compare-rows").innerHTML = `<tr><th></th><th>Monthly</th><th>Annual</th></tr>
      <tr><th>Per month</th><td>${money(t.monthly)}</td><td>${money(t.annual)}</td></tr>
      <tr><th>Per year</th><td>${money(t.monthly * 12)}</td><td>${money(t.annual * 12)}</td></tr>`;
    $("#compare-note").textContent = `Annual is ${money((t.monthly - t.annual) * 12)} less over a year, paid up front. Downgrade any time: the unused months are refunded.`;
    $("#compare").showModal();
  },
  refund() { openRefund(); },
  tfa() { showTab("security", true); spotlight(state.tfa ? $("#codes") : $("#tfa-row")); if (!state.tfa) $("#tfa").focus(); },
  attach(s) { state.attached = ip.auditTrail(s).points.map((x) => x.text); renderAttached(); toast("Attached: support sees what you looked at, nothing you typed"); showTab("help"); spotlight($("#support")); },
  export() { save(accountJson(), "fern-account.json", "application/json"); toast("Account data exported"); },
  invoices() { save(invoicesText(), "fern-invoices.txt"); toast("Invoices downloaded"); },
  plans() { showTab("plan", true); spotlight($("#panel-plan table")); },
  none() {},
};
$("#compare-keep").addEventListener("click", () => $("#compare").close());
$("#compare-switch").addEventListener("click", () => { state.period = "annual"; renderTier(); renderPrice(); renderRenewal(); $("#compare").close(); toast("Switched to annual billing"); });
function openRefund() {
  const last = lastPayment(), t = TIERS[state.tier];
  $("#refund-fields").innerHTML = `<dt>Plan</dt><dd>${t.name}, ${state.period === "monthly" ? "billed monthly" : "billed yearly"}</dd><dt>Last payment</dt><dd>${last.date}, ${last.no}, ${last.amount}</dd><dt>To</dt><dd>the original card</dd>`;
  $("#refund").showModal();
}
$("#refund-cancel").addEventListener("click", () => $("#refund").close());
$("#refund-send").addEventListener("click", () => { $("#refund").close(); toast("Refund request sent for " + lastPayment().no); });

/* ---------------- the assistant ---------------- */
const settled = new Set();                              // ids the person already answered
const ui = { phase: "quiet", decision: null, readingS: null, stepS: null, others: [], wrongStreak: 0, cooldown: false, typing: false, answered: false };   // answered: the person closed this moment (confirmed, dismissed, spoke); a late model reading stays out
const model = { base: "", model: "", key: "", use: false, error: null, calls: 0, exchange: null, busy: false, lastAt: 0, until: 0 };
let offerSeq = 0;                                       // readings without a stable id (their words, a model's) get a fresh one each time
const consumed = new Set();                           // stated points already acted on (a statement is read once)
const offered = new Set();                            // the engine's named readings already put on the table, answered or not: one never offered comes first
const product = { tier: () => TIERS[state.tier].name, tiers: () => Object.values(TIERS).map((t) => t.name), period: () => state.period, tfa: () => state.tfa, autoRenew: () => state.autoRenew, settled: (id) => settled.has(id), consumed: (id) => consumed.has(id), offered: (id) => offered.has(id) };
model.product = product;                             // a model's step is the product's (productStep): its state decides the words
/** The person confirmed a reading: their word now, and not a new request. */
function confirm(s) { const p = ip.record("stated", { label: s.label }); if (p) consumed.add(p.id); return p; }
const isLive = (s) => s && !settled.has(s.id);
/** What is on the table leaves without an answer (the model replaced it, the person moved on): never a dismissal in the story, and the next Escape reaches only what is really there. */
function offTable() { for (const s of [ui.stepS, ui.readingS]) if (isLive(s)) ip.withdraw(s); ui.stepS = null; ui.readingS = null; }

const MODEL = { minGapMs: 3000, backoffMs: 30000, waitMs: 45000 };   // one call at a time, never a burst, a rest after a failure, never a long wait
/** The local reading, at once. */
function decideLocal() { return localDecide(ip.packet(), product); }
/** The model's reading, whenever it lands: a slow endpoint must not hold the moment hostage. */
let decideSeq = 0;                                       // the current moment: every cue and every statement starts one
let callSeq = 0;                                        // the moment the last model call was made for: an answer lands unless a NEWER CALL was made (a newer moment that got no call, the line being busy, does not cancel it)
async function decideModel(seq) {
  const pkt = ip.packet(), narrative = ip.narrative();
  if (!(model.use && model.base && model.model) || model.busy || Date.now() < model.until) return null;   // one call at a time; a rest after a failure (the rest is an absolute time: compared with the clock, not with the time since the last call)
  model.busy = true; model.lastAt = Date.now(); model.calls++; callSeq = seq;
  renderInspector();
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), MODEL.waitMs);
  const t0 = Date.now();
  const fetchTimed = (u, init) => fetch(u, { ...init, signal: ctl.signal });
  try {
    const d = await modelDecide(pkt, narrative, model, hooks.fetch || fetchTimed);
    clearTimeout(timer);
    model.error = null; model.exchange = { request: d.request, response: d.raw, ms: Date.now() - t0 };
    return d;
  } catch (err) {
    clearTimeout(timer);
    model.error = String(err.message || err); model.exchange = { error: model.error };
    model.until = Date.now() + MODEL.backoffMs;   // the endpoint said no, or was too slow: local engine meanwhile
    return null;
  } finally { model.busy = false; renderInspector(); }
}
/** Replace what is on the table with the model's reading, while the moment is still open: a card up and unanswered,
 *  the engine's own question when it had nothing, or nothing at all yet (the engine had no reading: the model's opens the moment).
 *  When the engine has nothing, every point under the same live cue opens a newer moment, and a newer moment gets no call
 *  while the line is busy: the answer in flight is for that cue all the same, so it lands (measured 2026-12-19: before this
 *  rule, 3 of 3 such moments showed nothing at all).
 *  Never their own words: a statement keeps its reading (engine.modelVerdict). */
function applyModel(d, seq) {
  if (!d || seq !== callSeq || ui.answered) return;     // a newer call was made, or the person answered: this answer is late
  const local = ui.decision, live = isLive(ui.readingS);
  const asked = ui.phase === "ask" && local && !local.reading;   // the engine had nothing and asked: its question steps aside
  if (!live && !asked && ui.phase !== "quiet") return;          // a list of maybes or an open line: the person is mid-answer
  if (!d.reading) { ui.decision = { ...(local || {}), ask: (local && local.ask) || d.ask || null, modelSays: d.ask ? "asks: " + d.ask : "nothing" }; renderInspector(); return; }   // no reading to offer (or one the person settled before): what is on the table stays; the model's question is kept for when the assistant asks
  const verdict = live ? modelVerdict(local, d) : "revise";
  if (verdict === "agree") { ui.decision = { ...local, modelAgreed: true }; renderInspector(); return; }
  if (verdict === "keep") { ui.decision = { ...local, ask: local.ask || d.ask || null, modelSays: "kept out: " + (local.stated ? "their words are on the table" : "the page is surer") + " (it read: " + d.reading + (d.ask ? "; asked: " + d.ask : "") + ")" }; renderInspector(); return; }   // the model's question is kept for when the assistant asks
  if (verdict === "step") { ui.decision = { ...local, step: d.step, modelSays: "added a step to their words" }; showStep(d.step); return; }   // the step is the model's; the reading stays theirs
  const had = live && local ? { id: local.id, reading: local.reading, step: local.step && local.step.label } : null;
  offTable();                                                                  // the local reading and step it replaces were never answered
  ui.decision = { ...d, revised: true, local: had };
  ui.readingS = ip.propose({ id: "reading:model" + (++offerSeq), label: d.reading, basedOn: d.basedOn || [] });
  if (!ui.readingS) return;
  ui.stepS = null; askedLoop = false;
  if (d.confidence !== "low" && d.step) showStep(d.step);
  else if (d.confidence === "low" && !d.step && d.ask) askInstead(d.ask);   // unsure, nothing to offer and a question: the page asks it (a guess with nothing to follow a yes is a dead end; before, the question stayed in the inspector and a vague reading was the guess)
  else { ui.phase = "reading"; renderAssistant(); }
  renderInspector();
}

function quiet() { ui.answered = true; offTable(); ui.phase = "quiet"; $("#card").hidden = true; setWhy(false); renderAssistant(); }
/** The fallback: the person wants to say it themselves. Proposals on the table are left unanswered, not rejected. */
function clarify(focus = true) { ui.phase = "clarify"; setWhy(false); renderAssistant(); if (focus) $("#say-input").focus(); }
let askedLoop = false;                                  // "not finding it?" is asked once per circle, and a reading outranks it
const modelAsk = () => { const a = ui.decision && ui.decision.ask; return typeof a === "string" && a.trim() ? a : undefined; };   // the question the model asked for this moment (kept by applyModel), when there is one
function askInstead(text) {
  ui.phase = "ask"; offTable();
  if (text === undefined) askedLoop = false;
  $("#ask").textContent = text || "Not reading this right. What do you need?";
  renderAssistant();
  $("#say-input").focus();
}
function offer(d) {
  if (!d) return;
  if (!d.reading) { ui.decision = d; ui.others = []; if (d.ask && !askedLoop) { askedLoop = true; askInstead(d.ask); } return; }   // the engine's own decision, even with nothing to offer
  askedLoop = false;
  ui.decision = d; ui.others = d.others || [];
  const fresh = !d.id || d.stated || d.source === "model";   // not one of the engine's named readings: never "answered before"
  ui.readingS = ip.propose({ id: d.id && !fresh ? "reading:" + d.id : "reading:" + (++offerSeq), label: d.reading, basedOn: d.basedOn || [] });
  if (!ui.readingS) return;                              // this reading was answered before: never again
  if (d.id && !fresh) offered.add("reading:" + d.id);
  ui.phase = d.confidence === "low" ? "reading" : "step";
  ui.stepS = null;
  if (ui.phase === "step" && d.step) showStep(d.step);
  renderAssistant(); renderInspector();
}
function showStep(step) {
  const d = ui.decision, fresh = !d || !d.id || d.stated || d.source === "model";
  ui.stepS = step ? ip.propose({ id: step.id || "step:" + (fresh ? ++offerSeq : d.id), label: step.label, basedOn: step.basedOn || [] }) : null;
  ui.phase = "step";
  setWhy(false);
  renderAssistant(); renderInspector();
}
let gotIt = 0;                                           // a bare acknowledgement leaves on its own
function renderAssistant() {
  const card = $("#card"), say = $("#say");
  card.hidden = ui.phase === "quiet";
  clearTimeout(gotIt);
  const bare = ui.phase === "step" && !ui.stepS;
  if (bare) gotIt = setTimeout(() => { if (ui.phase === "step" && !ui.stepS) quiet(); }, 3200);
  $("#close-top").hidden = ui.phase === "quiet" || bare;
  $("#assistant").hidden = ui.phase === "quiet";           // no box on the page while the assistant has nothing to say or ask
  say.hidden = !(ui.phase === "ask" || ui.phase === "clarify" || ui.phase === "alts" && ui.typing);
  $("#clarify-row").hidden = !(ui.phase === "step" && !!ui.stepS);
  $("#ask").hidden = ui.phase !== "ask";
  $("#yesno").hidden = ui.phase !== "reading";
  $("#step").hidden = ui.phase !== "step" || !ui.stepS;
  $("#alts").hidden = ui.phase !== "alts";
  $("#reasons").hidden = ui.phase !== "reasons";
  const reading = $("#reading");
  reading.hidden = !ui.readingS || ui.phase === "alts";
  if (ui.readingS) {
    reading.textContent = ui.readingS.label + (ui.phase === "step" && !ui.stepS ? ". Got it." : ".");
    reading.classList.toggle("stated", !!(ui.decision && ui.decision.stated));
  }
  if (ui.stepS) $("#doit").textContent = ui.stepS.label;
  if (ui.phase === "alts") $("#alt-chips").innerHTML = ui.others.map((o, i) => `<button class="chip" data-alt="${i}">${o.reading}</button>`).join("");
}
function setWhy(open) { $("#why").setAttribute("aria-expanded", String(open)); $("#trail").hidden = !open; if (!open) $("#trail").textContent = ""; else if (ui.stepS) $("#trail").textContent = ip.explain(ui.stepS); }

function onCue(type) {
  // a question on the table yields to whatever reading the next cue produces; after two wrong guesses it does not
  if ((ui.phase !== "quiet" && !(ui.phase === "ask" && ui.wrongStreak < 2)) || (ui.cooldown && type !== "cue")) return;
  if (!ip.shouldSuggest()) return;
  if (ui.wrongStreak >= 2) return askInstead(modelAsk());
  ui.answered = false;                                     // a new moment: whatever it brings is still open
  const seq = ++decideSeq;
  offer(decideLocal());
  if (model.use && model.base && model.model) decideModel(seq).then((d) => applyModel(d, seq));
}
const renewOff = (p) => p.kind === "changed" && p.detail === "turned Auto-renew off";
ip.visit("Plan", "Account");                            // the tab open at load: coming back to it is going back
ip.on("point", (p) => { if (renewOff(p)) lastOff = p; onCue("point"); });
ip.on("cue", () => { ui.cooldown = false; onCue("cue"); });
ip.on("retract", () => { if (ui.stepS && !ui.stepS.basedOn.length) quiet(); });     // "wasn't on purpose" emptied its basis
ip.on("resolve", ({ id, outcome }) => {
  settled.add(id); ui.cooldown = true; ui.answered = true;           // the person answered this moment
  const isStep = ui.stepS && ui.stepS.id === id, isReading = ui.readingS && ui.readingS.id === id;
  const replaced = ui.decision && ui.decision.revised && ui.decision.local;   // this reading had taken the place of the engine's own
  if (isReading && replaced && replaced.id) settled.add("reading:" + replaced.id);   // the moment is answered, so that reading is too: never again in this tab
  if (isStep && outcome === "rejected" && isLive(ui.readingS)) ip.reject(ui.readingS);   // a dismissed step settles its reading too
  if (isStep && outcome === "rejected" || (isReading && ui.phase === "reading" && outcome === "rejected")) quiet();   // Esc, No, a dismissal: the card leaves
});
ip.on("clear", () => { settled.clear(); consumed.clear(); offered.clear(); ui.wrongStreak = 0; ui.cooldown = false; lastOff = null; askedLoop = false; quiet(); });

$("#yes").addEventListener("click", () => {
  const s = ui.readingS;
  if (!isLive(s) || !ui.decision) return;
  ip.accept(s);
  confirm(s);                                           // confirmed: now it is their word, and it outranks everything observed
  ui.readingS = s; ui.wrongStreak = 0;
  if (ui.decision.step) showStep(ui.decision.step); else { ui.phase = "step"; renderAssistant(); }
});
$("#no").addEventListener("click", () => {
  const s = ui.readingS;
  if (!isLive(s) || !ui.decision) return;
  ui.readingS = s;
  ip.reject(s, "wrong");
  ui.wrongStreak++;
  if (ui.wrongStreak >= 2) return askInstead(modelAsk());
  if (ui.others.length) { ui.phase = "alts"; renderAssistant(); } else askInstead(modelAsk() || "Rather what? Tell me in a few words.");
});
$("#alt-chips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-alt]");
  if (!b) return;
  const o = ui.others[+b.dataset.alt];
  const s = ip.propose({ id: "reading:" + o.id, label: o.reading, basedOn: o.basedOn || [] });
  if (!s) return;
  ip.accept(s); confirm(s); ui.wrongStreak = 0;
  ui.readingS = s;
  if (o.step) { ui.decision = { ...ui.decision, id: o.id, step: o.step }; showStep(o.step); } else { ui.phase = "step"; renderAssistant(); }
});
$("#type-it").addEventListener("click", () => { ui.typing = true; ui.phase = "alts"; renderAssistant(); $("#say-input").focus(); });   // the line, when they want it
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (ui.phase === "ask" || ui.phase === "alts" || ui.phase === "clarify")) quiet(); });   // a question, a list of maybes or an open line can be left
$("#ask-fern").addEventListener("click", () => clarify());
$("#close-top").addEventListener("click", () => {   // one ×: with a step on the table it asks why, otherwise it just closes
  if (ui.phase === "step" && isLive(ui.stepS)) { ui.phase = "reasons"; renderAssistant(); return; }
  if (isLive(ui.stepS)) ip.reject(ui.stepS); if (isLive(ui.readingS)) ip.reject(ui.readingS); quiet();
});
$("#something-else").addEventListener("click", () => clarify());
$("#say-cancel").addEventListener("click", () => quiet());
$("#doit").addEventListener("click", () => {
  if (!isLive(ui.stepS) || !ui.decision) return;
  const d = ui.decision, s = ui.stepS, r = ui.readingS;
  if (isLive(r)) { ip.accept(r); confirm(r); }          // acting on it confirms the reading
  ip.accept(s);
  quiet();
  ACT[d.step && ACTS_safe(d.step.act) ? d.step.act : "none"](s);
});
const ACTS_safe = (a) => typeof a === "string" && Object.hasOwn(ACT, a);
$("#why").addEventListener("click", () => setWhy($("#why").getAttribute("aria-expanded") !== "true"));

$("#reasons").addEventListener("click", (e) => {
  const b = e.target.closest("[data-reason]");
  if (!b) return;
  const reason = b.dataset.reason;
  if (isLive(ui.stepS)) ip.reject(ui.stepS, reason);
  if (isLive(ui.readingS)) ip.reject(ui.readingS, reason);
  if (reason === "wrong") ui.wrongStreak++;
  if (ui.wrongStreak >= 2) askInstead(modelAsk()); else quiet();
});
$("#say").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#say-input").value.trim();
  if (!text) return;
  $("#say-input").value = "";
  if (ui.phase !== "quiet") offTable();                                  // they spoke instead: what was on the table is moot, not dismissed
  const p = ip.record("stated", { label: text });
  if (p) consumed.delete(p.id);                                    // said again = said now: the library merges identical words into one point, whose first reading was consumed
  ui.wrongStreak = 0; ui.cooldown = false; ui.answered = false;
  const seq = ++decideSeq;
  const d = decideLocal();
  ui.decision = d; if (d.stated && p) consumed.add(p.id); renderInspector(); offer(d);
  if (model.use && model.base && model.model) decideModel(seq).then((m) => applyModel(m, seq));
});

/* ---------------- developer inspector ---------------- */
for (const b of $$("[data-itab]")) b.addEventListener("click", () => {
  for (const x of $$("[data-itab]")) x.setAttribute("aria-selected", String(x === b));
  for (const p of $$("[data-ipanel]")) p.hidden = p.dataset.ipanel !== b.dataset.itab;
});
$("#model-form").addEventListener("input", () => {
  model.base = $("#m-base").value.trim(); model.model = $("#m-model").value.trim(); model.key = $("#m-key").value.trim();
  model.noThinking = $("#m-nothink").checked ? true : undefined;   // ticked: never think (a proxy in front of a reasoning model); unticked: the base URL decides
});
$("#m-use").addEventListener("change", (e) => { model.use = e.target.checked; model.error = null; renderInspector(); });
$("#model-form").addEventListener("submit", (e) => e.preventDefault());
function chip(cls, text) { const s = document.createElement("span"); s.className = "chip " + cls; s.textContent = text; return s; }
function renderInspector() {
  const r = ip.readiness(), pkt = ip.packet(), st = ip.stats();
  const d = ui.decision ? { ...ui.decision, request: undefined, raw: undefined, others: ui.decision.others && ui.decision.others.map((o) => o.reading) } : null;
  const resting = model.until > Date.now() ? `, resting ${Math.ceil((model.until - Date.now()) / 1000)}s` : "";
  const last = model.exchange && model.exchange.ms ? `, last answer ${Math.round(model.exchange.ms / 1000)} s` : "";
  const tag = !model.use ? "local engine" : ui.decision && ui.decision.revised ? (ui.decision.local ? "MODEL reading (it replaced the local one)" : "MODEL reading (the local engine had nothing)") + last : ui.decision && ui.decision.modelAgreed ? "model agreed with the local reading" + last : ui.decision && ui.decision.modelSays ? `model says ${ui.decision.modelSays}` : model.error ? "ERROR: " + model.error + " (local reading shown" + resting + ")" : model.busy ? "model thinking (local reading shown meanwhile)" : "model armed";
  $("#insp-decision").textContent = tag + "\n" + JSON.stringify(d, null, 2);
  $("#insp-exchange").textContent = model.exchange ? JSON.stringify(model.exchange, null, 2) : "(no model call yet)";
  const ready = $("#insp-ready");
  ready.replaceChildren(
    chip(r.ready ? "on" : r.cues.length ? "wait" : "", r.ready ? "ready" : r.cues.length ? "busy" : "waiting: no cue"),
    ...r.cues.map((c) => chip("", "cue " + c)), chip("", "platform " + pkt.platform), chip("", "route " + pkt.route),
    chip(ui.wrongStreak ? "wait" : "", "wrong guesses " + ui.wrongStreak + "/2"),
  );
  $("#insp-trail").textContent = ui.stepS ? JSON.stringify(ip.auditTrail(ui.stepS), null, 2) : "(nothing on the table)";
  $("#insp-prompt").textContent = ip.narrative() || "(nothing to read yet)";
  $("#insp-features").textContent = JSON.stringify(ip.features(), null, 2);
  $("#insp-packet").textContent = JSON.stringify(pkt, null, 2);
  $("#insp-stats").textContent = `pointer ${st.pointer} · click ${st.click} · scroll ${st.scroll} · key ${st.key} · delete ${st.delete} · last ${st.last ?? "none"}`;
}
$("#insp-reset").addEventListener("click", () => { Object.assign(state, DEFAULTS()); Object.assign(model, { exchange: null, error: null, calls: 0, until: 0 }); ip.clear(); renderAll(); });   // a reset also ends the model's rest after a failure

/* ---------------- boot ---------------- */
renderAll();
$("#insp").open = matchMedia("(min-width: 1100px)").matches;
{                                                      // a model can be armed from the URL (a local proxy holds the key): never the key itself
  const q = new URLSearchParams(location.search);
  if (q.get("base")) { $("#m-base").value = q.get("base"); $("#m-model").value = q.get("model") || ""; $("#m-use").checked = q.get("use") === "1"; if (q.get("nothink") === "1") $("#m-nothink").checked = true; $("#model-form").dispatchEvent(new Event("input")); model.use = q.get("use") === "1"; }
  if (+q.get("wait") > 0) MODEL.waitMs = +q.get("wait") * 1000;   // a slow endpoint may be given more rope (tests); the page's own cap is 45 s
}
for (const ev of ["point", "cue", "resolve", "retract", "clear"]) ip.on(ev, renderInspector);
setInterval(renderInspector, 400);
renderInspector();

/* test hooks (test/browser/demo.sh) */
window.__fern = { ip, state, ui, model, hooks, STEPS, decideLocal, decideModel, applyModel, localDecide, product, wrongStreak: () => ui.wrongStreak, phase: () => ui.phase, settled: () => [...settled] };
