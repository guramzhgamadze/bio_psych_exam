"""Page map of the Ioseliani book: original page -> [first, last] page of the typeset edition (Word book PDF).

usage: python -I -B pagemap_build.py <book.md> <edition.pdf> <out pagemap.json> [--compare old.json]

Every paragraph of a page section of the text copy (body text and figure captions; footnote texts are left out)
is reduced to letters and digits and looked up in the letters of the edition PDF: the body paragraphs in order,
the captions near the place where the text stands (a figure may float to the top of the page or to the next
page).  The first and last edition page that holds any of them make the range.  A paragraph that is not found
stops the run.
"""
import json
import re
import sys

import fitz

sys.stdout.reconfigure(encoding="utf-8")
KEEP = re.compile(r"[ა-ჰA-Za-z0-9]")
PAGE = re.compile(r"^=== PDF გვ\. (\d+) ===\s*$")


def letters(s):
    return "".join(KEEP.findall(s))


def sections(md):
    pages = {}
    cur = None
    for line in md.split("\n"):
        m = PAGE.match(line)
        if m:
            cur = int(m.group(1))
            pages[cur] = []
            continue
        if cur is None:
            continue
        s = line.strip()
        if not s or s.startswith("[^") or s.startswith("---") or s.startswith("|") or s.startswith("$$"):
            continue
        kind = "body"
        if s.startswith(">"):
            s = s.lstrip(">").strip()
            if not s or s.startswith("[ილუსტრაცია"):
                continue
            kind = "caption"
        s = re.sub(r"\[\^\d+\]", "", s)
        s = re.sub(r"<[^>]+>", "", s)
        s = re.sub(r"^\[\d+\] ", "", s)
        t = letters(s)
        if t:
            pages[cur].append((kind, t))
    return pages


def find(big, piece, start, limit):
    for k in (30, 20, 12):
        if len(piece) < k:
            continue
        a = big.find(piece[:k], start)
        if a < 0 or a - start > limit:
            continue
        b = big.find(piece[-k:], a)
        if b < 0 or b - a > 3 * len(piece) + 3000:
            continue
        return a, b + k - 1
    if len(piece) < 12:
        a = big.find(piece, start)
        if 0 <= a and a - start <= limit:
            return a, a + len(piece) - 1
    return None


def main():
    md = open(sys.argv[1], encoding="utf-8").read()
    doc = fitz.open(sys.argv[2])
    stream = []
    owner = []
    for i, pg in enumerate(doc, start=1):
        lines = [l for l in pg.get_text().split("\n") if l.strip()]
        # the page number (header line of the edition) is not part of the text flow
        if lines and lines[0].strip().isdigit():
            lines = lines[1:]
        if lines and lines[-1].strip().isdigit():
            lines = lines[:-1]
        t = letters(" ".join(lines))
        stream.append(t)
        owner.extend([i] * len(t))
    big = "".join(stream)
    secs = sections(md)
    out = {}
    pos = 0
    misses = []
    for n in sorted(secs):
        pages = []
        for kind, t in secs[n]:
            if kind == "body":
                hit = find(big, t, pos, 40000)
                if hit is None:
                    # inline formulas are set differently in Word: try the part before the first formula
                    head = re.split(r"(?:frac|cdot|lg|ln)", t)[0]
                    hit = find(big, head, pos, 40000) if len(head) >= 12 else None
                    if hit is None:
                        misses.append((n, "body", t[:40]))
                        continue
                pos = hit[0] + 1
            else:
                hit = find(big, t, max(0, pos - 15000), 60000)
                if hit is None:
                    misses.append((n, "caption", t[:40]))
                    continue
            pages += [owner[hit[0]], owner[hit[1]]]
        if pages:
            out[n] = [min(pages), max(pages)]
    json.dump({str(k): v for k, v in out.items()}, open(sys.argv[3], "w", encoding="utf-8"), indent=0)
    print("pages mapped:", len(out), "first", min(out), "last", max(out), "edition pages", doc.page_count)
    print("paragraphs not found:", len(misses))
    for m in misses:
        print("   ", m)
    if "--compare" in sys.argv:
        old = json.load(open(sys.argv[sys.argv.index("--compare") + 1], encoding="utf-8"))
        diff = [(k, old.get(str(k)), v) for k, v in out.items() if old.get(str(k)) != v]
        miss = [k for k in old if int(k) not in out]
        print("different from the old map:", len(diff), "; in the old map only:", miss)
        for d in diff[:40]:
            print("   ", d)


main()
