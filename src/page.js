/* intent — page: the browser side of the collectors' page interface.
 *
 * Target-first: a click, change or selection is described by the name of the thing
 * it landed on (data-signal, aria-label, <label>, text, title), never by where the
 * pointer was. Things with no name carry no meaning and are dropped. Password and
 * payment fields and anything marked data-signal-ignore are never read at all. What a person
 * writes in an editor (a text area, a contenteditable block, a textbox) is never a name, a
 * section or a selection either: in there only a data-signal of the page's own names a thing.
 *
 * The helpers below only need closest(), matches(), getAttribute(), tagName,
 * textContent, childNodes, querySelector(All) and getElementById, so they run in
 * Node against a small fake tree (test/page.test.js).
 */

const TEXT = "textarea,[role=textbox],[role=searchbox]";       // written in by what they are, also when switched to read only
const FIELD = TEXT + ",[role=spinbutton]";                      // so is a number, but nobody pastes a named thing into it

// what autocomplete says of a card or a password: whole words, in any case. A password word around a whole form only keeps the browser from filling it in
const HINTS = ['^="cc-" i]', '*=" cc-" i]', '*="\\a cc-" i]', '*="\\9 cc-" i]', '~="current-password" i]:not(form)', '~="new-password" i]:not(form)'].map((s) => "[autocomplete" + s).join();
const WAS_PRIVATE = /^password$|(^|\s)(cc-|(current|new)-password(\s|$))/i;      // the same, for what an attribute said before

export const SEL = Object.freeze({
  actionable: '[data-signal],a,button,summary,input[type=submit],input[type=button],input[type=reset],[role=button],[role=tab],[role=menuitem],[role=link],[role=option],[role=treeitem]',
  control: "input,select,textarea,[role=combobox],[role=listbox],[role=textbox],[role=searchbox],[role=slider],[role=spinbutton],[role=switch],[role=checkbox],[role=radio]",
  section: "[data-signal-section],section,article",
  heading: "h1,h2,h3,h4",
  ignore: HINTS + ',[data-signal-ignore],[type=password],[type=hidden],[name*="cardnum" i],[name*="card-num" i],[name*="card_num" i],[name*="cvv" i],[name*="cvc" i],[name*="ssn" i],[name*="secret" i]',
  editor: FIELD + ",[contenteditable]",
});

const INPUT_TYPES = {
  checkbox: "checkbox", radio: "radio", file: "file", range: "value", color: "value",
  number: "typed", date: "typed", "datetime-local": "typed", month: "typed", week: "typed", time: "typed",
};
const ROLE_TYPES = { slider: "value", spinbutton: "typed", switch: "checkbox", checkbox: "checkbox", radio: "radio" };

const ROOT = () => (typeof document !== "undefined" ? document : null);   // absent in Node: tests pass their own root
const norm = (s) => String(s ?? "").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/\s+/g, " ").trim();
const attr = (el, name) => { const v = el.getAttribute?.(name); return v && v.trim() ? norm(v) : ""; };

/** closest(), and on through the host when el is inside a web component: what is around the component holds for what is in it. */
function around(el, sel) {
  for (let e = el; e; e = e.getRootNode?.().host) { const hit = e.closest?.(sel); if (hit) return hit; }
  return null;
}
const once = new WeakSet();                                    // fields that were private before: a password its eye button shows, a card field that lost its hint
export const isIgnored = (el) => !!around(el, SEL.ignore) || once.has(el);

const over = (el) => el?.parentElement ?? el?.getRootNode?.().host;   // from the top of a component on to its host
/** Is el (inside) something a person writes in? A plain contenteditable="false" is an island in the text around it, so the search goes on. */
export function inEditor(el, fields = FIELD) {
  const sel = fields + ",[contenteditable]";
  for (let a = around(el, sel); a; a = around(over(a), sel)) {
    if (a.matches(fields) || !/^false$/i.test(a.getAttribute("contenteditable") || "")) return true;
  }
  return false;
}

/** What a thing says, without the parts nobody may read: ignored ones and what a person wrote. */
function saidText(node) {
  let out = "";
  for (const n of node.childNodes || []) {
    if (n.nodeType === 3) out += n.nodeValue;
    else if (n.nodeType === 1 && !n.matches?.(SEL.ignore) && !(n.matches?.(SEL.editor) && inEditor(n))) out += saidText(n);
  }
  return out;
}
const says = (el) => (!el || isIgnored(el) || inEditor(el) ? "" : norm(saidText(el)));

/** Text of a <label> without the options or default text of the control inside it. */
function ownText(node) {
  let out = "";
  for (const n of node.childNodes || []) {
    if (n.nodeType === 3) out += n.nodeValue;
    else if (n.nodeType === 1 && n.tagName !== "OPTION" && !n.matches?.(SEL.control + ",button," + SEL.ignore) && !inEditor(n)) out += ownText(n);
  }
  return out;
}

/** Does it stand in a text somebody writes? The buttons and the field inside a role="spinbutton" do not: they keep their names. */
const inText = (el) => inEditor(over(el), TEXT);

/** The name the page gave it outright. A person can paste an aria-label into a text, never a data-signal of the page. */
const given = (el) => attr(el, "data-signal") || (inText(el) ? "" : attr(el, "aria-label"));

/** The name of a thing: explicit label first, then what it says, then what it is called. */
export function labelOf(el, root = ROOT()) {
  if (!el || el.nodeType !== 1) return "";
  const explicit = given(el);
  if (explicit || inText(el)) return explicit;           // in a text somebody writes nothing else is a name
  const by = el.getAttribute?.("aria-labelledby");
  if (by) {
    const s = by.trim().split(/\s+/).map((id) => says(root.getElementById?.(id))).filter(Boolean).join(" ");
    if (norm(s)) return norm(s);
  }
  const tag = el.tagName || "";
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
    const lab = [...(el.labels || []), el.closest("label")].find((l) => l && !isIgnored(l) && !inEditor(l, TEXT));
    if (lab && norm(ownText(lab))) return norm(ownText(lab));
    if (tag === "INPUT" && /^(button|submit|reset)$/i.test(el.getAttribute("type") || "") && el.value) return norm(el.value);
  }
  const text = tag === "SELECT" ? "" : says(el);                // all its options together are no name
  if (text) return text;
  const img = [...(el.querySelectorAll?.("img[alt]") || [])].find((i) => !isIgnored(i) && !inEditor(i));
  if (img && attr(img, "alt")) return attr(img, "alt");
  if (attr(el, "title")) return attr(el, "title");
  if ((tag === "INPUT" || tag === "TEXTAREA") && attr(el, "placeholder")) return attr(el, "placeholder");
  if (attr(el, "name")) return attr(el, "name");
  const block = el.closest?.("[data-signal]");                    // an unnamed icon inside a named card still lands somewhere
  return block && block !== el ? attr(block, "data-signal") : "";
}

export function sectionLabel(el) {
  if (!el) return "";
  const explicit = given(el);
  if (explicit) return explicit;
  const marker = attr(el, "data-signal-section");
  if (marker && marker !== "true") return marker;
  for (const h of el.querySelectorAll?.(SEL.heading) || []) { const said = says(h); if (said) return said; }   // a heading somebody wrote in an editor names nothing
  return "";
}

/** Name of the section (or labelled block) around el. */
export function sectionOf(el, root = ROOT()) {
  const s = el?.closest?.(SEL.section);
  if (s) return sectionLabel(s) || null;
  const block = el?.closest?.("[data-signal]");
  return block && block !== el ? attr(block, "data-signal") || null : null;
}

/** The name of a choice group: a <fieldset> legend, an ARIA radiogroup, or the control's name. */
function groupOf(el) {
  const legend = el.closest("fieldset")?.querySelector("legend");
  if (says(legend)) return says(legend);
  const rg = el.closest("[role=radiogroup],[role=group]");
  if (rg) return (inText(rg) ? "" : attr(rg, "aria-label")) || attr(rg, "data-signal") || null;
  return inText(el) ? null : attr(el, "name") || null;
}

/** Describe a control by type, name and (for choices) the chosen option. Text fields report length only; their value
 *  too under data-signal-value (the product says it is a choice, not a secret): read when the field is committed, never
 *  on each key. A password or payment field, or one that is ignored, gives no value whatever marks it. */
export function controlOf(el, root = ROOT()) {
  const c = el?.closest?.(SEL.control);
  if (!c) return null;
  const tag = c.tagName || "";
  const role = attr(c, "role");
  let type = null;
  const open = !isIgnored(c) && !!around(c, "[data-signal-value]");       // the product says that this value is no secret
  const typedInto = tag === "INPUT" ? !open : tag === "TEXTAREA" || inEditor(c);   // a combobox somebody writes in: typed or picked, nobody can tell
  if (tag === "SELECT" || role === "listbox" || (role === "combobox" && !typedInto)) type = "select";
  else if (tag === "TEXTAREA" || role === "textbox" || role === "searchbox" || role === "combobox") type = "text";
  else if (tag === "INPUT") {
    const t = (c.getAttribute("type") || "text").toLowerCase();
    if (/^(button|submit|reset|hidden|image)$/.test(t)) return null;   // buttons are actions; hidden is nothing
    type = INPUT_TYPES[t] ?? "text";
  }
  else type = ROLE_TYPES[role] ?? null;
  const typed = type === "typed";
  if (typed) type = open ? "value" : "text";          // a number or a date somebody typed: its value only where the product says so
  if (!type) return null;

  const out = { el: c, type, label: labelOf(c, root), value: null, context: sectionOf(c, root) };
  if (type === "select") out.value = tag === "SELECT" ? says(c.selectedOptions?.[0]) : tag === "INPUT" ? norm(c.value) : says(c);
  else if (type === "radio") { out.value = out.label; out.group = groupOf(c); out.context = out.group || out.context; }
  else if (type === "checkbox") { out.value = tag === "INPUT" ? !!c.checked : c.getAttribute("aria-checked") === "true"; out.group = groupOf(c); }
  else if (type === "value") out.value = tag === "INPUT" ? c.value ?? "" : (attr(c, "aria-valuetext") || c.getAttribute("aria-valuenow") || "");
  if (type === "text") {
    out.len = tag === "INPUT" || tag === "TEXTAREA" ? String(c.value ?? "").length : role === "spinbutton" ? (attr(c, "aria-valuetext") || attr(c, "aria-valuenow")).length : norm(c.textContent).length;
    out.filled = out.len > 0;
    if (typed) out.draft = false;                                // one key can empty a date: that is no text written and thrown away
    else if (open) out.value = tag === "INPUT" || tag === "TEXTAREA" ? String(c.value ?? "") : norm(saidText(c));   // words the product says are no secret: read on commit
  }
  return out;
}

/** What a click landed on. nav = an in-page view change (tab, anchor, data-signal-nav). */
/** A section is a place, not a control: only an explicit role or data-signal-nav makes it clickable. */
const sectionOnly = (a) => a.matches(SEL.section) && !a.matches("[role=button],[role=tab],[role=link],a,button,summary,[data-signal-nav]");
const INTERACTIVE = "a,button,input,select,textarea,summary,[role=button],[role=tab],[role=link],[role=menuitem],[role=option],[role=treeitem],[data-signal-nav]";
/** A named block that holds sections is a container (a panel, a page area): it gives them their context, it is not a thing to click. */
const containerOnly = (a) => !a.matches(INTERACTIVE) && a.matches("[data-signal]") && !!a.querySelector?.(SEL.section);

export function actionTarget(el, root = ROOT()) {
  let a = el?.closest?.(SEL.actionable);
  while (a && (sectionOnly(a) || containerOnly(a))) a = a.parentElement?.closest?.(SEL.actionable);   // a click inside a plain section or a named container lands on nothing
  if (!a) return null;
  if (controlOf(a, root)) return { control: true };
  const label = labelOf(a, root);
  if (!label) return null;
  const role = attr(a, "role");
  let nav = null;
  if (role === "tab") nav = "tab";
  else if (a.hasAttribute?.("data-signal-nav")) nav = "view";
  else if ((a.tagName || "") === "A" && /^#./.test(a.getAttribute("href") || "")) nav = "anchor";
  const out = { label, nav, context: sectionOf(a, root) };
  if (!nav && (a.tagName || "") === "A" && a.getAttribute("href")) out.link = true;   // a real link: the route change, if any, says it better
  if (nav === "tab") {
    const list = a.parentElement?.closest?.("[role=tablist]");
    const name = list ? labelOf(list, root) : "";
    if (name) out.context = name;
  }
  if (nav === "anchor" && !inText(a)) {
    // named the way the route will be once the hash changes, so the two records merge into one
    out.label = routeLabel(placeOf(a.ownerDocument?.location), a.getAttribute("href"), root);
  }
  return out;
}

/** Sections worth watching for reading: only those with a name. */
export function sectionsOf(root = ROOT()) {
  const out = [];
  for (const s of root.querySelectorAll?.(SEL.section) || []) {
    if (isIgnored(s) || inEditor(s)) continue;             // a section inside an ignored subtree or a text somebody writes is not the person's doing
    const label = sectionLabel(s);
    if (label) out.push({ el: s, label, context: sectionOf(s.parentElement, root) });
  }
  return out;
}

/** The nameable thing under a resting pointer: the control or link, else the section. */
export function hoverTarget(el, root = ROOT()) {
  let a = el?.closest?.(SEL.actionable + "," + SEL.control);
  while (a && (sectionOnly(a) || containerOnly(a))) a = a.parentElement?.closest?.(SEL.actionable + "," + SEL.control);
  const label = a ? labelOf(a, root) : "";
  if (label) return { label, context: sectionOf(a, root) };
  const s = el?.closest?.(SEL.section);
  const sl = s ? sectionLabel(s) : "";
  return sl ? { label: sl, context: null } : null;
}

/** Where the page is. A page opened from the disk (a double click, a desktop app, a phone's file manager) has the person's own folders for an address, a data: page its own text: never a place. */
const placeOf = (loc) => (/^(file|content|data|blob):$/.test(loc?.protocol) ? "/" : loc?.pathname ?? "/");

const plain = (s) => { s = s.replace(/%(?:25)*3([bdf])/gi, (_, c) => ({ b: ";", d: "=", f: "?" })[c.toLowerCase()]); try { return decodeURIComponent(s); } catch { return s; } };
/** An address without its values: what follows ";" or "?", and anything with "=" (the id of a visit, a search, a sign-in that came back with its token). */
const nameIn = (s) => { s = plain(s.split(/[;?]|%(?:25)*3[bf]/i)[0]); return s.includes("=") ? "" : s; };

/** "/docs/getting-started#refunds" -> "Docs › Getting started › Refunds"; "/" -> "Home"; a trailing file name is dropped. */
export function routeLabel(pathname = "/", hash = "", root = ROOT()) {
  const pretty = (s) => { s = s.replace(/[-_]+/g, " ").trim(); return s ? s[0].toUpperCase() + s.slice(1) : ""; };
  let segs = pathname.split("/").map(nameIn).filter(Boolean).map(pretty);
  if (segs.length > 1 && /\.\w{1,5}$/.test(segs[segs.length - 1])) segs.pop();
  const whole = hash.replace(/^#/, ""), byId = (id) => id && root?.getElementById?.(id);
  let h = whole.replace(/^\/+/, "");
  const i = h.search(/[#;?=]|%(?:25)*3[bdf]/i), views = (s) => nameIn(s).split("/").filter(Boolean).map(pretty);
  if (h[i] === "#" && !byId(plain(h))) { segs = segs.concat(views(h.slice(0, i))); h = h.slice(i + 1).replace(/^\/+/, ""); }   // "#/faq#refunds": a view named after the #, then a place in it
  if (h) {
    const target = [whole, plain(whole), h, plain(h), nameIn(h), nameIn(h).replace(/\/+$/, "")].map(byId).find(Boolean);   // "é" is %C3%A9 in an address
    const head = target && (target.matches?.(SEL.heading) ? target : target.querySelector?.(SEL.heading));
    const hidden = [target, head].some((e) => e && (isIgnored(e) || inEditor(e))) || (head && !says(head) && head.querySelector?.(SEL.ignore + "," + SEL.editor));   // an id is often made from the heading
    if (!hidden) segs = segs.concat(says(head) ? [says(head)] : views(h));
  }
  return segs.filter(Boolean).join(" › ") || "Home";
}

const NO_TEXT = /^(checkbox|radio|button|submit|reset|file|range|color|image)$/i;   // inputs that hold no words of their own

/** Does the selection sit in, or touch, an ignored part or an editor? */
const crosses = (sel, el, inside) => isIgnored(el) || inEditor(el) || [...((inside.querySelectorAll ? inside : el)?.querySelectorAll?.(SEL.ignore + "," + SEL.editor) || [])].some((n) => n.tagName !== "INPUT" && (n.matches(SEL.ignore) || inEditor(n)) && sel.containsNode?.(n, true));

export function selectionOf(win = (typeof window !== "undefined" ? window : null)) {
  const sel = win.getSelection?.();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const text = norm(sel.toString());
  if (text.length < 2 || text.length > 400) return null;        // a stray mark, or select-all
  let field = win.document.activeElement;
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
  if (field && /^(INPUT|TEXTAREA)$/.test(field.tagName) && !NO_TEXT.test(attr(field, "type"))) return null;   // browsers differ in what they say of a selection inside a field
  const nodes = Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i).commonAncestorContainer);
  const els = nodes.map((n) => (n.nodeType === 1 ? n : over(n) ?? win.document.documentElement));   // all of a component: its host
  if (els.some((e, i) => crosses(sel, e, nodes[i]))) return null;            // their own words, or a span over a part nobody may read
  const el = els[0];
  return { text, container: el, context: sectionOf(el, win.document) };
}

/** Bind the helpers above to a real window/document. */
export function createPage(win = (typeof window !== "undefined" ? window : null), doc = win?.document) {
  const routeFns = new Set();
  const watched = new Map();
  let io = null, lastKey = null, poll = null;
  const orig = {};

  const key = () => doc.location.pathname + doc.location.hash;
  function checkRoute() {
    const k = key();
    if (k === lastKey) return;
    lastKey = k;
    for (const fn of routeFns) fn(k);
  }
  for (const name of ["pushState", "replaceState"]) {
    orig[name] = win.history[name];
    win.history[name] = function (...args) { const r = orig[name].apply(this, args); checkRoute(); return r; };
  }
  win.addEventListener("hashchange", checkRoute);
  win.addEventListener("popstate", checkRoute);
  poll = win.setInterval(checkRoute, 500);                       // frameworks that kept the original history methods
  lastKey = key();

  const changed = win.MutationObserver && new win.MutationObserver((list) => {     // told right after the change, whatever made it: a click, a key, a script
    for (const m of list) if (m.target.localName !== "form" && WAS_PRIVATE.test(m.oldValue)) once.add(m.target);
  });
  changed?.observe(doc, { subtree: true, attributeFilter: ["type", "autocomplete"], attributeOldValue: true });

  const moveType = "PointerEvent" in win ? "pointermove" : "mousemove";
  return {
    now: () => win.performance?.now?.() ?? Date.now(),
    on(type, fn) {
      const h = (e) => fn({
        type: e.type, target: e.target, key: e.key, ctrl: !!e.ctrlKey, meta: !!e.metaKey, alt: !!e.altKey,
        pointerType: e.pointerType, inputType: e.inputType,
        hover: e.pointerType === "mouse" || e.pointerType === "pen" || (e.type === "mousemove" && !e.pointerType),
      });
      doc.addEventListener(type === "pointermove" ? moveType : type, h, { capture: true, passive: true });
      return () => doc.removeEventListener(type === "pointermove" ? moveType : type, h, true);
    },
    onRoute(fn) { routeFns.add(fn); return () => routeFns.delete(fn); },
    every(ms, fn) { const id = win.setInterval(fn, ms); return () => win.clearInterval(id); },
    soon: (fn, ms) => win.setTimeout(fn, ms),
    cancel: (h) => win.clearTimeout(h),
    isIgnored,
    actionTarget: (el) => actionTarget(el, doc),
    control: (el) => controlOf(el, doc),
    formOf: (el) => el?.form ?? (el?.tagName === "FORM" ? el : null) ?? null,
    formLabel: (form) => (isIgnored(form) ? "" : inText(form) ? attr(form, "data-signal") : attr(form, "aria-label") || attr(form, "data-signal") || attr(form, "name")),
    route: () => routeLabel(placeOf(doc.location), doc.location.hash, doc),
    selection: () => selectionOf(win),
    sectionLabel: (el) => sectionOf(el, doc),
    sections: () => sectionsOf(doc),
    observe(el, fn) {
      if (!win.IntersectionObserver) return () => {};
      io ??= new win.IntersectionObserver((entries) => {
        for (const en of entries) watched.get(en.target)?.(en.isIntersecting);
      }, { rootMargin: "0px 0px -10% 0px", threshold: 0 });
      watched.set(el, fn);
      io.observe(el);
      return () => { watched.delete(el); io.unobserve(el); };
    },
    hoverTarget: (el) => hoverTarget(el, doc),
    activeField() {
      const a = doc.activeElement;
      return a && a.matches?.(SEL.control) ? a : null;
    },
    isVisible: () => doc.visibilityState !== "hidden",
    platformHint() {
      const mm = win.matchMedia?.bind(win);
      if (!mm) return "unknown";
      const coarse = mm("(any-pointer: coarse)").matches, hover = mm("(hover: hover)").matches;
      return coarse && hover ? "hybrid" : coarse ? "touch" : hover && mm("(pointer: fine)").matches ? "desktop" : "unknown";
    },
    destroy() {
      for (const name of ["pushState", "replaceState"]) win.history[name] = orig[name];
      win.removeEventListener("hashchange", checkRoute);
      win.removeEventListener("popstate", checkRoute);
      win.clearInterval(poll);
      io?.disconnect();
      changed?.disconnect();
      watched.clear();
      routeFns.clear();
    },
  };
}
