"""Build js/data.js (the EXAMS object the engine reads) and js/topics.js from the question bank.

usage: python -I tools/build_data.py
Sources (all in tools/):
  bank_*.txt   — question pool, one item per @id
  papers.txt   — which items each exam paper contains, in order. An optional 8th header field
                 holds comma-separated options: "ღია=2" (points of each open question, default 1),
                 "დრო=120" (time limit in minutes; default 1.5 per test + 2 per open-question point)
                 and "არქივი" (kept in data.js so saved sessions can still be reviewed, but not
                 shown in the menus). An id may end in "!", "?" or "+": see TICKET_NOTES.
                 A line "> short | full" under a header says why this paper differs from the others.
  pagemap.json — original book page → pages of the typeset edition
  topics.txt   — the lecturer's topics: what to read in the book for each, and which items ask it (its header explains
                 the syntax). Every item of the bank must be in exactly one topic.
Item syntax:
  Q: text         multiple-choice stem         O: text   open question
  * option        correct option                A: text   model answer
  - option        wrong option                  E: text   explanation (shown after the exam)
  N: text         note about a corrected answer key (appended to the explanation)
  U: text         why the answer is not known. Such an item has no correct option: it is shown
                  with a warning, its answer is null and it is worth 0 points
  {p:110} / {p:110-111} in E/N/A/U → "გვ. 110 (ახ. 155)" — Ioseliani, original page (typeset edition page).
                  It becomes a link to that place of the new version in the locked source reader (wyaro/):
                  the page and the marked lines come from marks.json (make_marks.py), else the first page.
  „deck“, სლ. N in E/N/A/U → every number links to that slide (tools/srcrefs.py lists the decks).
  **text** in E/N/A/U → bold.
The script stops on any malformed item, unknown id or duplicate option, and prints a summary.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import srcrefs  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
TOOLS = Path(__file__).parent
ROOT = TOOLS.parent
LETTERS = "აბგდევზ"
# Marks after an id in papers.txt: what a student must know about the origin of a question of the final
TICKET_NOTES = {
    "!": "ლექტორის ბილეთის ფოტოზე ეს ნომერი არ ჩანს: აქ წინა წლების კითხვაა.",
    "?": "ლექტორის ბილეთის ფოტოზე ამ ნომრის მხოლოდ პასუხები ჩანს: კითხვის ტექსტი წინა წლების ტესტიდანაა.",
    "+": "წინა წლების მასალებში ასეთი ღია კითხვა არ არის: ის წინა წლების სატესტო კითხვებისგანაა შედგენილი.",
}
TITLE = "ბიოლოგიური ფსიქოლოგია"

pagemap = {int(k): v for k, v in json.loads((TOOLS / "pagemap.json").read_text(encoding="utf-8")).items()}
MARKS_FILE = TOOLS / "marks.json"
marks = json.loads(MARKS_FILE.read_text(encoding="utf-8")) if MARKS_FILE.exists() else {}


def new_first(p):
    q = p
    while q not in pm_keys():
        q -= 1
    return pagemap[q][1] if q != p else pagemap[p][0]


def new_last(p):
    q = p
    while q not in pm_keys():
        q += 1
    return pagemap[q][0] if q != p else pagemap[p][1]


def pm_keys():
    return pagemap.keys()


def new_span(a, b):
    return new_first(a), new_last(b)


def page_label(a, b):
    na, nb = new_span(a, b)
    orig = f"{a}" if a == b else f"{a}–{b}"
    new = f"{na}" if na == nb else f"{na}–{nb}"
    return f"გვ. {orig} (ახ. {new})"


def expand(text, where=None):
    """Page tokens -> linked "გვ. 110 (ახ. 155)"; deck slides -> links; **bold** -> <strong>bold</strong>.
    where = "<id>|<field>" names the text for marks.json."""
    out, last = "", 0
    for n, s, e, a, b in srcrefs.book_refs(text):
        na, nb = new_span(a, b)
        page, rects = marks.get(f"{where}|{n}", [na, ""]) if where else [na, ""]
        out += text[last:s] + (f'<a class="src" href="{srcrefs.READER}#iosn-{page}{rects}" target="_blank" rel="noopener" '
                               f'title="იოსელიანი, ახალი ვერსია, გვ. {page}">{page_label(a, b)}</a>')
        last = e
    out = srcrefs.link_decks(out + text[last:])
    return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out)


def fail(msg):
    print("ERROR:", msg)
    sys.exit(1)


# ── parse the bank ─────────────────────────────────────────────
items = {}
for path in sorted(TOOLS.glob("bank_*.txt")):
    cur = None
    for no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.rstrip()
        if not line or line.startswith("#"):
            continue
        where = f"{path.name}:{no}"
        if line.startswith("@"):
            iid = line[1:].strip()
            if iid in items:
                fail(f"{where}: duplicate id @{iid}")
            cur = {"id": iid, "where": where, "q": [], "o": [], "a": [], "e": [], "n": [], "u": [], "opts": []}
            items[iid] = cur
            continue
        if cur is None:
            fail(f"{where}: text outside an item")
        tag, _, rest = line.partition(" ")
        if line.startswith(("Q:", "O:", "A:", "E:", "N:", "U:")):
            key = line[0].lower()
            cur[key].append(line[2:].strip())
        elif tag in ("*", "-"):
            cur["opts"].append((rest.strip(), tag == "*"))
        else:
            fail(f"{where}: unrecognised line: {line[:60]}")

for iid, it in items.items():
    w = it["where"]
    if len(it["q"]) + len(it["o"]) != 1:
        fail(f"{w}: @{iid} must have exactly one Q: or O:")
    if it["q"]:
        if len(it["opts"]) < 2:
            fail(f"{w}: @{iid} has fewer than 2 options")
        if it["u"] and any(c for _, c in it["opts"]):
            fail(f"{w}: @{iid} has U: (answer not known) and a correct option")
        if not it["u"] and not any(c for _, c in it["opts"]):
            fail(f"{w}: @{iid} has no correct option")
        texts = [t for t, _ in it["opts"]]
        if len(set(texts)) != len(texts):
            fail(f"{w}: @{iid} has duplicate options")
        if it["a"]:
            fail(f"{w}: @{iid} is multiple-choice but has A:")
    else:
        if len(it["a"]) != 1:
            fail(f"{w}: @{iid} open question needs exactly one A:")
        if it["opts"]:
            fail(f"{w}: @{iid} open question has options")
        if it["u"]:
            fail(f"{w}: @{iid} open question has U:")
    if len(it["e"]) > 1 or len(it["n"]) > 1 or len(it["u"]) > 1:
        fail(f"{w}: @{iid} has more than one E:, N: or U:")


def explain(it):
    parts = []
    if it["e"]:
        parts.append(expand(it["e"][0], it["id"] + "|E"))
    if it["n"]:
        parts.append("⚠️ გასაღების შესწორება: " + expand(it["n"][0], it["id"] + "|N"))
    if it["u"]:
        parts.append("⚠️ პასუხი დაუდასტურებელია. " + expand(it["u"][0], it["id"] + "|U"))
    return "<br>".join(parts) or None


# ── parse the papers ───────────────────────────────────────────
papers = []
cur = None
for no, raw in enumerate((TOOLS / "papers.txt").read_text(encoding="utf-8").splitlines(), 1):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    if line.startswith("==="):
        f = [x.strip() for x in line[3:].split("|")]
        if len(f) not in (7, 8):
            fail(f"papers.txt:{no}: header needs 7 fields (8th, optional: options)")
        open_score, hidden, set_minutes = 1, False, None
        for opt in (f[7].split(",") if len(f) == 8 else []):
            opt = opt.strip()
            m = re.fullmatch(r"ღია=(\d+)", opt)
            t = re.fullmatch(r"დრო=(\d+)", opt)
            if m and int(m.group(1)) >= 1:
                open_score = int(m.group(1))
            elif t and int(t.group(1)) >= 1:
                set_minutes = int(t.group(1))
            elif opt == "არქივი":
                hidden = True
            else:
                fail(f"papers.txt:{no}: unknown option {opt!r} (ღია=N, დრო=N, არქივი)")
        cur = {"key": f[0], "group": f[1], "order": int(f[2]), "variant": f[3], "vorder": int(f[4]),
               "label": f[5], "date": f[6], "open_score": open_score, "minutes": set_minutes, "hidden": hidden, "ids": [], "notes": {}}
        papers.append(cur)
        continue
    if line.startswith(">"):
        cur["about"] = [x.strip() for x in line[1:].split("|")]
        if len(cur["about"]) != 2:
            fail(f"papers.txt:{no}: needs > short | full")
        continue
    for tok in line.split():
        iid = tok.rstrip("".join(TICKET_NOTES))
        if iid not in items:
            fail(f"papers.txt:{no}: unknown id {iid}")
        if iid in cur["ids"]:
            fail(f"papers.txt:{no}: {iid} repeated in {cur['key']}")
        cur["ids"].append(iid)
        if tok != iid:
            if tok[len(iid):] not in TICKET_NOTES:
                fail(f"papers.txt:{no}: unknown mark in {tok}")
            cur["notes"][iid] = TICKET_NOTES[tok[len(iid):]]

# ── build EXAMS ────────────────────────────────────────────────
exams = {}
used = set()
for p in papers:
    qs = []
    n_mcq = n_open = 0
    for num, iid in enumerate(p["ids"], 1):
        it = items[iid]
        used.add(iid)
        q = {"id": f"{p['key']}-{num}", "bank": iid, "num": num, "score": 1,
             "img": None, "stmts": None, "table": None, "items": [], "note": p["notes"].get(iid), "explain": explain(it)}
        if it["q"]:
            n_mcq += 1
            q["type"] = "mcq"
            q["text"] = it["q"][0]
            q["choices"] = [f"{LETTERS[i]}) {t}" for i, (t, _) in enumerate(it["opts"])]
            q["answer"] = "|".join(LETTERS[i] for i, (_, c) in enumerate(it["opts"]) if c) or None
            q["single_answer"] = None
            if it["u"]:
                q["score"] = 0
                q["note"] = " ".join(filter(None, [
                    q["note"], "ამ კითხვის პასუხი არც წიგნშია და არც ლექტორის პრეზენტაციებში. ქულა არ ითვლება."]))
        else:
            n_open += 1
            q["type"] = "open"
            q["text"] = it["o"][0]
            q["choices"] = None
            q["answer"] = None
            q["single_answer"] = expand(it["a"][0], it["id"] + "|A")
            q["score"] = p["open_score"]
        qs.append(q)
    # 1.5 min per test, 2 min per point of an open question, unless papers.txt sets დრო=N
    minutes = round((n_mcq * 1.5 + n_open * 2 * p["open_score"]) / 5) * 5
    minutes = max(minutes, 10)
    duration = f"{minutes} წთ"
    if p["minutes"]:
        minutes = p["minutes"]
        hours, rest = divmod(minutes, 60)
        duration = " ".join(([f"{hours} სთ"] if hours else []) + ([f"{rest} წთ"] if rest else []))
    # the same reading as examSeconds() in js/app.js
    shown = sum(int(n) * (60 if u == "სთ" else 1) for n, u in re.findall(r"(\d+)\s*(სთ|წთ)", duration))
    if shown != minutes:
        fail(f"{p['key']}: duration {duration!r} reads as {shown} min, not {minutes}")
    exams[p["key"]] = {
        "year": p["group"], "order": p["order"], "variant": p["variant"], "vorder": p["vorder"],
        "variantLabel": p["label"], "title": TITLE, "date": p["date"],
        "maxScore": sum(q["score"] for q in qs), "duration": duration, "logo": None, "questions": qs,
    }
    if p["hidden"]:
        exams[p["key"]]["hidden"] = True
    if "about" in p:
        exams[p["key"]]["about"] = p["about"]

out = ROOT / "js" / "data.js"
body = json.dumps(exams, ensure_ascii=False, indent=1)
out.write_text(
    "// ============================================================\n"
    "// data.js — biological psychology exam questions (EXAMS)\n"
    "// Generated by tools/build_data.py from tools/bank_*.txt and tools/papers.txt.\n"
    "// Do not edit by hand: change the bank and rebuild.\n"
    "// ============================================================\n\n"
    f"const EXAMS = {body};\n",
    encoding="utf-8",
)

# ── the topics: weak spots and reading advice on the statistics page ──
topics, topic_of = [], {}
for no, raw in enumerate((TOOLS / "topics.txt").read_text(encoding="utf-8").splitlines(), 1):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    where = f"topics.txt:{no}"
    f = [x.strip() for x in line.lstrip("= ").split("|")]
    if line.startswith("==="):
        topics.append({"key": f[0], "title": f[1], "read": []})
        continue
    if len(f) != 3 or not topics:
        fail(f"{where}: needs pages | title | ids under a topic")
    m = re.fullmatch(r"(\d+)(?:-(\d+))? > (\d+)(?:-(\d+))?", f[0])
    if m:
        a, ea = int(m.group(1)), int(m.group(3))
        b, eb = int(m.group(2) or a), int(m.group(4) or ea)
        if not (pagemap[a][0] <= ea <= eb <= pagemap[b][1]):
            fail(f"{where}: pages {f[0]} do not agree with pagemap.json")
        label = f"გვ. {a}" + (f"–{b}" if b != a else "") + f" (ახ. {ea}" + (f"–{eb}" if eb != ea else "") + ")"
        ref = (f'<a class="src" href="{srcrefs.READER}#iosn-{ea}" target="_blank" rel="noopener" '
               f'title="იოსელიანი, ახალი ვერსია, გვ. {ea}">{label}</a>')
    else:
        ref = srcrefs.link_decks(f"პრეზენტაცია {f[0]}")
        if "<a " not in ref:
            fail(f"{where}: neither pages nor a known presentation: {f[0]}")
    read = topics[-1]["read"]
    for iid in f[2].split():
        if iid not in items:
            fail(f"{where}: unknown id {iid}")
        t, rows = topic_of.setdefault(iid, (len(topics) - 1, []))
        if t != len(topics) - 1:
            fail(f"{where}: {iid} is already in the topic {topics[t]['key']}")
        rows.append(len(read))
    # a book heading stands in quotes, our hint after it does not: „heading“ (hint)
    read.append(re.sub(r"^(.*?)( \([^()]*\))?$", rf"იოსელიანი, „\1“\2, {ref}", f[1]) if m else f"{ref} — {f[1]}")
if set(items) - set(topic_of):
    fail(f"topics.txt: no topic for {sorted(set(items) - set(topic_of))}")
(ROOT / "js" / "topics.js").write_text(
    "// Generated by tools/build_data.py from tools/topics.txt. Do not edit by hand.\n"
    "// TOPICS: what to read for each topic of the lecturer's list. TOPIC_OF: bank id -> [topic, [its readings]].\n"
    f"const TOPICS = {json.dumps(topics, ensure_ascii=False, indent=1)};\n"
    f"const TOPIC_OF = {json.dumps(topic_of, ensure_ascii=False)};\n",
    encoding="utf-8", newline="\n")

n_items = len(items)
unused = sorted(set(items) - used)
mcq = sum(1 for it in items.values() if it["q"])
multi = [iid for iid, it in items.items() if it["q"] and sum(c for _, c in it["opts"]) > 1]
notes = [iid for iid, it in items.items() if it["n"]]
unkeyed = [iid for iid, it in items.items() if it["u"]]
disputed = [iid for iid, it in items.items() if it["e"] and "სადავოა" in it["e"][0]]
print(f"bank: {n_items} items ({mcq} multiple-choice, {n_items - mcq} open); papers: {len(papers)}")
for p in papers:
    e = exams[p["key"]]
    nm = sum(1 for q in e["questions"] if q["type"] == "mcq")
    tag = " [არქივი]" if p["hidden"] else ""
    print(f"  {p['key']:6} {p['group']} · {p['label']}: {nm} ტესტი + {len(e['questions']) - nm} ღია, {e['duration']}{tag}")
print("unused items:", unused or "none")
print("multi-answer:", multi)
print("key corrections (N:):", len(notes), notes)
print("answer not known (U:):", unkeyed or "none")
print("disputed:", disputed)
print(f"topics: {len(topics)}, readings: {sum(len(t['read']) for t in topics)}")
print("written:", out, out.stat().st_size, "bytes")
print("next: python -I tools/make_pdf.py (the PDF files of the start page hold the same questions)")
