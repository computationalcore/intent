import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEL, isIgnored, labelOf, sectionOf, sectionLabel, controlOf, actionTarget, sectionsOf,
  hoverTarget, routeLabel, selectionOf, createPage, inEditor,
} from "../src/page.js";

/* ---------- a very small DOM: just enough surface for page.js ---------- */

class Text { constructor(v) { this.nodeType = 3; this.nodeValue = v; this.parentNode = null; } }
class El {
  constructor(tag, attrs = {}, children = [], props = {}) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this.childNodes = [];
    this.parentNode = null;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(this.tagName)) {
      this.value = "value" in props ? props.value : "value" in attrs ? String(attrs.value) : "";
      this.checked = "checked" in props ? props.checked : "checked" in attrs;
    }
    Object.assign(this, props);
    for (const c of children) this.append(c);
  }
  append(c) { c.parentNode = this; this.childNodes.push(c); return this; }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? String(this.attrs[n]) : null; }
  get parentElement() { return this.parentNode; }
  hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n); }
  get textContent() { return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join(""); }
  get root() { let e = this; while (e.parentNode) e = e.parentNode; return e; }
  matches(sel) { return matches(this, sel); }
  closest(sel) { let e = this; while (e) { if (matches(e, sel)) return e; e = e.parentNode; } return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.childNodes) if (c.nodeType === 1) { if (matches(c, sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get labels() {
    const wrap = this.closest("label");
    if (wrap) return [wrap];
    const id = this.getAttribute("id");
    const forMe = id ? this.root.querySelectorAll("label").filter((l) => l.getAttribute("for") === id) : [];
    return forMe;
  }
}
const text = (v) => new Text(v);
const h = (tag, attrs, ...children) => new El(tag, attrs, children.flat());
const doc = (root) => ({ getElementById: (id) => root.querySelectorAll("[id]").find((e) => e.getAttribute("id") === id) || null });

/* selector matching: tag, #id, .class, [attr], [attr=v], [attr^=v], [attr*=v], [attr$=v], [attr~=v], " i", :not(tag), \\a and \\9 in a value, descendant combinator */
const COMPOUND = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w:-]+)(?:([%^$*~]?=)"?([^"\]]*?)"?( i)?)?\]|:not\((\w+)\)/g;
function compound(el, s) {
  COMPOUND.lastIndex = 0;
  let m, end = 0;
  while ((m = COMPOUND.exec(s))) {
    if (m.index !== end) throw new Error("unsupported selector: " + s);
    end = COMPOUND.lastIndex;
    if (m[1]) { if (el.tagName !== m[1].toUpperCase()) return false; }
    else if (m[2]) { if (!String(el.attrs.class || "").split(/\s+/).includes(m[2])) return false; }
    else if (m[3]) { if (el.attrs.id !== m[3]) return false; }
    else if (m[8]) { if (el.tagName === m[8].toUpperCase()) return false; }
    else {
      const [, , , , name, op, val, flag] = m;
      if (!Object.prototype.hasOwnProperty.call(el.attrs, name)) return false;
      if (!op) continue;
      let a = String(el.attrs[name]), v = (val ?? "").replace(/\\([a9]) /g, (_, c) => (c === "a" ? "\n" : "\t"));
      if (flag) { a = a.toLowerCase(); v = v.toLowerCase(); }
      if ((op === "=" && a !== v) || (op === "^=" && !a.startsWith(v)) || (op === "*=" && !a.includes(v)) || (op === "$=" && !a.endsWith(v)) || (op === "~=" && !a.split(/\s+/).includes(v))) return false;
    }
  }
  return true;
}
function matches(el, selectorList) {
  return selectorList.split(",").some((chain) => {
    const parts = chain.trim().split(/\s+(?![^\[]*\])/g);
    if (!compound(el, parts.pop())) return false;
    let e = el.parentNode;
    while (parts.length && e) { if (compound(e, parts[parts.length - 1])) parts.pop(); e = e.parentNode; }
    return parts.length === 0;
  });
}

/* ---------- the selectors used by the library, checked against the spec they encode ---------- */

test("ignore: password, payment and opted-out subtrees are never read", () => {
  const pw = h("input", { type: "password" });
  const cc = h("input", { autocomplete: "cc-number" });
  const cvv = h("input", { name: "User_CVV" });
  const ssn = h("input", { name: "ssn-last" });
  const box = h("div", { "data-signal-ignore": "" }, h("textarea", {}));
  assert.equal(isIgnored(pw), true);
  assert.equal(isIgnored(cc), true);
  assert.equal(isIgnored(cvv), true);
  assert.equal(isIgnored(ssn), true);
  assert.equal(isIgnored(box.childNodes[0]), true);
  assert.equal(isIgnored(h("input", { type: "text", name: "question" })), false);
  assert.equal(isIgnored(h("input", { type: "checkbox" })), false);
  assert.equal(isIgnored(null), false);
  assert.ok(!SEL.ignore.includes("[name*=\"card\""), "no guesswork on field names beyond the unambiguous ones");
});

test("label: explicit names first, then what a thing says, then what it is called", () => {
  assert.equal(labelOf(h("button", { "data-signal": "Export CSV" }, text("svg"))), "Export CSV");
  assert.equal(labelOf(h("button", { "aria-label": "Close" }, text("×"))), "Close");
  const root = h("div", {}, h("span", { id: "a" }, text("Billing")), h("span", { id: "b" }, text("period")));
  assert.equal(labelOf(h("select", { "aria-labelledby": "a   b" }), doc(root)), "Billing period");
  assert.equal(labelOf(h("button", {}, text("  Save  "), h("span", {}, text(" draft ")))), "Save draft");
  assert.equal(labelOf(h("button", {}, h("img", { alt: "Delete item" }))), "Delete item");
  assert.equal(labelOf(h("button", { title: "More options" })), "More options");
  assert.equal(labelOf(h("input", { type: "text", placeholder: "Search orders" })), "Search orders");
  assert.equal(labelOf(h("input", { type: "text", name: "qty" })), "qty");
  assert.equal(labelOf(h("button")), "");
  const card = h("article", { "data-signal": "Annual plan" }, h("button", {}, h("i")));
  assert.equal(labelOf(card.childNodes[0]), "Annual plan", "an unnamed icon inside a named card lands on the card");
  assert.equal(labelOf(h("div")), "");
  assert.equal(labelOf(new Text("x")), "");
});

test("label: form controls take their <label>, without the options or default text inside it", () => {
  const wrap = h("label", {}, text("Country "), h("select", {}, h("option", {}, text("Brazil")), h("option", {}, text("Canada"))));
  assert.equal(labelOf(wrap.childNodes[1]), "Country");
  const root = h("form", {}, h("label", { for: "mail" }, text("Work "), h("b", {}, text("email"))), h("input", { id: "mail", type: "email" }));
  assert.equal(labelOf(root.childNodes[1]), "Work email");
  assert.equal(labelOf(h("input", { type: "submit", value: "Send" })), "Send");
  assert.equal(labelOf(h("textarea", { placeholder: "Your question" }, text("a saved draft")), doc(root)), "Your question", "what a text area holds is never its name");
  assert.equal(labelOf(h("textarea", {}, text("a saved draft")), doc(root)), "");
});

test("sections: named by heading, data-signal or aria-label; unnamed ones are not watched", () => {
  const root = h("main", {},
    h("section", { id: "faq" }, h("h2", {}, text(" FAQ ")), h("p", {}, text("x"), h("b", { id: "refund" }, text("Refund policy"))),
      h("section", {}, h("h3", {}, text("Refund policy")))),
    h("section", { "data-signal": "Pricing", "data-signal-section": "" }, h("h2", {}, text("Prices"))),
    h("article", { "data-signal-section": "Shipping" }, h("p", {}, text("y"))),
    h("section", {}, h("p", {}, text("no name"))),
  );
  const d = doc(root);
  const [faq, pricing, shipping, unnamed] = root.childNodes;
  assert.equal(sectionLabel(faq), "FAQ");
  assert.equal(sectionLabel(pricing), "Pricing");
  assert.equal(sectionLabel(shipping), "Shipping");
  assert.equal(sectionLabel(unnamed), "");
  assert.deepEqual(sectionsOf({ querySelectorAll: (sel) => root.querySelectorAll(sel) }).map((s) => [s.label, s.context]),
    [["FAQ", null], ["Refund policy", "FAQ"], ["Pricing", null], ["Shipping", null]], "a section's context is the section around it");
  assert.equal(sectionOf(faq.childNodes[1].childNodes[1], d), "FAQ");
  assert.equal(sectionOf(h("p")), null);
  const card = h("div", { "data-signal": "Order #42" }, h("button", {}, text("Retry")));
  assert.equal(sectionOf(card.childNodes[0], d), "Order #42");
});

test("control: types and values, text fields report length only", () => {
  const root = h("form", { "aria-label": "Checkout" },
    h("label", {}, text("Billing period "), h("select", {}, h("option", {}, text("Monthly")), h("option", {}, text("Annual")))),
    h("label", {}, text("Auto-renew "), h("input", { type: "checkbox", checked: true })),
    h("fieldset", {}, h("legend", {}, text("Plan")), h("label", {}, text("Annual "), h("input", { type: "radio", name: "plan" }))),
    h("label", {}, text("Volume "), h("input", { type: "range", value: "60" })),
    h("label", {}, text("When "), h("input", { type: "date", value: "2026-12-20" })),
    h("label", {}, text("Question "), h("textarea"), text("")),
    h("label", {}, text("Email "), h("input", { type: "email", value: "me@example.com" })),
    h("label", {}, text("Invoice "), h("input", { type: "file" })),
    h("div", { role: "switch", "aria-checked": "true", "aria-label": "Dark mode" }),
    h("div", { role: "slider", "aria-valuetext": "Three", "aria-label": "Items per row" }),
    h("div", { role: "textbox", "aria-label": "Notes" }, text("hello")),
    h("input", { type: "hidden", value: "csrf" }),
    h("input", { type: "submit", value: "Send" }),
  );
  const d = doc(root);
  const [billing, renew, plan, volume, when, question, email, invoice, dark, items, notes, hidden, send] = root.childNodes;
  const select = billing.childNodes[1];
  Object.defineProperty(select, "selectedOptions", { get: () => [select.querySelectorAll("option")[1]] });
  const c = (x) => controlOf(x, d);
  assert.deepEqual([c(select).type, c(select).label, c(select).value], ["select", "Billing period", "Annual"]);
  assert.deepEqual([c(renew.childNodes[1]).value], [true]);
  assert.deepEqual([c(plan.childNodes[1].childNodes[1]).type, c(plan.childNodes[1].childNodes[1]).label, c(plan.childNodes[1].childNodes[1]).context], ["radio", "Annual", "Plan"]);
  assert.equal(c(volume.childNodes[1]).value, "60");
  assert.deepEqual([c(when.childNodes[1]).type, c(when.childNodes[1]).value, c(when.childNodes[1]).filled], ["text", null, true], "a date is typed: filled in, never which");
  assert.deepEqual([c(question.childNodes[1]).len, c(question.childNodes[1]).filled], [0, false]);
  assert.deepEqual([c(email.childNodes[1]).len, c(email.childNodes[1]).filled, c(email.childNodes[1]).value], [14, true, null], "length yes, content never");
  assert.equal(c(invoice.childNodes[1]).type, "file");
  assert.deepEqual([c(dark).type, c(dark).value, c(dark).label], ["checkbox", true, "Dark mode"]);
  assert.deepEqual([c(items).type, c(items).value], ["value", "Three"]);
  assert.deepEqual([c(notes).type, c(notes).len], ["text", 5]);
  assert.equal(c(hidden), null);
  assert.equal(c(send), null, "a submit button is an action, not a control");
  assert.equal(c(root), null);
  assert.equal(controlOf(h("input", { type: "color", value: "#ff0000" })).type, "value");
  assert.deepEqual([controlOf(h("input", { type: "number", value: "3" })).type, controlOf(h("input", { type: "number", value: "3" })).value], ["text", null]);
  const seats = h("label", { "data-signal-value": "" }, text("Seats "), h("input", { type: "number", value: "3" }));
  assert.deepEqual([c(seats.childNodes[1]).type, c(seats.childNodes[1]).value, c(seats.childNodes[1]).label], ["value", "3", "Seats"], "the product may say that a value is no secret");
  const spin = h("div", { role: "spinbutton", "aria-valuenow": "41", "aria-label": "Age" });
  assert.deepEqual([c(spin).type, c(spin).value, c(spin).filled], ["text", null, true]);
});

test("action: what a click landed on, and whether it changed the view", () => {
  const root = h("main", {},
    h("div", { role: "tablist", "aria-label": "Product" }, h("div", { role: "tab" }, text("Reviews")), h("div", { role: "tab" }, text("Specs"))),
    h("section", { id: "faq" }, h("h2", {}, text("Refunds")), h("p", {}, text("x"))),
    h("a", { href: "#faq" }, text("jump")),
    h("a", { href: "https://example.com" }, text("away")),
    h("button", { "data-signal-nav": "" }, text("Step 2")),
    h("button", { "data-signal": "Export CSV", title: "ignored when the name is explicit" }, h("span", {}, text("csv"))),
    h("button", {}, h("i")),
    h("input", { type: "submit", value: "Send" }),
    h("input", { type: "checkbox", "data-signal": "Auto-renew" }),
    h("div", {}, text("plain")),
  );
  const d = doc(root);
  const [tabs, faqSection, anchor, away, step2, exportBtn, unnamed, send, checkbox, plain] = root.childNodes;
  assert.deepEqual(actionTarget(tabs.childNodes[0], d), { label: "Reviews", nav: "tab", context: "Product" });
  assert.deepEqual(actionTarget(anchor, d), { label: "Refunds", nav: "anchor", context: null }, "named after the heading it jumps to");
  Object.defineProperty(anchor, "ownerDocument", { value: { location: { pathname: "/support" } }, configurable: true });
  assert.equal(actionTarget(anchor, d).label, "Support › Refunds", "named like the route it produces, so both records merge");
  assert.deepEqual(actionTarget(away, d), { label: "away", nav: null, context: null, link: true }, "a real link waits for its route change");
  assert.deepEqual(actionTarget(step2, d), { label: "Step 2", nav: "view", context: null });   // not a link: no `link` flag
  assert.deepEqual(actionTarget(exportBtn.childNodes[0], d), { label: "Export CSV", nav: null, context: null }, "a span inside a button resolves to the button");
  assert.equal(actionTarget(unnamed, d), null);
  assert.deepEqual(actionTarget(send, d), { label: "Send", nav: null, context: null }, "a submit button is a click");
  assert.deepEqual(actionTarget(checkbox, d), { control: true }, "a named checkbox is left to its change event");
  assert.equal(actionTarget(faqSection.childNodes[1], d), null, "a click on nothing in particular inside a section is not a click on the section");
  assert.equal(actionTarget(plain, d), null);
  assert.equal(actionTarget(null, d), null);
});

test("route: paths and hashes become plain names", () => {
  assert.equal(routeLabel("/", ""), "Home");
  assert.equal(routeLabel("/docs/getting-started", ""), "Docs › Getting started");
  assert.equal(routeLabel("/docs", "#/settings/billing"), "Docs › Settings › Billing");
  assert.equal(routeLabel("/pricing", "#annual"), "Pricing › Annual");
  assert.equal(routeLabel("/a%20b/c-d", ""), "A b › C d");
  assert.equal(routeLabel("/test/browser/smoke.html", ""), "Test › Browser", "a trailing file name is not a place");
  assert.equal(routeLabel("/docs/index.html", "#intro"), "Docs › Intro");
  const root = h("main", {}, h("section", { id: "refunds" }, h("h3", {}, text("Refund policy"))));
  assert.equal(routeLabel("/faq", "#refunds", doc(root)), "Faq › Refund policy");
  assert.equal(routeLabel("", ""), "Home");
});

test("selection: a real span with its section; stray marks and select-all are nothing", () => {
  const root = h("section", {}, h("h2", {}, text("FAQ")), h("p", {}, text("Our "), h("b", {}, text("refund policy")), text(" applies.")));
  const win = (sel) => ({ getSelection: () => sel, document: doc(root) });
  const ok = { isCollapsed: false, rangeCount: 1, toString: () => "  refund\n\tpolicy ", getRangeAt: () => ({ commonAncestorContainer: root.childNodes[1].childNodes[1] }) };
  assert.deepEqual(selectionOf(win(ok)), { text: "refund policy", container: root.childNodes[1].childNodes[1], context: "FAQ" });
  assert.equal(selectionOf(win({ ...ok, isCollapsed: true })), null);
  assert.equal(selectionOf(win({ ...ok, toString: () => "x" })), null);
  assert.equal(selectionOf(win({ ...ok, toString: () => "word ".repeat(100) })), null);
  assert.equal(selectionOf({}), null);
});

test("hover: the nameable thing under a resting pointer", () => {
  const root = h("section", { "data-signal": "Pricing" }, h("a", { href: "/x" }, h("span", {}, text("Buy"))), h("div", {}, text("plain")), h("div", {}, h("i")));
  const d = doc(root);
  assert.deepEqual(hoverTarget(root.childNodes[0].childNodes[0], d), { label: "Buy", context: "Pricing" });
  assert.deepEqual(hoverTarget(root.childNodes[1], d), { label: "Pricing", context: null }, "the section under the pointer, not the section twice");
  assert.equal(hoverTarget(h("div"), d), null);
  assert.equal(hoverTarget(null, d), null);
});

/* ---------- createPage: the glue to a real window ---------- */

function fakeWindowDoc() {
  const listeners = new Map();
  const winListeners = new Map();
  const doc = {
    location: { pathname: "/", hash: "" },
    visibilityState: "visible",
    activeElement: null,
    addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener: (t, fn) => listeners.get(t)?.delete(fn),
    dispatch: (t, e) => { for (const fn of listeners.get(t) || []) fn(e); },
    querySelectorAll: () => [],
  };
  const timers = [];
  const media = { "(any-pointer: coarse)": false, "(hover: hover)": true, "(pointer: fine)": true };
  const ioInstances = [];
  class IO { constructor(cb) { this.cb = cb; this.watched = new Set(); ioInstances.push(this); } observe(el) { this.watched.add(el); } unobserve(el) { this.watched.delete(el); } disconnect() { this.watched.clear(); } }
  const win = {
    document: doc, performance: { now: () => 42 },
    history: {
      pushState: (s, t, url) => { [doc.location.pathname, doc.location.hash = ""] = url.split("#"); },
      replaceState: (s, t, url) => { [doc.location.pathname, doc.location.hash = ""] = url.split("#"); },
    },
    addEventListener: (t, fn) => { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener: (t, fn) => winListeners.get(t)?.delete(fn),
    dispatch: (t) => { for (const fn of winListeners.get(t) || []) fn(); },
    setInterval: (fn, ms) => { const x = { fn, ms, on: true }; timers.push(x); return x; },
    clearInterval: (x) => { x.on = false; },
    setTimeout: (fn, ms) => { const x = { fn, ms, on: true }; timers.push(x); return x; },
    clearTimeout: (x) => { x.on = false; },
    matchMedia: (q) => ({ matches: !!media[q] }),
    IntersectionObserver: IO,
  };
  return { win, doc, timers, ioInstances, media, fireTicks: () => { for (const x of timers) if (x.on) x.fn(); } };
}

test("createPage: events are normalized and detach cleanly", () => {
  const { win, doc } = fakeWindowDoc();
  const page = createPage(win, doc);
  const seen = [];
  const off = page.on("click", (e) => seen.push(e));
  const target = {};
  doc.dispatch("click", { type: "click", target, ctrlKey: true, pointerType: "touch" });
  off();
  doc.dispatch("click", { type: "click", target });
  assert.deepEqual(seen, [{ type: "click", target, key: undefined, ctrl: true, meta: false, alt: false, pointerType: "touch", inputType: undefined, hover: false }]);
  assert.equal(page.now(), 42);
  assert.equal(page.isVisible(), true);
  assert.equal(page.platformHint(), "desktop");
  page.destroy();
});

test("createPage: route changes are caught from history calls, hash events and the poll, once each; history is restored", () => {
  const { win, doc, fireTicks } = fakeWindowDoc();
  const origPush = win.history.pushState, origReplace = win.history.replaceState;
  const page = createPage(win, doc);
  assert.notEqual(win.history.pushState, origPush);
  const seen = [];
  page.onRoute((k) => seen.push(k));
  win.history.pushState({}, "", "/pricing");
  win.history.replaceState({}, "", "/pricing");                 // same address: silent
  doc.location.hash = "#faq";
  win.dispatch("hashchange");
  win.dispatch("popstate");
  doc.location.pathname = "/elsewhere";                         // a framework that kept the original methods
  fireTicks();
  fireTicks();
  page.destroy();
  assert.deepEqual(seen, ["/pricing", "/pricing#faq", "/elsewhere#faq"], "the hash follows the pathname until it changes");
  assert.equal(win.history.pushState, origPush, "original method back in place");
  assert.equal(win.history.replaceState, origReplace);
  doc.location.pathname = "/after-destroy";
  fireTicks();
  assert.equal(seen.length, 3, "nothing left running");
});

test("a page opened from the disk never tells the person's folders, and a link inside it goes by the same name", () => {
  const { win, doc: d } = fakeWindowDoc();
  d.location = { protocol: "file:", pathname: "/Users/maria-lopes/Private/divorce/index.html", hash: "" };
  const page = createPage(win, d);
  assert.equal(page.route(), "Home");
  d.location.hash = "#refunds";
  assert.equal(page.route(), "Refunds");
  const root = h("main", {}, h("a", { href: "#refunds" }, text("See refunds")));
  Object.defineProperty(root.childNodes[0], "ownerDocument", { value: d, configurable: true });
  assert.equal(page.actionTarget(root.childNodes[0]).label, "Refunds");
  for (const [protocol, pathname] of [["content:", "/storage/emulated/0/Maria-Lopes/index.html"], ["data:", "text/html,<h1>Dear Anna</h1>"], ["blob:", "https://shop.example/0b1c"]]) {
    d.location = { protocol, pathname, hash: "" };
    assert.equal(page.route(), "Home", protocol);
  }
  d.location = { protocol: "https:", pathname: "/users/maria/index.html", hash: "" };
  assert.equal(page.route(), "Users › Maria", "an address on the web stays as it was");
  page.destroy();
});

test("a form in an ignored part never gives its name, also when a field outside belongs to it", () => {
  const { win, doc: d } = fakeWindowDoc();
  const page = createPage(win, d);
  for (const name of [{ "aria-label": "Divorce papers" }, { "data-signal": "Divorce papers" }, { name: "Divorce papers" }]) {
    const root = h("main", {}, h("div", { "data-signal-ignore": "" }, h("form", { id: "f", ...name })), h("form", name));
    const [hidden, open] = [root.childNodes[0].childNodes[0], root.childNodes[1]];
    const field = h("input", { type: "text", form: "f" });
    field.form = hidden;                                       // what form="f" does in a browser
    assert.equal(page.formLabel(page.formOf(field)), "");
    assert.equal(page.formLabel(open), "Divorce papers");
  }
  page.destroy();
});

test("route: what stands in the address as a value is not a place, before the # or after it", () => {
  assert.equal(routeLabel("/", "#/search?q=knee-pain"), "Search");
  assert.equal(routeLabel("/docs", "#q=knee-pain"), "Docs");
  assert.equal(routeLabel("/", "#access_token=eyJ/abc&state=x"), "Home", "a token may hold a slash");
  const d = doc(h("main", {}));
  const link = h("a", { href: "#/search?q=knee-pain" }, text("Search again"));
  Object.defineProperty(link, "ownerDocument", { value: { location: { protocol: "https:", pathname: "/" } }, configurable: true });
  assert.equal(actionTarget(link, d).label, "Search");
});

test("route: a value written the old way, encoded or beside a broken % is still a value", () => {
  for (const [path, hash, says] of [
    ["/cart;jsessionid=1A2B3C", "", "Cart"], ["/a/index.html;jsessionid=1A2B3C", "", "A"], ["/search/q=knee-pain", "", "Search"],
    ["/search%3Fq%3Dknee", "", "Search"], ["/search%253Fq%253Dknee", "", "Search"], ["/search%3Fq%3Dknee%zz", "", "Search"],
    ["/", "#/search%3Fknee", "Search"], ["/", "#/cart;jsessionid=1A2B3C", "Cart"], ["/", "#access_token%3DeyJ/abc%zz", "Home"],
    ["/cart%3Bjsessionid%3D1A2B3C", "", "Cart"], ["/", "#/search?q=c#minor", "Search"], ["/", "#/search%3Fc#minor", "Search"], ["/", "#/faq#token=eyJ", "Faq"],
    ["/caf%C3%A9", "#/men%C3%BC/a%20b", "Café › Menü › A b"], ["/100%", "#/50%", "100% › 50%"],
  ]) assert.equal(routeLabel(path, hash), says, path + hash);
});

test("route: a link to a heading nobody may read does not tell it through its id", () => {
  const d = doc(h("main", {},
    h("div", { "data-signal-ignore": "" }, h("h2", { id: "divorce-papers" }, text("Divorce papers"))),
    h("section", { id: "my-debts" }, h("h2", { "data-signal-ignore": "" }, text("My debts"))),
    h("div", { contenteditable: "true" }, h("h2", { id: "dear-anna" }, text("Dear Anna"))),
    h("h2", { id: "diagnóstico", "data-signal-ignore": "" }, text("Diagnóstico")), h("h2", { id: "ill?-since-may", "data-signal-ignore": "" }, text("Ill? Since May")),
    h("h2", { id: "maria-lopes" }, h("span", { "data-signal-ignore": "" }, text("Maria Lopes"))),
    h("h2", { id: "loan-#2", "data-signal-ignore": "" }, text("Loan #2")), h("div", { id: "/debts", "data-signal-ignore": "" }, text("Debts")),
    h("section", { id: "about" }, h("h2", {}, h("img", { alt: "Acme" }))),
    h("h2", { id: "öffnungszeiten" }, text("Wann wir offen haben"))));
  for (const id of ["%C3%B6ffnungszeiten", "%C3%B6ffnungszeiten?next=/home"]) assert.equal(routeLabel("/faq", "#" + id, d), "Faq › Wann wir offen haben", id);
  for (const id of ["divorce-papers", "divorce-papers?from=mail", "divorce-papers?next=/home", "divorce-papers;v=a/b", "divorce-papers/", "//divorce-papers", "maria-lopes", "loan-#2", "/debts", "diagn%C3%B3stico?q=caf%E9", "my-debts", "dear-anna", "diagnóstico", "diagn%C3%B3stico", "ill?-since-may"]) assert.equal(routeLabel("/faq", "#" + id, d), "Faq", id);
  for (const h of ["#/faq#divorce-papers", "#/faq#/divorce-papers"]) assert.equal(routeLabel("/", h, d), "Faq", "an app that keeps its views after the #");
  assert.equal(routeLabel("/", "#about", d), "About", "a heading that is only a picture hides nothing");
  assert.equal(routeLabel("/", "#/faq#%C3%B6ffnungszeiten", d), "Faq › Wann wir offen haben");
});

test("createPage: sections are watched through one IntersectionObserver and released on stop", () => {
  const { win, doc, ioInstances } = fakeWindowDoc();
  const page = createPage(win, doc);
  const a = {}, b = {};
  const seenA = [], seenB = [];
  const stopA = page.observe(a, (v) => seenA.push(v));
  page.observe(b, (v) => seenB.push(v));
  assert.equal(ioInstances.length, 1);
  assert.deepEqual([...ioInstances[0].watched], [a, b]);
  ioInstances[0].cb([{ target: a, isIntersecting: true }, { target: b, isIntersecting: false }]);
  stopA();
  ioInstances[0].cb([{ target: a, isIntersecting: false }, { target: b, isIntersecting: true }]);
  assert.deepEqual([seenA, seenB], [[true], [false, true]]);
  assert.deepEqual([...ioInstances[0].watched], [b]);
  doc.visibilityState = "hidden";
  assert.equal(page.isVisible(), false);
  page.destroy();
  assert.deepEqual([...ioInstances[0].watched], []);
});

test("svg: a map's dots and groups name like anything else (SVG keeps its lowercase tag names)", () => {
  const dot = h("circle", { "data-signal": "Venice" });
  const group = h("g", { class: "city", "data-signal": "Florence" }, dot);
  for (const e of [dot, group]) Object.defineProperty(e, "tagName", { value: e.tagName.toLowerCase() });
  const d = doc(h("svg", {}, group));
  assert.equal(labelOf(group), "Florence");
  assert.equal(labelOf(dot), "Venice", "a named dot wins over its group");
  dot.attrs = {};                                             // an unnamed dot inside a named group lands on the group
  assert.equal(labelOf(dot), "Florence");
  assert.deepEqual(actionTarget(dot, d), { label: "Florence", nav: null, context: null });
  assert.deepEqual(hoverTarget(dot, d), { label: "Florence", context: null });
  assert.equal(controlOf(dot, d), null);
});

test("choices: ARIA radios and switches built from buttons are read like native ones, with their group", () => {
  const root = h("div", {},
    h("div", { class: "seg", role: "radiogroup", "aria-label": "budget" },
      h("button", { type: "button", role: "radio", "aria-checked": "false" }, text("shoestring")),
      h("button", { type: "button", role: "radio", "aria-checked": "true" }, text("comfort"))),
    h("div", { class: "seg", role: "group", "aria-label": "travel by" },
      h("button", { type: "button", role: "checkbox", "aria-checked": "true" }, text("train"))),
    h("div", { class: "seg", role: "radiogroup" }, h("button", { role: "radio" }, text("x"))),
  );
  const d = doc(root);
  const [, comfort, train, bare] = root.childNodes[0].childNodes.slice(0, 2).concat(root.childNodes[1].childNodes, root.childNodes[2].childNodes);
  assert.deepEqual([comfort.tagName, train.tagName, bare.tagName], ["BUTTON", "BUTTON", "BUTTON"]);
  assert.deepEqual(controlOf(comfort, d), { el: comfort, type: "radio", label: "comfort", value: "comfort", context: "budget", group: "budget" });
  assert.deepEqual([controlOf(train, d).type, controlOf(train, d).value, controlOf(train, d).group], ["checkbox", true, "travel by"]);
  assert.equal(controlOf(bare, d).group, null, "no legend, no group label, no name: a bare choice");
  assert.deepEqual(actionTarget(comfort, d), { control: true }, "the click itself is left to the change event");
  assert.deepEqual(controlOf(root.childNodes[0], d), null);
});

test("sectionsOf: a section inside an ignored subtree is never watched", () => {
  const root = h("main", {},
    h("section", {}, h("h3", {}, text("Payment method"))),
    h("aside", { "data-signal-ignore": "" }, h("section", { "aria-label": "Fern assistant" }, h("p", {}, text("Looks like you're comparing plans")))),
  );
  const list = sectionsOf({ querySelectorAll: (sel) => root.querySelectorAll(sel) }).map((x) => x.label);
  assert.deepEqual(list, ["Payment method"], "the assistant's own card is not something the person read");
});

test("a named block that holds sections is a container: clicks inside land on nothing, sections keep their context", () => {
  const panel = h("div", { "data-signal": "Billing", role: "tabpanel" },
    h("section", {}, h("h3", {}, text("Renewal")), h("label", {}, h("input", { type: "checkbox", id: "renew" }), text("Auto-renew"))),
    h("form", { "aria-label": "Support" }, h("textarea", {})),
    h("div", { class: "row" }, h("button", {}, text("Download all invoices"))));
  const box = panel.childNodes[0].childNodes[1].childNodes[0];       // the checkbox
  assert.equal(sectionOf(box, { getElementById: () => null }), "Renewal", "inside a section the section is the context");
  assert.equal(sectionOf(panel.childNodes[1].childNodes[0], { getElementById: () => null }), "Billing", "outside any section, the named container is");
  assert.equal(actionTarget(panel.childNodes[1].childNodes[0], null), null, "typing in a form inside the panel is not 'clicking Billing'");
  assert.equal(actionTarget(panel.childNodes[2].childNodes[0], null).label, "Download all invoices");
  const inner = panel.childNodes[2].childNodes[0];
  assert.equal(labelOf(inner), "Download all invoices", "a real control inside still has its own name");
  const card = h("div", { "data-signal": "Annual plan" }, h("h3", {}, text("Annual plan")), h("span", {}, text("per month")), h("button", { "aria-label": "Choose annual plan" }, text("ok")));
  assert.equal(actionTarget(card.childNodes[1], null).label, "Annual plan", "a card without sections is still a thing to click");
  const bare = h("div", { "data-signal": "Billing" }, h("span", {}, text("x")));
  assert.equal(actionTarget(bare.childNodes[0], null).label, "Billing", "and so is a named block with nothing structural inside");
});

/* ---------- private text: what a person wrote, and what the product marked, never comes out of this module ---------- */

test("private text: an editor is known by its attributes; an island in it is still inside", () => {
  const island = h("span", { contenteditable: "false" }, text("@Ana"));
  const editor = h("div", { contenteditable: "" }, h("p", {}, text("hello"), island));
  assert.equal(inEditor(editor.childNodes[0]), true);
  assert.equal(inEditor(island), true, "a chip in the middle of a text is part of the text");
  assert.equal(inEditor(h("div", { contenteditable: "false" })), false);
  assert.equal(inEditor(h("div", { contenteditable: "plaintext-only" })), true);
  assert.equal(inEditor(h("p")), false);
  assert.equal(inEditor(null), false);
});

test("private text: names around it stay useful", () => {
  const page = h("section", {}, h("div", { contenteditable: "true" }, h("h1", {}, text("my plan to quit"))), h("h2", {}, text("Notes")));
  assert.equal(sectionLabel(page), "Notes", "the first heading that is the page's own");
  const row = h("button", {}, text("Open "), h("span", { "data-signal-ignore": "" }, text("Dr. Lima, 14:00")), text("visit"));
  assert.equal(labelOf(row), "Open visit");
  assert.equal(labelOf(h("label", {}, text("Name "), h("b", { "data-signal-ignore": "" }, text("Ana")), h("input", {})).childNodes[2]), "Name");
  assert.equal(labelOf(h("div", { role: "textbox", contenteditable: "true", title: "Message" }, text("see you at 8"))), "Message");
});

test("private text: in an editor only a data-signal of the page names a thing; a label nobody may read names no field", () => {
  const inner = (e) => h("div", { contenteditable: "true" }, h("p", {}, e)).childNodes[0].childNodes[0];
  const d = doc(h("div"));
  assert.equal(labelOf(inner(h("a", { "data-signal": "Mention", "aria-label": "Ana", href: "#a" }, text("@Ana"))), d), "Mention");
  assert.equal(actionTarget(inner(h("a", { "data-signal": "Mention", href: "#ana-lima" }, text("@Ana"))), d).label, "Mention", "not by its address");
  assert.equal(labelOf(inner(h("a", { "aria-label": "Ana", title: "Ana", href: "#a" }, text("@Ana"))), d), "");
  for (const [mark, said] of [[{ "data-signal-ignore": "" }, "Reason"], [{}, "Dr. Lima"]]) {
    const form = h("form", {}, h("label", { for: "a", ...mark }, text("Dr. Lima")), h("input", { id: "a", placeholder: "Reason" }));
    assert.equal(labelOf(form.childNodes[1], d), said);
  }
  assert.equal(labelOf(h("button", {}, h("i", { "data-signal-ignore": "" }, h("img", { alt: "Dr. Lima" })), h("img", { alt: "Open" })), d), "Open", "the picture that may be read");
  assert.equal(labelOf(h("div", { role: "textbox", contenteditable: "false", "aria-label": "Notes" }, text("mine")), d), "Notes", "read only, it is still their text");
});

test("names: a list is never called by all its options; a label with nothing to read leads on to the placeholder", () => {
  const list = (attrs) => h("select", attrs, h("option", {}, text("Basic")), h("option", {}, text("Pro")));
  const form = h("form", {}, h("label", { for: "s", "data-signal-ignore": "" }, text("Dr. Lima")), list({ id: "s", name: "plan" }), list({}), h("label", {}, h("span", { "data-signal-ignore": "" }, text("Dr. Lima")), h("input", { placeholder: "Reason" })));
  const d = doc(form), [named, bare] = form.querySelectorAll("select");
  assert.deepEqual([labelOf(named, d), labelOf(bare, d), labelOf(form.querySelector("input"), d)], ["plan", "", "Reason"]);
});

test("names: the buttons and the field of a number stepper keep theirs, its number is still nobody's name", () => {
  const more = h("button", { "aria-label": "More seats" }, text("+")), field = h("input", { type: "number", "aria-label": "Seats", value: "3" }), bare = h("button", {}, text("3"));
  const spin = h("div", { role: "spinbutton" }, more, field, bare), root = h("section", { "aria-label": "Team" }, spin), d = doc(root);
  assert.equal(hoverTarget(more, d).label, "More seats");
  assert.deepEqual([controlOf(field, d).label, controlOf(field, d).value, controlOf(field, d).len], ["Seats", null, 1]);
  assert.equal(labelOf(bare, d), "");
  assert.equal(labelOf(h("div", { role: "spinbutton" }, h("label", {}, text("Seats"), h("input", { type: "number" }))).querySelector("input"), d), "Seats", "also by a label inside the stepper");
  assert.deepEqual([controlOf(field, d).draft, controlOf(h("input", { type: "date" }), d).draft, controlOf(h("textarea"), d).draft], [false, false, undefined], "what one key can empty is no draft");
  assert.equal(labelOf(h("div", { contenteditable: "true" }, h("div", { role: "spinbutton" }, h("button", { "aria-label": "Ana" }))).querySelector("button"), d), "", "a stepper in a text somebody writes is in that text");
});

test("private text: a selection in an editor or across an ignored part is dropped; one beside it is kept", () => {
  const secret = h("b", { "data-signal-ignore": "" }, text("4711"));
  const root = h("section", {}, h("h2", {}, text("FAQ")), h("p", {}, text("Your code "), secret, text(" is valid")), h("textarea", { "aria-label": "Q" }), h("div", { contenteditable: "true", "aria-label": "Notes" }, text("my own words")));
  const pick = (el, said, touched = []) => selectionOf({ document: doc(root), getSelection: () => ({ isCollapsed: false, rangeCount: 1, toString: () => said, getRangeAt: () => ({ commonAncestorContainer: el }), containsNode: (n, partly) => { assert.equal(partly, true); return touched.includes(n); } }) });
  const [, p, , notes] = root.childNodes;
  assert.equal(pick(notes, "my own"), null, "named or not, an editor holds their words");
  assert.equal(pick(p, "code 4711 is", [secret]), null);
  assert.equal(pick(root, "valid my own", [notes]), null);
  assert.equal(pick(p, "is valid").text, "is valid");
  const two = (...els) => selectionOf({ document: doc(root), getSelection: () => ({ isCollapsed: false, rangeCount: els.length, toString: () => "two parts", getRangeAt: (i) => ({ commonAncestorContainer: els[i] }), containsNode: () => false }) });
  assert.equal(two(p, notes), null, "every part of a selection counts, not the first");
  assert.equal(two(p, secret), null);
  assert.equal(two(p, p).text, "two parts");
});

test("private text: all of a web component selected at once counts as the component", () => {
  const card = (attrs, ...inside) => {
    const host = h("my-card", attrs), root = { nodeType: 11, parentElement: null, host, getRootNode: () => root, querySelectorAll: (s) => h("i", {}, ...inside).querySelectorAll(s) };
    return [host, root, { nodeType: 3, parentElement: null, getRootNode: () => root }];
  };
  const page = h("section", {}, h("h2", {}, text("FAQ")));
  const pick = (node, touched = []) => selectionOf({ document: { ...doc(page), documentElement: page }, getSelection: () => ({ isCollapsed: false, rangeCount: 1, toString: () => "their words", getRangeAt: () => ({ commonAncestorContainer: node }), containsNode: (n) => touched.includes(n) }) });
  for (const attrs of [{ "data-signal-ignore": "" }, { role: "textbox" }]) for (const node of card(attrs).slice(1)) assert.equal(pick(node), null);
  const secret = h("b", { "data-signal-ignore": "" }, text("4711"));
  assert.equal(pick(card({}, h("p", {}, secret))[1], [secret]), null, "an ignored part inside it");
  const [host, root] = card({});
  assert.equal(pick(root).container, host, "a plain one is read as before");
  assert.equal(pick({ nodeType: 9, parentElement: null, getRootNode() { return this; } }).container, page, "the document itself");
});

test("private text: what is selected inside a field is theirs, whatever the browser says about it", () => {
  const root = h("p", {}, h("input", { type: "text" }), text("words"));
  const pick = (activeElement) => selectionOf({ document: { ...doc(root), activeElement }, getSelection: () => ({ isCollapsed: false, rangeCount: 1, toString: () => "words", getRangeAt: () => ({ commonAncestorContainer: root }), containsNode: () => false }) });
  assert.equal(pick(root.childNodes[0]), null);
  assert.equal(pick(h("textarea")), null);
  assert.equal(pick({ tagName: "MY-FIELD", shadowRoot: { activeElement: h("input") } }), null, "also in an open web component");
  assert.equal(pick(h("body")).text, "words");
  assert.equal(pick(h("input", { type: "checkbox" })).text, "words", "a box that still has the focus holds no words");
});

test("private text: one secret in every place a page can hold it, and nothing this module returns carries it", () => {
  const X = "SECRET", t = () => text(X);
  const root = h("main", {},
    h("textarea", {}, t()), h("textarea", { name: "note" }, t()),
    h("div", { role: "textbox" }, t()), h("div", { contenteditable: "true" }, h("h2", {}, t()), h("a", { href: "#own" }, t()), h("button", {}, t()), h("section", { id: "own" }, h("h3", {}, t()))),
    h("section", { id: "s" }, h("div", { contenteditable: "" }, h("h1", {}, t())), h("p", {}, text("plain"))),
    h("section", { id: "g" }, h("h2", { "data-signal-ignore": "" }, t()), h("p", {}, text("plain"))),
    h("button", {}, h("span", { "data-signal-ignore": "" }, t())), h("span", { id: "who", "data-signal-ignore": "" }, t()), h("button", { "aria-labelledby": "who" }),
    h("label", {}, h("span", { "data-signal-ignore": "" }, t()), h("input", { type: "text", value: X })),
    h("fieldset", {}, h("legend", { "data-signal-ignore": "" }, t()), h("input", { type: "radio" })),
    h("div", { role: "combobox", contenteditable: "true" }, t()), h("input", { role: "combobox", value: X }),
    ...["number", "date", "time", "month", "week", "datetime-local", "text", "email", "search", "tel", "url"].map((type) => h("input", { type, value: X })),
    h("div", { contenteditable: "true", role: "textbox" }, h("img", { alt: X }), h("label", {}, h("input", { type: "checkbox" }), t()), h("label", {}, h("input", { type: "radio", name: X }), t()),
      h("label", { for: "out" }, t()), h("select", { "data-signal": "Pick" }, h("option", {}, t())), h("a", { href: "#x", title: X, "aria-label": X }, h("img", { alt: X })),
      h("div", { role: "radiogroup", "aria-label": X }, h("button", { role: "radio", "data-signal": "One" })), h("section", { "aria-label": X }, h("p", {}, t()))),
    h("input", { id: "out", type: "text" }), h("label", { for: "far", "data-signal-ignore": "" }, t()), h("div", { "data-signal-ignore": "" }, h("label", { for: "far" }, t())), h("input", { id: "far", type: "checkbox" }),
    h("button", {}, h("span", { "data-signal-ignore": "" }, h("img", { alt: X }))), h("div", { role: "textbox", contenteditable: "false" }, t(), h("a", { href: "#y" }, t())),
    h("div", { role: "spinbutton", "aria-valuenow": X, "aria-valuetext": X }, t()), h("div", { role: "searchbox" }, t()),
    h("div", { "data-signal-value": "" }, h("input", { type: "password", value: X }), h("input", { type: "text", value: X, autocomplete: "cc-number" }), h("div", { "data-signal-ignore": "" }, h("input", { type: "text", value: X }))));
  for (const s of root.querySelectorAll("select")) s.selectedOptions = s.querySelectorAll("option");
  const d = doc(root), all = root.querySelectorAll("[id]").concat(["main", "section", "div", "span", "p", "h1", "h2", "h3", "a", "button", "label", "legend", "fieldset", "input", "textarea", "select", "img"].flatMap((s) => root.querySelectorAll(s)));
  assert.ok(all.length > 40);
  for (const e of all) {
    const { el, ...control } = controlOf(e, d) || {};
    const out = JSON.stringify([labelOf(e, d), sectionLabel(e), sectionOf(e, d), control, actionTarget(e, d), hoverTarget(e, d)]);
    assert.ok(!out.includes(X), e.tagName + " " + JSON.stringify(e.attrs) + " gave " + out);
  }
  assert.ok(!JSON.stringify(sectionsOf({ querySelectorAll: (s) => root.querySelectorAll(s) }).map(({ label, context }) => [label, context])).includes(X));
  for (const id of ["own", "s", "g"]) assert.ok(!routeLabel("/x", "#" + id, d).includes(X), id);
});

test("combobox: one that is typed into is a text field; its value only where the product says so; a pick-only one says its choice", () => {
  const c = (e) => { const { type, value, len, filled } = controlOf(e); return [type, value, len ?? null, filled ?? null]; };
  assert.deepEqual(c(h("input", { role: "combobox", "aria-label": "City", value: "Lisbon" })), ["text", null, 6, true], "typed or picked, nobody can tell: the name only");
  assert.deepEqual(c(h("div", { role: "combobox", contenteditable: "true", "aria-label": "City" }, text("Lisbon"))), ["text", null, 6, true]);
  assert.deepEqual(c(h("input", { role: "combobox", "aria-label": "City", "data-signal-value": "", value: "Lisbon" })), ["select", "Lisbon", null, null]);
  assert.deepEqual(c(h("div", { role: "combobox", "aria-label": "City" }, text("Lisbon"))), ["select", "Lisbon", null, null]);
});

test("data-signal-value: any field gives its value, but never a password, a payment or an ignored one", () => {
  const v = (e) => { const { type, value, len, filled } = controlOf(e) || {}; return [type, value ?? null, len ?? null, filled ?? null]; };
  const X = "knee braces", area = h("textarea", {});
  area.value = X;
  assert.deepEqual(v(h("input", { type: "text", value: X })), ["text", null, 11, true]);                 // no mark: the name only
  assert.deepEqual(v(h("input", { type: "text", value: X, "data-signal-value": "" })), ["text", X, 11, true]);
  assert.deepEqual(v(h("input", { type: "search", value: X, "data-signal-value": "" })), ["text", X, 11, true]);
  assert.deepEqual(v(h("label", { "data-signal-value": "" }, h("input", { type: "email", value: X })).querySelector("input")), ["text", X, 11, true]);   // around it
  assert.deepEqual(v(h("label", { "data-signal-value": "" }, area).querySelector("textarea")), ["text", X, 11, true]);
  assert.deepEqual(v(h("div", { role: "textbox", contenteditable: "true", "data-signal-value": "" }, h("b", {}, text(X)))), ["text", X, 11, true]);
  assert.deepEqual(v(h("input", { type: "number", value: "3", "data-signal-value": "" })), ["value", "3", null, null]);   // a number as before
  assert.deepEqual(v(h("input", { type: "number", value: "3" })), ["text", null, 1, true]);
  for (const field of [
    h("label", { "data-signal-value": "" }, h("input", { type: "password", value: X })),
    h("label", { "data-signal-value": "" }, h("input", { type: "text", value: X, autocomplete: "cc-number" })),
    h("label", { "data-signal-value": "" }, h("input", { type: "text", value: X, name: "card_cvv" })),
    h("div", { "data-signal-value": "", "data-signal-ignore": "" }, h("input", { type: "text", value: X })),
    h("div", { "data-signal-value": "" }, h("div", { "data-signal-ignore": "" }, h("textarea", {}, text(X)))),
  ]) {
    const { el, ...c } = controlOf(field.querySelector("input, textarea")) || {};
    assert.ok(c.type && c.value == null, JSON.stringify(field.attrs));
    assert.ok(!JSON.stringify(c).includes(X), JSON.stringify(field.attrs));
  }
});

test("private text: a web component is no way around an ignored part or an editor that stands outside it", () => {
  const inside = (host, ...kids) => { const p = h("p", {}, ...kids); p.getRootNode = () => ({ host }); return p; };
  const pick = (el) => selectionOf({ document: doc(el), getSelection: () => ({ isCollapsed: false, rangeCount: 1, toString: () => "4711", getRangeAt: () => ({ commonAncestorContainer: el }), containsNode: () => false }) });
  const closed = h("my-card", { "data-signal-ignore": "" }), note = h("my-note", { role: "textbox" }), plain = h("my-card", {});
  const nested = h("my-line", {});
  nested.getRootNode = () => ({ host: closed });
  assert.equal(isIgnored(inside(closed, text("4711"))), true);
  assert.equal(isIgnored(inside(nested, text("4711"))), true, "a component in a component");
  assert.equal(isIgnored(inside(plain, text("4711"))), false);
  assert.equal(inEditor(inside(note, text("4711"))), true);
  assert.equal(pick(inside(note, text("4711"))), null);
  assert.equal(pick(inside(plain, text("4711"))).text, "4711");
});

const CARD = ["cc-name", "cc-given-name", "cc-additional-name", "cc-family-name", "cc-number", "cc-exp", "cc-exp-month", "cc-exp-year", "cc-csc", "cc-type"];

test("payment and password fields: every word of autocomplete counts, in any case, also under data-signal-value", () => {
  const X = "4711";
  for (const word of [...CARD, "current-password", "new-password"]) for (const autocomplete of [word, word.toUpperCase(), "billing " + word, "section-a shipping " + word, "username " + word + " webauthn", "section-b\n" + word, "section-b\t" + word]) {
    for (const tag of ["input", "textarea"]) {
      const field = h("label", { "data-signal-value": "" }, h(tag, { type: "text", value: X, autocomplete })).querySelector(tag);
      assert.equal(isIgnored(field), true, autocomplete);
      assert.equal(controlOf(field).value, null, autocomplete);
    }
    assert.equal(isIgnored(h("select", { autocomplete }, h("option", {}, text(X))).childNodes[0]), true, "and what is in it: " + autocomplete);
  }
  for (const autocomplete of ["on", "off", "email", "billing postal-code", "username webauthn", "country", "section-account email", "section-passwordreset email", "section-acc-home shipping street-address", "section-new-password-page email"]) {
    assert.equal(controlOf(h("input", { type: "text", value: X, autocomplete, "data-signal-value": "" })).value, X, autocomplete);
  }
});

test("payment and password fields: a name that says card number is enough, card alone is not", () => {
  const value = (name) => controlOf(h("input", { type: "text", value: "4711", name, "data-signal-value": "" })).value;
  for (const name of ["cardnumber", "cardNumber", "card-number", "payment[card_number]", "CardNum"]) assert.equal(value(name), null, name);
  for (const name of ["card", "postcard", "cardholder", "business_card_color", "number"]) assert.equal(value(name), "4711", name);
});

test("payment and password fields: a hint on the form hides the fields that have one, not the rest of the form", () => {
  const form = h("form", { autocomplete: "new-password" }, h("select", { name: "country" }), h("button", {}, text("Help")), h("input", { type: "password" }), h("input", { autocomplete: "cc-number" }));
  assert.deepEqual(form.childNodes.map(isIgnored), [false, false, true, true]);
  assert.equal(isIgnored(h("form", { autocomplete: "cc-number" }, h("input", {})).childNodes[0]), true, "a card word on the form still covers all of it, as before");
});

test("payment and password fields: what was private once stays private, whatever changed it", () => {
  const { win, doc } = fakeWindowDoc();
  let told, on = false;
  win.MutationObserver = class { constructor(fn) { told = fn; } observe(root, o) { on = root === doc && o.subtree && o.attributeOldValue && o.attributeFilter.join() === "type,autocomplete"; } disconnect() { on = false; } };
  const page = createPage(win, doc);
  assert.equal(on, true);
  const change = (from, name, now) => { const el = h("input", { type: "text", value: "4711", "data-signal-value": "", ...now }); told([{ target: el, attributeName: name, oldValue: from }]); return el; };
  for (const [from, name] of [["password", "type"], ["PASSWORD", "type"], ["billing CC-Number", "autocomplete"], ["current-password webauthn", "autocomplete"], ["section-b\nnew-password", "autocomplete"]]) {
    const field = change(from, name);
    assert.deepEqual([isIgnored(field), controlOf(field).value], [true, null], from);
  }
  for (const [from, name] of [["text", "type"], [null, "type"], ["section-passwordreset email", "autocomplete"], ["section-acc-home street-address", "autocomplete"]]) {
    assert.equal(controlOf(change(from, name)).value, "4711", String(from));
  }
  const form = h("form", { autocomplete: "off" }), first = h("input", { type: "text" }), second = h("input", { type: "text", autocomplete: "off" });
  form.localName = "form";
  told([{ target: first, attributeName: "type", oldValue: "email" }, { target: form, attributeName: "autocomplete", oldValue: "new-password" }, { target: second, attributeName: "autocomplete", oldValue: "cc-number" }]);
  assert.deepEqual([form, first, second].map(isIgnored), [false, false, true], "each change of a batch, and never the form");
  page.destroy();
  assert.equal(on, false);
});

test("ignored: an element may call anything of its own `matches`", () => {
  const box = h("div", { "data-signal-ignore": "" }, h("p", {}));
  const p = box.childNodes[0];
  p.closest = () => box;
  box.matches = [];
  assert.deepEqual([p, box].map(isIgnored), [true, true]);
});
