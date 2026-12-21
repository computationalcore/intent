"""Several runs of test/browser/model-check.sh side by side, counted.

    python3 test/browser/check-summary.py run1.txt run2.txt ...        # one block per run, then the totals over all runs

Counts what is on the "on table" / "step" / "adapter" lines of a run: the form each moment took on the page (step: the
reading and its step at once; guess: the reading to confirm; question: the model's own question; kept / agreed: the local
reading stayed), the confidence the model sent, the length of the reading, the step's act, and how often the adapter had
to hold an answer to the contract. A table, so that a prompt change can be read at a glance instead of eyeballed.
"""
import re
import statistics
import sys

HEAD = re.compile(r"^### (\d+)\. (.*?)  \[model call (.*?), waited (\d+)s\]")
ON = re.compile(r"^  on table  : (.*?) \| confidence: (\S+) \| words: (\d+) \| phase: (\S+) \| card shown: (\S+)")
STEP = re.compile(r"^  step      : (.*?) \| act: (\S+)")
ADAPT = re.compile(r"^  adapter   : (.*)$")
MODEL = re.compile(r"^  model     : (.*)$")
LOCAL = re.compile(r"^  local had : (.*)$")


def kind(note):
    if note.startswith("confidence"):
        return "confidence other than high or low"
    if "already settled" in note:
        return "already settled by the person (dropped)"
    if "no act the product performs" in note:
        return "no act the product performs (dropped)"
    if "replaced by the product" in note:
        return "step worded by the model (replaced)"
    if "question dropped" in note:
        return "question sent while sure (dropped)"
    return note


def parse(path):
    moments, cur = [], None
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        m = HEAD.match(line)
        if m:
            cur = {"n": int(m.group(1)), "title": m.group(2), "call": m.group(3), "waited": int(m.group(4))}
            moments.append(cur)
            continue
        if cur is None:
            continue
        if (x := MODEL.match(line)):
            cur["model"] = x.group(1)
        elif (x := LOCAL.match(line)):
            cur["local"] = x.group(1)
        elif (x := ON.match(line)):
            cur.update(reading=x.group(1), conf=x.group(2), words=int(x.group(3)), phase=x.group(4), shown=x.group(5) == "True")
        elif (x := STEP.match(line)):
            cur.update(step=x.group(1), act=x.group(2))
        elif (x := ADAPT.match(line)):
            cur["notes"] = [k.strip() for k in x.group(1).split(";")]
    return moments


def form(m):
    what = m.get("model", "")
    if what.startswith("ERROR"):
        return "error"
    if "kept out" in what:
        return "kept"
    if what.startswith("agreed"):
        return "agreed"
    if m.get("phase") == "ask":
        return "question"
    if m.get("phase") == "step":
        return "step"
    return "guess"


def main(files):
    every = []
    for f in files:
        ms = parse(f)
        every += ms
        print("== " + f.rsplit("/", 1)[-1])
        for m in ms:
            notes = m.get("notes", [])
            print("  %d. %-44s %-8s %-4s %2dw  %-22s %s" % (
                m["n"], m["title"][:44], form(m), m.get("conf", "-")[:4], m.get("words", 0), (m.get("act", "-") + (" (" + m.get("step", "")[:34] + ")" if m.get("step") and m.get("step") != "None" else ""))[:22],
                " | ".join(kind(n) for n in notes) or ""))
            if m.get("phase") == "ask" or form(m) == "guess":
                print("       %s %s" % ("ask:" if m.get("phase") == "ask" else "   ", m.get("reading", "")))
    rows = [m for m in every if m.get("words")]
    forms = {}
    for m in every:
        forms[form(m)] = forms.get(form(m), 0) + 1
    conf = {}
    for m in rows:
        conf[m["conf"]] = conf.get(m["conf"], 0) + 1
    acts = {}
    for m in every:
        if form(m) == "step" and m.get("act"):
            acts[m["act"]] = acts.get(m["act"], 0) + 1
    notes = {}
    for m in every:
        for n in m.get("notes", []):
            notes[kind(n)] = notes.get(kind(n), 0) + 1
    print("== over %d run(s): %d moments" % (len(files), len(every)))
    print("  form on the page      :", dict(sorted(forms.items())))
    print("  confidence sent       :", dict(sorted(conf.items())))
    print("  reading words         : median %s, longest %s" % (statistics.median([m["words"] for m in rows]) if rows else "-", max([m["words"] for m in rows], default="-")))
    print("  acts on shown steps   :", dict(sorted(acts.items())))
    print("  held to the contract  :", dict(sorted(notes.items())) or "never needed")
    print("  readings said to Pro  : %d of %d" % (sum(1 for m in rows if re.search(r"\bpro\b", m["reading"], re.I)), len(rows)))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
