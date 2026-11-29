"""Find, for every {p:} token of the bank, the page of the new version of the book and the lines our words rest on.

usage: python -I tools/make_marks.py "<path>/ადამიანის ფიზიოლოგია.pdf"
writes tools/marks.json: {"<id>|<field>|<n>": [page, "~x.y.w.h~page:x.y.w.h"]}, read by build_data.py.
Our words are the text before the token; when a field holds little more than page tokens (E: {p:92}, {p:112-113}),
they are the model answer of an open question or the stem and the right option of a test.
A token without a found place gets the first page of its range and no marked lines.
"""
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
TOOLS = Path(__file__).parent
sys.path.insert(0, str(TOOLS))
import srcrefs  # noqa: E402
from locate import Locator  # noqa: E402

pagemap = {int(k): v for k, v in json.loads((TOOLS / "pagemap.json").read_text(encoding="utf-8")).items()}


def new_first(p):
    q = p
    while q not in pagemap:
        q -= 1
    return pagemap[q][1] if q != p else pagemap[p][0]


def new_last(p):
    q = p
    while q not in pagemap:
        q += 1
    return pagemap[q][0] if q != p else pagemap[p][1]


def items():
    out = {}
    for path in sorted(TOOLS.glob("bank_*.txt")):
        cur = None
        for line in path.read_text(encoding="utf-8").replace("\r", "").splitlines():
            if line.startswith("@"):
                cur = out.setdefault(line[1:].strip(), {"Q": "", "right": [], "fields": []})
            elif cur is None:
                continue
            elif line[:2] in ("Q:", "O:"):
                cur["Q"] = line[2:].strip()
            elif line.startswith("* "):
                cur["right"].append(line[2:].strip())
            elif re.match("[EANU]: ", line):
                cur["fields"].append((line[0], line[2:].strip()))
                if line[0] == "A":
                    cur["A"] = line[2:].strip()
    return out


def words(text):
    return len(re.findall("[ა-ჰ]{4,}", srcrefs.TAGS.sub("", srcrefs.PAGE.sub(" ", text))))


def rect_tail(page, rects):
    out = ""
    for pg, x, y, w, h in rects:
        out += "~" + (f"{pg}:" if pg != page else "") + f"{x}.{y}.{w}.{h}"
    return out


def main():
    loc = Locator(sys.argv[1])
    marks = {}
    n_all = n_hit = 0
    misses = []
    for iid, it in items().items():
        context = it["Q"] + " " + (it.get("A") or " ".join(it["right"]))
        for field, text in it["fields"]:
            for n, s, e, a, b in srcrefs.book_refs(text):
                n_all += 1
                na, nb = new_first(a), new_last(b)
                claim = srcrefs.claim_before(text, s, e)
                if words(claim) < 4:
                    claim = context + " " + srcrefs.PAGE.sub(" ", text)
                cov, rects = loc.find(na, nb, claim)
                if rects:
                    n_hit += 1
                    page = rects[0][0]
                    marks[f"{iid}|{field}|{n}"] = [page, rect_tail(page, rects)]
                else:
                    misses.append(f"{iid}|{field}|{n} {a}-{b} -> {na}-{nb} cov {cov:.2f}: {claim.strip()[:90]}")
    (TOOLS / "marks.json").write_text(json.dumps(marks, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"tokens {n_all}, places found {n_hit}")
    for m in misses:
        print("  no place:", m)


main()
