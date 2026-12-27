"""Check the source links in js/data.js and js/topics.js against wyaro/manifest.json and the bank.

usage: python -I tools/check_links.py [data.js]   exit code 1 when something is wrong
- every link names a known source and a page (and marked pages) that exist;
- a book link opens a page of the new version that its label covers (ახ. first–last, or the page after it);
- a deck link opens the slide its number names;
- no "გვ. N" or "სლ. N" is left without a link;
- every {p:} token of the bank has become a link.
"""
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
data_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "js" / "data.js"
raw = data_path.read_text(encoding="utf-8")
exams = json.loads(raw[raw.index("const EXAMS = ") + 14:].rstrip().rstrip(";"))
manifest = json.loads((ROOT / "wyaro" / "manifest.json").read_text(encoding="utf-8"))
pages = {s["id"]: s["n"] for c in manifest["courses"] for s in c["sources"]}
A = re.compile(r'<a class="src" href="wyaro/#([a-z0-9]+)-(\d+)((?:~(?:\d+:)?\d+\.\d+\.\d+\.\d+)*)" target="_blank" rel="noopener"(?: title="[^"]*")?>([^<]+)</a>')
bad = []
n_links = 0
seen = set()
topics = (ROOT / "js" / "topics.js").read_text(encoding="utf-8")
topics = json.loads(topics[topics.index("const TOPICS = ") + 15:topics.index("];\n") + 1])
# the reading advice of the statistics page is checked like an explanation
exams["topics"] = {"questions": [{"bank": f"topic {t['key']} {n}", "explain": r} for t in topics for n, r in enumerate(t["read"])]}
for key, ex in exams.items():
    for q in ex["questions"]:
        for field in ("explain", "single_answer"):
            html = q.get(field) or ""
            if (q["bank"], field) in seen:
                continue
            seen.add((q["bank"], field))
            for m in A.finditer(html):
                n_links += 1
                sid, page, tail, label = m.group(1), int(m.group(2)), m.group(3), m.group(4)
                where = f"{q['bank']} {field}: {label}"
                if sid not in pages:
                    bad.append(f"{where}: unknown source {sid}")
                    continue
                if not 1 <= page <= pages[sid]:
                    bad.append(f"{where}: page {page} outside 1..{pages[sid]}")
                for t in tail.split("~")[1:]:
                    pg = int(t.split(":")[0]) if ":" in t else page
                    x, y, w, h = map(int, t.split(":")[-1].split("."))
                    if not 1 <= pg <= pages[sid] or not (0 <= x <= 1000 and 0 <= y <= 1000 and 0 < w <= 1000 and 0 < h <= 1000):
                        bad.append(f"{where}: bad mark {t}")
                if sid == "iosn":
                    lm = re.fullmatch(r"გვ\. (\d+)(?:–(\d+))? \(ახ\. (\d+)(?:–(\d+))?\)", label)
                    if not lm:
                        bad.append(f"{where}: book label not understood")
                    elif not int(lm.group(3)) <= page <= int(lm.group(4) or lm.group(3)) + 1:
                        bad.append(f"{where}: opens p. {page}, outside the label")
                else:
                    lm = re.fullmatch(r"(\d+)(?:\s*[–-]\s*(\d+))?", label)
                    if not lm or int(lm.group(1)) != page:
                        bad.append(f"{where}: deck link opens {page}, label {label}")
            rest = A.sub(" ", html)
            for m in re.finditer(r".{0,30}(?:გვ\.|სლ\.)\s*\d.{0,20}", rest):
                bad.append(f"{q['bank']} {field}: number without a link: {m.group(0)}")
bank_tokens = 0
for path in sorted((ROOT / "tools").glob("bank_*.txt")):
    for line in path.read_text(encoding="utf-8").splitlines():
        if re.match("[EANU]: ", line):
            bank_tokens += len(re.findall(r"\{p:\d+(?:-\d+)?\}", line))
book_links = sum(1 for (b, f) in seen for _ in [0]) and None
n_book = 0
counted = set()
for key, ex in exams.items():
    if key == "topics":      # its pages are written in topics.txt, not as {p:} tokens of the bank
        continue
    for q in ex["questions"]:
        for field in ("explain", "single_answer"):
            if (q["bank"], field) in counted:
                continue
            counted.add((q["bank"], field))
            n_book += len(re.findall(r'href="wyaro/#iosn-', q.get(field) or ""))
used = {q["bank"] for ex in exams.values() for q in ex["questions"]}
if n_book != bank_tokens:
    bad.append(f"book links {n_book} != page tokens in the bank {bank_tokens}")
for b in bad:
    print("  -", b)
print(f"links {n_links} (book {n_book}, page tokens in the bank {bank_tokens}); problems {len(bad)}")
sys.exit(1 if bad else 0)
