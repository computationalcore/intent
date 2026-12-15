/* Fern account: a small fictional product page driven by intent.
 *
 * This is the product's own code. The library is imported once and used through its
 * public API: it turns what the person does (names of things clicked, choices, sections
 * read, typing rhythm) into points. A baked-in rule engine here turns those points into
 * ONE suggestion at a time, offered only when ip.shouldSuggest() says the moment is
 * welcome, and every suggestion can explain itself on demand through ip.explain().
 * The developer inspector shows packet(), prompt(), readiness() and the trail: that part
 * is for developers, never for the product's users.
 *
 * No model, no hosting, no build step: the "decision model" is the RULES list below. */
import intent from "../src/index.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/* ---------------- the product's own state (none of this is the library's business) ---------------- */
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
  tier: "starter", period: "monthly", autoRenew: true, alert: 50, tfa: false, sesslen: "30d", attached: null, sent: false, drafting: false,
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

/* ---------------- the library: one instance for the tab, reading right away ---------------- */
const ip = intent({ pointer: true, counters: true });   // pointer: desktop hover rests; counters: the inspector's raw counts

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
    ? (state.autoRenew ? `Renews on the 15th of each ${state.period === "monthly" ? "month" : "year"}.` : `Auto-renew is off. The plan ends on Jan 15, 2027; your notes stay readable, export stays open.`)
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

/* A file download. The test replaces this so headless Chrome never downloads. */
const hooks = { save: null };
function save(text, name, type = "text/plain") {
  if (hooks.save) return hooks.save(text, name, type);
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); }

/* ---------------- tabs (in-page views: the library records them as "opened Billing in Account") ---------------- */
const TABS = ["plan", "billing", "security", "help"];
function showTab(name, focus = false) {
  for (const t of TABS) {
    $("#tab-" + t).setAttribute("aria-selected", String(t === name));
    $("#tab-" + t).tabIndex = t === name ? 0 : -1;
    $("#panel-" + t).hidden = t !== name;
  }
  if (focus) $("#panel-" + name).focus();       // programmatic switches (a suggestion's action) move focus with them
}
for (const b of $$("[role=tab]")) {
  b.addEventListener("click", () => showTab(b.dataset.tab));
  b.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(b.dataset.tab), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = TABS[(i + d + TABS.length) % TABS.length];
    showTab(next); $("#tab-" + next).focus();
  });
}

/* ---------------- controls: the product reacts; the library watches on its own ---------------- */
for (const r of $$("input[name=tier]")) r.addEventListener("change", () => { state.tier = r.value; renderPrice(); renderRenewal(); });
$("#period").addEventListener("change", (e) => { state.period = e.target.value; renderPrice(); renderRenewal(); });
let lastOff = null;                                   // the point "turned Auto-renew off", so an undone change leaves the trail
$("#renew").addEventListener("change", (e) => {
  state.autoRenew = e.target.checked;
  if (state.autoRenew && lastOff) { ip.retract(lastOff.id); lastOff = null; }   // the user undid it: the trail must not claim it any more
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

/* ---------------- the rule engine: points in, one suggestion out ---------------- */
const nav = (x) => x.kind === "navigated" || x.kind === "revisited";
const tierChoice = (x) => x.kind === "changed" && /^chose (Pro|Team) in Plan tier$/.test(x.detail || "");
const billSeen = (x) => nav(x) && x.label === "Billing";
const backToPlan = (x) => x.kind === "revisited" && x.label === "Plan";
const refundSignal = (x) => (x.kind === "read" && x.label === "Refunds") || (x.kind === "selected" && /refund/.test(x.label));
const tfaSignal = (x) => x.kind === "read" && x.label === "Two-factor recovery";
const renewOff = (x) => x.kind === "changed" && x.detail === "turned Auto-renew off";
const helpRead = (x) => x.kind === "read" && x.context === "Help";

/* Order = priority. when(points): does this suggestion follow from what the person did?
 * basis(points): the points it draws on, and the only ones ip.explain() will ever list. */
const RULES = [
  { id: "attach", action: "Attach",
    label: () => "Attach what you already looked at to this question",
    when: (p) => state.drafting && !state.attached && p.some(helpRead),      // a question in progress (a product fact, not a focus: clicking this suggestion must not void it)
    basis: (p) => p.filter(helpRead),
    run(s, trail) { state.attached = trail; renderAttached(); toast("Attached: support sees what you looked at, nothing you typed"); } },
  { id: "annual", action: "Switch",
    label: () => `Switch to annual billing: ${TIERS[state.tier].name} at ${money(TIERS[state.tier].annual)} / month, two months free`,
    when: (p) => paid() && state.period === "monthly" && p.some(billSeen) && (p.some(tierChoice) || p.some(backToPlan)),
    basis: (p) => p.filter((x) => tierChoice(x) || billSeen(x) || backToPlan(x)),
    run() { state.period = "annual"; renderTier(); renderPrice(); renderRenewal(); showTab("plan", true); flash(); } },
  { id: "refund", action: "Start",
    label: () => `Start a refund request for your last payment (${lastPayment().amount})`,
    when: (p) => p.some(refundSignal),
    basis: (p) => p.filter(refundSignal),
    run() { openRefund(); } },
  { id: "tfa", action: "Show me",
    label: () => "Turn on two-factor authentication",
    when: (p) => !state.tfa && p.some(tfaSignal),
    basis: (p) => p.filter(tfaSignal),
    run() { showTab("security", true); spotlight($("#tfa-row")); } },
  { id: "export", action: "Export",
    label: () => "Export your notes before the plan ends",
    when: (p) => !state.autoRenew && paid() && p.some(renewOff),
    basis: (p) => p.filter(renewOff),
    run() { save(accountJson(), "fern-account.json", "application/json"); toast("Account data exported"); } },
];
const labelOf = (rule) => rule.label();

let live = null;            // { rule, s }: the suggestion on the screen
let held = null;            // a rule whose moment has not come yet (no cue: the person is mid-flow)
let cooldown = false;       // right after an accept or a dismiss: the next one waits for a fresh cue
const settled = new Set();  // ids the person already answered; the library refuses them for good, this keeps the UI in step

function evaluate(type) {
  const points = ip.packet().points;
  if (live) {
    held = null;
    if (!live.rule.when(points)) {                                   // what it drew on was taken back (an undone change)
      live = null; $("#sug").hidden = true; setWhy(false);
      return evaluate(type);                                        // the next candidate, if any
    }
    live.s = ip.propose({ id: live.rule.id, label: labelOf(live.rule), basedOn: live.rule.basis(points).map((x) => x.id) });   // live refresh
    renderSuggestion(); renderInspector(); return;
  }
  const rule = RULES.find((r) => !settled.has(r.id) && r.when(points)) || null;
  if (!rule) { held = null; renderInspector(); return; }
  if (ip.shouldSuggest() && !(cooldown && type !== "cue")) {   // the library says the moment is welcome: a pause, a backtrack, an undo
    live = { rule, s: ip.propose({ id: rule.id, label: labelOf(rule), basedOn: rule.basis(points).map((x) => x.id) }) };
    held = null;
    renderSuggestion();
  } else held = rule;
  renderInspector();
}
function renderSuggestion() {
  $("#sug-label").textContent = live.s.label;
  $("#sug-act").textContent = live.rule.action;
  const fresh = $("#sug").hidden || $("#sug").dataset.id !== live.s.id;
  $("#sug").dataset.id = live.s.id;
  if (fresh) setWhy(false);                                   // a new suggestion starts with its trail closed: on demand only
  $("#sug").hidden = false;
  if (!fresh) renderTrail();                                  // a refreshed one keeps the disclosure as the person left it
  renderInspector();
}
function setWhy(open) { $("#sug-why").setAttribute("aria-expanded", String(open)); $("#sug-trail").hidden = !open; if (!open) $("#sug-trail").textContent = ""; renderTrail(); }
function renderTrail() { if ($("#sug-why").getAttribute("aria-expanded") === "true") $("#sug-trail").textContent = live ? ip.explain(live.s) : ""; }
function flash() { $("#price").classList.add("flash"); setTimeout(() => $("#price").classList.remove("flash"), 1600); }
function spotlight(el) { el.classList.add("spotlight"); el.querySelector("input").focus(); setTimeout(() => el.classList.remove("spotlight"), 2600); }
function openRefund() {
  const last = lastPayment(), t = TIERS[state.tier];
  $("#refund-fields").innerHTML = `<dt>Plan</dt><dd>${t.name}, ${state.period === "monthly" ? "billed monthly" : "billed yearly"}</dd><dt>Last payment</dt><dd>${last.date}, ${last.no}, ${last.amount}</dd><dt>To</dt><dd>the original card</dd>`;
  $("#refund").showModal();
}

/* run(s, trail): the action. s is the suggestion handle (already accepted when run starts), trail the plain
 * words of the points it drew on: the same list ip.explain() shows. */
$("#sug-act").addEventListener("click", () => {
  if (!live) return;
  const { rule, s } = live, trail = ip.auditTrail(s).points.map((x) => x.text);
  ip.accept(s);                                              // accept settles it; the resolve event hides it
  rule.run(s, trail);
});
$("#sug-close").addEventListener("click", () => ip.reject(live.s));
$("#sug-why").addEventListener("click", () => setWhy($("#sug-why").getAttribute("aria-expanded") !== "true"));
$("#refund-cancel").addEventListener("click", () => $("#refund").close());
$("#refund-send").addEventListener("click", () => { $("#refund").close(); toast("Refund request sent for " + lastPayment().no); });

ip.on("point", (p) => { if (renewOff(p)) lastOff = p; evaluate("point"); });
ip.on("cue", () => { cooldown = false; evaluate("cue"); });
ip.on("retract", () => evaluate("retract"));
ip.on("resolve", ({ id }) => { settled.add(id); if (live?.s.id === id) { live = null; held = null; $("#sug").hidden = true; setWhy(false); } cooldown = true; evaluate("resolve"); });
ip.on("clear", () => { live = null; held = null; cooldown = false; settled.clear(); lastOff = null; $("#sug").hidden = true; setWhy(false); });

/* ---------------- developer inspector: what the library sees, live ---------------- */
function chip(cls, text) { const s = document.createElement("span"); s.className = "chip " + cls; s.textContent = text; return s; }
function renderInspector() {
  const r = ip.readiness(), pkt = ip.packet(), st = ip.stats(), ready = $("#insp-ready");
  ready.replaceChildren(
    chip(r.ready ? "on" : r.cues.length ? "wait" : "", r.ready ? "ready: suggest" : r.cues.length ? "busy: typing or tab hidden" : "waiting: no cue"),
    ...r.cues.map((c) => chip("", "cue " + c)),
    chip("", "platform " + pkt.platform), chip("", "route " + pkt.route),
  );
  $("#insp-table").textContent = live ? `on the table [${live.s.id}] ${live.s.label}\nbased on: ${live.s.basedOn.join(", ") || "nothing"}`
    : held ? `held until a cue [${held.id}] ${labelOf(held)}` : "nothing on the table";
  $("#insp-trail").textContent = live ? JSON.stringify(ip.auditTrail(live.s), null, 2) : "(no suggestion on the table)";
  $("#insp-prompt").textContent = ip.prompt() || "(empty until something was done)";
  $("#insp-packet").textContent = JSON.stringify(pkt, null, 2);
  $("#insp-stats").textContent = `pointer ${st.pointer} · click ${st.click} · scroll ${st.scroll} · key ${st.key} · delete ${st.delete} · last ${st.last ?? "none"}`;
}
$("#insp-reset").addEventListener("click", () => { Object.assign(state, DEFAULTS()); ip.clear(); renderAll(); });

/* ---------------- boot ---------------- */
renderAll();
ip.visit("Plan", "Account");                                   // the tab that is open at load: coming back to it is going back
$("#insp").open = matchMedia("(min-width: 1100px)").matches;    // side by side on a desktop, folded under the product on a phone
for (const ev of ["point", "cue", "resolve", "retract", "clear"]) ip.on(ev, renderInspector);
setInterval(renderInspector, 400);                                 // cues lapse on their own: the readiness chips must too
renderInspector();

/* test hooks (test/browser/demo.sh) */
window.__fern = { ip, state, RULES, hooks, live: () => live && { id: live.s.id, label: live.s.label }, held: () => held && held.id, settled: () => [...settled] };
