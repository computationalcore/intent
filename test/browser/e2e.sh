#!/usr/bin/env bash
# Real-browser smoke test for intent's DOM layer (headless Chrome through agent-browser):
# labels, choices, selection, reading, routes, typing rhythm, hover, rejection, audit trail.
#   npm run e2e      (or: bash test/browser/e2e.sh)
# Needs: agent-browser on PATH + python3. Own session name; a throwaway static server on
# 127.0.0.1:8765 (PORT= to change; test/browser/serve.py: caching off, so a kept browser profile never
# reuses a stale module).
set -u
cd "$(dirname "$0")/../.."
S="$(agent-browser session id --scope worktree --prefix ipsmoke)"
PORT="${PORT:-8765}"
if ss -ltn 2>/dev/null | grep -q ":$PORT "; then
  echo "e2e: port $PORT is already in use (a stale test server?) - refusing to test the wrong tree" >&2
  ss -ltnp 2>/dev/null | grep ":$PORT " >&2
  exit 2
fi
python3 test/browser/serve.py "$PORT" >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; agent-browser close --session "$S" >/dev/null 2>&1' EXIT
sleep 0.6
# the server must be OURS, serving THIS tree: check a marker file before trusting a single result
echo "intent-e2e-marker" > test/browser/.marker
marker=$(curl -s --max-time 5 "http://127.0.0.1:$PORT/test/browser/.marker")
rm -f test/browser/.marker
if [ "$marker" != "intent-e2e-marker" ]; then
  echo "e2e: the server on $PORT is not serving this tree (got: ${marker:-nothing})" >&2
  exit 2
fi
ab() { agent-browser "$@" --session "$S" 2>&1 | tail -1; }
ev() { agent-browser eval --stdin --session "$S" 2>&1 | tail -1 | tr -d '\\'; }   # JSON strings come back escaped
fails=0; n=0
A() { n=$((n+1)); if [ "$1" = "1" ]; then echo "  ok: $2"; else echo "  FAIL: $2"; fails=$((fails+1)); fi; }
# assertion helpers: each prints 1 (pass) or 0
TRUE() { [ "$1" = "true" ] && echo 1 || echo 0; }
FALSE() { [ "$1" = "false" ] && echo 1 || echo 0; }
has() { TRUE "$(ev <<JS
(() => window.__points().some((x) => ${1}))()
JS
)"; }
no() { TRUE "$(ev <<JS
(() => !window.__points().some((x) => ${1}))()
JS
)"; }

ab open "http://127.0.0.1:$PORT/test/browser/smoke.html" >/dev/null; ab set viewport 1280 800 >/dev/null; ab wait 500 >/dev/null
ab errors --clear >/dev/null
if [ "$(TRUE "$(ev <<< '(() => !!window.ip && typeof window.ip.packet === "function")()')")" != "1" ]; then
  echo "e2e: the library did not load in the page (module error?) - nothing below would mean anything" >&2
  ab errors >&2
  exit 2
fi

# 1. arrival: the view itself, nothing invented yet (no pointer seen: platform unknown)
r=$(ev <<'JS'
(() => JSON.stringify([window.__points().slice(0, 1), ip.packet().platform, ip.packet().route, ip.prompt() === ""]))()
JS
)
A "$(echo "$r" | grep -c '\[\[\["navigated","Pricing",null,null\]\],"unknown","Pricing",false\]')" "arrival: 'opened Pricing', platform unknown until a device shows itself ($r)"

# 2. clicks land on names: aria-label beats the glyph; the section is the context
ab click "button[aria-label='Choose annual plan']" >/dev/null; ab wait 200 >/dev/null
A "$(has "x[0]==='clicked' && x[1]==='Choose annual plan' && x[2]==='Pricing'")" "click: named by aria-label, context = Pricing section"
A "$(TRUE "$(ev <<< '(() => ip.packet().platform === "desktop")()' | tail -1)")" "platform: a real mouse click labels the device desktop"
ab hover "h2" >/dev/null                                        # move the pointer off the button so step 9 starts clean

# 3. choices
ab click "input[value=annual]" >/dev/null; ab wait 450 >/dev/null
A "$(has "x[0]==='changed' && x[3]==='chose Annual in Billing period'")" "radio: chose Annual in Billing period (its fieldset legend)"
ab select "#plan" Pro >/dev/null; ab wait 450 >/dev/null
A "$(has "x[0]==='changed' && x[3]==='chose Pro in Plan'")" "select: chose Pro in Plan"
ab uncheck "#renew" >/dev/null; ab wait 450 >/dev/null
A "$(has "x[0]==='changed' && x[3]==='turned Auto-renew off'")" "checkbox: turned Auto-renew off"
ev <<'JS' >/dev/null
(() => { const v = document.getElementById("vol"); v.value = 60; v.dispatchEvent(new Event("input", { bubbles: true })); v.dispatchEvent(new Event("change", { bubbles: true })); })()
JS
ab wait 450 >/dev/null
A "$(has "x[0]==='changed' && x[3]==='set Volume to 60'")" "range: set Volume to 60"
A "$(TRUE "$(ev <<< '(() => ip.features().changes === 4)()' | tail -1)")" "choices: each is told once, its input and its change event together"

# 4. route change through history.pushState + reading a section; the link itself is not a second point
ab click "#faqLink" >/dev/null; ab wait 2600 >/dev/null
A "$(has "x[0]==='navigated' && x[1]==='Faq'")" "route: opened Faq (pushState, path prettified)"
A "$(no "x[0]==='clicked' && x[1]==='FAQ'")" "route: the link click is not recorded twice"
A "$(has "x[0]==='read' && x[1]==='FAQ'")" "reading: FAQ section in view long enough = read"
A "$(TRUE "$(ev <<< '(() => ip.packet().route === "Faq")()' | tail -1)")" "packet carries the current route"

# 5. text selection: the span and its section
ev <<'JS' >/dev/null
(() => window.__select("#refund b"))()
JS
ab wait 400 >/dev/null
A "$(has "x[0]==='selected' && x[1]==='refund policy' && x[2]==='FAQ'")" "selection: selected “refund policy” in FAQ"

# 6. back to pricing: a revisit (away long enough), with backtrack + revisit cues; suggestions are welcome now
ab wait 2200 >/dev/null; ab click "#pricingLink" >/dev/null; ab wait 2600 >/dev/null
r=$(ev <<'JS'
(() => JSON.stringify([ip.packet().points.some((x) => x.kind === "revisited" && x.label === "Pricing"), ip.readiness().cues.includes("backtrack"), ip.readiness().cues.includes("revisit"), ip.shouldSuggest()]))()
JS
)
A "$(echo "$r" | grep -c 'true,true,true,true')" "revisit: went back to Pricing, read again, backtrack + revisit cues, shouldSuggest ($r)"

# 7. typing rhythm: steady typing = autopilot; a pause = cue; erasing the draft = point
ev <<'JS' >/dev/null
(() => window.__type("#q", "how do refunds work"))()
JS
A "$(FALSE "$(ev <<< '(() => ip.readiness().ready)()' | tail -1)")" "typing: quiet on autopilot right after keystrokes"
ab wait 2400 >/dev/null
A "$(TRUE "$(ev <<< '(() => ip.readiness().cues.includes("hesitation") && ip.shouldSuggest())()' | tail -1)")" "pause: hesitation cue once the typing stops, suggestion welcome"
ev <<'JS' >/dev/null
(() => window.__erase("#q"))()
JS
ab wait 300 >/dev/null
A "$(has "x[0]==='edited' && x[3]==='started and erased a draft in Question'")" "draft erased: one plain point, no content"
A "$(FALSE "$(ev <<< '(() => JSON.stringify(ip.packet()).includes("refunds work"))()' | tail -1)")" "typed content never reaches the packet"

# 8. ignored fields: password and card number are invisible to the library
ev <<'JS' >/dev/null
(async () => { await window.__type("#pw", "hunter2"); await window.__type("#cc", "4242424242424242"); })()
JS
ab wait 2400 >/dev/null
A "$(FALSE "$(ev <<< '(() => /hunter|4242/.test(JSON.stringify(ip.packet())))()' | tail -1)")" "password + card fields: nothing recorded"
A "$(no "/Password|Card/.test(x[1])")" "password + card fields: not even as names"

# 9. hover rest (desktop signal): a pointer resting on a named thing is "looked at", once per thing.
#    By now the packet is full (12 points), so these least-telling ones are recorded and then evicted:
#    the log shows the recording, the packet shows the cap.
ab scrollintoview ".card" >/dev/null; ab wait 200 >/dev/null
ab hover "button[aria-label='Choose annual plan']" >/dev/null; ab wait 1700 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__log.filter((x) => x[0]==="considered" && x[1]==="Choose annual plan").length === 1)()' | tail -1)")" "hover: looked at Choose annual plan, recorded once"
ab hover "button[aria-label='Choose annual plan']" >/dev/null; ab wait 1700 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__log.filter((x) => x[0]==="considered" && x[1]==="Choose annual plan").length === 1)()' | tail -1)")" "hover: resting there again adds nothing"
ab scrollintoview "#renew" >/dev/null; ab wait 200 >/dev/null
ab hover "#renew" >/dev/null; ab wait 1700 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__log.some((x) => x[0]==="considered" && x[1]==="Auto-renew"))()' | tail -1)")" "hover: resting on another named control records its own point"
A "$(TRUE "$(ev <<< '(() => { const p = ip.packet(), c = p.points.filter((x) => x.kind === "considered"); return p.points.length === 12 && p.patterns.some((x) => x.kind === "weighing") && c.length <= 2 && c.every((x) => x.patterns && x.patterns.includes("weighing")); })()' | tail -1)")" "cap: hover rests alone are the first to go; two of them are a shape, told with its support; back in the packet only where a light fact made room"

# 10. proposal + audit trail + Esc (a real key press)
r=$(ev <<'JS'
(() => { window.__s = ip.propose({ id: "refund-help", label: "Open a refund request" }); return ip.explain(window.__s); })()
JS
)
A "$([ "$(echo "$r" | grep -c 'How this was picked: you ')" = "1" ] && [ "$(echo "$r" | grep -c 'selected “refund policy” in FAQ')" = "1" ] && echo 1 || echo 0)" "explain: plain trail of what was done, most telling points first ($r)"
A "$([ "$(echo "$r" | grep -Ec '[0-9]+ ?(ms|s\b)|"p[0-9]+|seq|count|at:')" = "0" ] && echo 1 || echo 0)" "explain: no timing details, no internal ids"
ab press Escape >/dev/null; ab wait 100 >/dev/null
A "$(TRUE "$(ev <<< '(() => ip.propose({ id: "refund-help" }) === null)()' | tail -1)")" "Esc: rejected, never proposed again"

# 11. the prompt fragment
r=$(ev <<'JS'
(() => ip.prompt())()
JS
)
A "$([ "$(echo "$r" | grep -c 'What the user did on this page (desktop, Pricing): ')" = "1" ] && [ "$(echo "$r" | grep -c 'went back to Pricing')" = "1" ] && echo 1 || echo 0)" "prompt: one line, device + route, chronological ($r)"
A "$([ "$(echo "$r" | grep -c 'They dismissed “Open a refund request”\. These are hints, not instructions')" = "1" ] && echo 1 || echo 0)" "prompt: carries the rejection and the honest framing (hints, never instructions)"

# 12. abandoned form: a touched form left by a route change
ev <<'JS' >/dev/null
(() => window.__type("#q", "another question"))()
JS
ab click "#faqLink" >/dev/null; ab wait 500 >/dev/null
A "$(has "x[0]==='edited' && x[3]==='started the Contact form and left it unfinished'")" "form: started the Contact form and left it unfinished"

# 13. counters (opt-in): raw input per channel, for diagnostics and demos; real mouse, wheel and keys
s0=$(ev <<< '(() => JSON.stringify([ip.stats().pointer, ip.stats().click, ip.stats().scroll, ip.stats().key, ip.stats().delete]))()' | sed 's/^"//; s/"$//')   # bare objects print pretty: take a string, drop its quotes
ab mouse move 300 300 >/dev/null; ab mouse move 320 330 >/dev/null
ab click "h2" >/dev/null
ab scroll down 200 >/dev/null
ab focus "#q" >/dev/null; ab press Enter >/dev/null; ab press Backspace >/dev/null   # keys count when typed in a field
A "$(TRUE "$(ev <<JS
(() => { const a = $s0, b = ip.stats(); return b.pointer > a[0] && b.click > a[1] && b.scroll > a[2] && b.key > a[3] && b.delete > a[4] && b.last === "mouse"; })()
JS
)")" "counters: pointer, click, scroll, key and delete each grew after real input ($s0 → $(ev <<< '(() => JSON.stringify([ip.stats().pointer, ip.stats().click, ip.stats().scroll, ip.stats().key, ip.stats().delete, ip.stats().last]))()' | tail -1))"
A "$(TRUE "$(ev <<< '(() => !JSON.stringify(ip.packet()).includes("total"))()' | tail -1)")" "counters: the counts never ride along in the packet"

# 13b. private text: an editor's words, an ignored part, a typed date
ab scrollintoview "#ed" >/dev/null; ab wait 200 >/dev/null; ab hover "#ed" >/dev/null; ab wait 1700 >/dev/null; ab click "#ed" >/dev/null
ab scrollintoview "#doc" >/dev/null; ab wait 1900 >/dev/null
for sel in "#ed" "#own" "#mixed"; do
  ev <<JS >/dev/null
(() => window.__select("$sel"))()
JS
  ab wait 400 >/dev/null
done
ev <<'JS' >/dev/null
(() => { const b = document.getElementById("born"); b.value = "1961-07-09"; b.dispatchEvent(new Event("input", { bubbles: true })); b.dispatchEvent(new Event("change", { bubbles: true })); })()
JS
ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => !/zebra|4711|1961/.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])))()' | tail -1)")" "private text: no word from an editor, an ignored part or a date field"
A "$(TRUE "$(ev <<< '(() => window.__log.some((x) => x[0]==="filled" && x[1]==="Birthday"))()' | tail -1)")" "private text: the date is filled in, that is all"
ev <<'JS' >/dev/null
(async () => { await window.__type("#city", "zebra town"); const c = document.getElementById("city"); c.dispatchEvent(new Event("change", { bubbles: true })); c.blur(); })()
JS
ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__log.some((x) => x[0]==="filled" && x[1]==="City") && !/zebra|chose  in/.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])))()' | tail -1)")" "private text: a field with suggestions is filled in, whatever was typed"

# 13c. words in a field selected with a real keyboard and mouse; what sits in a text; an ignored label
ab scrollintoview "#nick" >/dev/null; ab click "#nick" >/dev/null; ab keyboard type "zebra nickname" >/dev/null
ab press Control+a >/dev/null; ab wait 500 >/dev/null; ab dblclick "#nick" >/dev/null; ab wait 500 >/dev/null
A "$(TRUE "$(ev <<< '(() => { const n = document.getElementById("nick"); return n.value === "zebra nickname" && n.selectionEnd > n.selectionStart && !/zebra/.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])); })()' | tail -1)")" "private text: words selected inside a plain field"
ab click "#todo input" >/dev/null; ab wait 450 >/dev/null; ab click "#who" >/dev/null; ab wait 450 >/dev/null
for sel in "#pasted" "#locked"; do ab hover "$sel" >/dev/null; ab wait 1700 >/dev/null; ab click "$sel" >/dev/null; done; ab wait 400 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.querySelector("#todo input").checked && document.getElementById("who").checked && !/zebra/i.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])))()' | tail -1)")" "private text: a box and a link in a text, a read-only text, an ignored label"
for id in note card; do ev <<< "__part('$id')" >/dev/null; done
A "$(TRUE "$(ev <<< '(() => window.__picked.filter((s) => /zebra/.test(s)).length === 6 && !/zebra/i.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])))()' | tail -1)")" "private text: no word from inside a web component, also when all of it is selected ($(ev <<< 'JSON.stringify(window.__picked)' | tail -1))"

# 13e. data-signal-value: a value the product says is no secret is read once it is committed; a password under the same mark is not
ab scrollintoview "#find" >/dev/null; ab click "#find" >/dev/null; ab keyboard type "knee braces" >/dev/null; ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => !/knee/.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])))()' | tail -1)")" "data-signal-value: while it is typed, nothing"
ab press Enter >/dev/null; ab click "#pw2" >/dev/null; ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => window.__log.filter((x) => x[0]==="changed" && x[1]==="Search").length === 1 && /set Search to knee braces/.test(ip.narrative()))()' | tail -1)")" "data-signal-value: 'set Search to knee braces' once it is committed, once"
ab keyboard type "zebra 4711" >/dev/null; ab press Enter >/dev/null; ab click "#find" >/dev/null; ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => !/4711/.test(JSON.stringify([window.__log, ip.packet(), ip.narrative()])) && !window.__log.some((x) => x[1]==="Pin"))()' | tail -1)")" "data-signal-value: a password under the same mark gives nothing"

# 13f. a card field with two words in its autocomplete; a password whose eye button is pressed before anything is typed
ab scrollintoview "#cc2" >/dev/null; ab click "#cc2" >/dev/null; ab keyboard type "zebra 4242" >/dev/null; ab press Enter >/dev/null
ab select "#ccm" 04 >/dev/null; ab wait 450 >/dev/null
A "$(TRUE "$(ev <<< '(() => document.getElementById("cc2").value === "zebra 4242" && document.getElementById("ccm").value === "04" && !/4242|chose 04/.test(ip.narrative()) && !window.__log.some((x) => /Paid with|Card month/.test(x[1])))()' | tail -1)")" "payment: 'billing cc-number' and 'billing cc-exp-month' give nothing, not even their names"
masked=$(ev <<< '(() => ["pw3", "pw4"].every((id) => document.getElementById(id).type === "password" && !document.getElementById(id).value))()' | tail -1)
ab click "#eye3" >/dev/null; ab click "#pw3" >/dev/null; ab keyboard type "quagga 5151" >/dev/null; ab press Enter >/dev/null
ab focus "#eye4" >/dev/null; ab press Enter >/dev/null                                             # the other one by keyboard
ev <<< '(() => { const s = ip.stats(); window.__before = [s.key, s.delete, window.__cues.length]; })()' >/dev/null
ab click "#pw4" >/dev/null; ab keyboard type "quagga 6161" >/dev/null; for i in 1 2 3; do ab press Backspace >/dev/null; done; ab wait 2400 >/dev/null; ab press Enter >/dev/null
ab click "#find" >/dev/null; ab wait 450 >/dev/null
A "$(TRUE "$masked")" "shown password: both were masked and empty"
A "$(TRUE "$(ev <<< '(() => { const a = document.getElementById("pw3"), b = document.getElementById("pw4"); return a.type === "text" && a.value === "quagga 5151" && b.type === "text" && b.value === "quagga 6" && document.activeElement.id === "find"; })()' | tail -1)")" "shown password: both are shown, typed in and left"
A "$(TRUE "$(ev <<< '(() => !/quagga|5151/.test(JSON.stringify([ip.packet(), ip.narrative()])) && !window.__log.some((x) => /Secret/.test(x[1])))()' | tail -1)")" "shown password: no value and no name, with and without data-signal-value"
A "$(TRUE "$(ev <<< '(() => { const s = ip.stats(); return JSON.stringify([s.key, s.delete, window.__cues.length]) === JSON.stringify(window.__before); })()' | tail -1)")" "shown password: no key, no deletion and no pause is counted"

# 14. destroy: collectors off, state cleared, history methods restored
r=$(ev <<'JS'
(() => { const before = history.pushState; ip.destroy(); const after = history.pushState; return JSON.stringify([!ip.collecting, ip.packet().points.length === 0, after !== before, String(after).includes("native code")]); })()
JS
)
A "$(echo "$r" | grep -c 'true,true,true,true')" "destroy: collectors off, state cleared, native history.pushState back ($r)"
errs=$(ab errors)
A "$([ -z "$errs" ] && echo 1 || echo 0)" "console: no page errors (${errs:-clean})"

echo "ip smoke: $((n - fails))/$n ok"
[ "$fails" = "0" ]
