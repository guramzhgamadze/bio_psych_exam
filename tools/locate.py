"""Find the place in a source PDF that a sentence of ours rests on.

Locator(pdf).find(first, last, text) -> (score, [(page, x, y, w, h), ...])
Pages are 1-based PDF pages; rectangles are in thousandths of the page.  The search covers the cited pages and the top of
the page after them (a paragraph that starts on the cited page may end there).  No rectangle when nothing is close enough.
"""
import math
import re

import fitz

STOP = set(
    "და ან რა რას რომ რომელიც რომლის რომელსაც რომლებიც რომლებსაც რომელი რომლითაც არის არიან იყო აქვს აქვთ ხდება ეს ის ამ იმ ამას იმას მას მათ მათი მისი მის მათში "
    "ისინი იგი ამიტომ რადგან როცა თუ ასე ისე როგორც ისევე ასევე აგრეთვე მაგრამ ხოლო კი არა არც უფრო ძალიან მხოლოდ ყველა სხვა ერთი ორი სამი ოთხი ხუთი ერთ ორ სამ "
    "მაგ მაგალითად ანუ ესაა ესენი იმავე იგივე თითო ყოველი ზოგი ბევრი სურ ახ გვ სლ წიგნი წიგნის წიგნით სლაიდი სლაიდზე სლაიდის მიხედვით ნაბიჯი ნაწილი თვით თვითონ "
    "შემდეგ ჯერ მერე უკვე აღარ ვერ ხან ერთად შორის დროს გამო შესახებ მიმართ მიერ გარდა ზოგჯერ ხშირად ასახელებს ამბობს წერია უწოდებს უწოდებენ ჰქვია ეწოდება მთავარი "
    "პირდაპირ ცალკე სწორად ითვლება პასუხი ვარიანტი კითხვა ტესტში წყარო წყაროებში პრეზენტაცია პრეზენტაციები პრეზენტაციაში ლექტორის".split()
)
TOP_LINES = 24          # lines of the next page that are searched too


def words_of(text):
    out = []
    for w in re.findall("[ა-ჰ]{3,}|[A-Za-z]{4,}", text.replace("­", "").replace("-\n", "").lower()):
        if w not in STOP:
            out.append(w)
    return out


def grams(w):
    w = "^" + w
    return {w[i:i + 3] for i in range(len(w) - 2)}


class Locator:
    def __init__(self, path):
        self.doc = fitz.open(path)
        self.cache = {}
        self.df = {}
        self.n_pages = self.doc.page_count
        for i in range(self.n_pages):
            for st in {w[:5] for w in words_of(self.doc[i].get_text())}:
                self.df[st] = self.df.get(st, 0) + 1

    def idf(self, w):
        return math.log(1 + self.n_pages / (1 + self.df.get(w[:5], 0)))

    def lines(self, n):
        """Visual lines of page n: (page, x0, y0, x1, y1, [words], text) with 0..1 coordinates."""
        if n in self.cache:
            return self.cache[n]
        out = []
        if 1 <= n <= self.n_pages:
            page = self.doc[n - 1]
            W, H = page.rect.width, page.rect.height
            rows = []
            for x0, y0, x1, y1, txt, *_ in sorted(page.get_text("words"), key=lambda w: ((w[1] + w[3]) / 2, w[0])):
                if not re.search("[ა-ჰA-Za-z0-9]", txt):
                    continue
                mid = (y0 + y1) / 2
                for r in rows[::-1][:6]:
                    if abs(r["mid"] - mid) < 0.55 * min(r["h"], y1 - y0) and x0 - r["x1"] < 0.25 * W:
                        r["x0"], r["x1"] = min(r["x0"], x0), max(r["x1"], x1)
                        r["y0"], r["y1"] = min(r["y0"], y0), max(r["y1"], y1)
                        r["t"].append((x0, txt))
                        break
                else:
                    rows.append({"mid": mid, "h": y1 - y0, "x0": x0, "y0": y0, "x1": x1, "y1": y1, "t": [(x0, txt)]})
            rows.sort(key=lambda r: (r["y0"], r["x0"]))
            carry = ""
            for r in rows:
                txt = " ".join(t for _, t in sorted(r["t"]))
                if re.fullmatch(r"\W*\d{1,3}\W*", txt):      # page number
                    continue
                ws = words_of(carry + txt)
                m = re.search("([ა-ჰ]{2,})[-­]$", txt.strip())
                carry = m.group(1) if m else ""
                out.append((n, r["x0"] / W, r["y0"] / H, r["x1"] / W, r["y1"] / H, ws, txt))
        self.cache[n] = out
        return out

    def find(self, first, last, text, max_lines=12, floor=0.36, trace=None):
        sw = {}
        for w in words_of(text):
            sw.setdefault(w[:5], w)
        need = list(sw.values())
        if len(need) < 3:
            return 0.0, []
        weight = [self.idf(w) for w in need]
        total = sum(weight)
        lines = []
        for p in range(first, last + 1):
            lines += self.lines(p)
        n_main = len(lines)
        lines = lines + self.lines(last + 1)[:TOP_LINES]
        ng = [grams(w) for w in need]
        hit = []
        for ln in lines:
            s = set()
            for v in ln[5]:
                gv = None
                for k, w in enumerate(need):
                    if k in s:
                        continue
                    if v[:5] == w[:5]:
                        s.add(k)
                    elif len(w) >= 6 and len(v) >= 5:
                        gv = gv or grams(v)
                        inter = len(gv & ng[k])
                        if inter >= 3 and inter / len(gv | ng[k]) >= 0.45:
                            s.add(k)
            hit.append(s)

        def cov_of(s):
            return sum(weight[k] for k in s) / total

        def best(have, limit):
            top = (0.0, None, set())
            for i in range(len(lines)):
                if not hit[i] - have:
                    continue
                acc = set()
                for j in range(i, min(len(lines), i + limit)):
                    new = hit[j] - have - acc
                    acc |= hit[j] - have
                    if not new and j > i:
                        continue
                    val = cov_of(acc) - 0.012 * (j - i + 1) - (0.02 if i >= n_main else 0)
                    if val > top[0] + 1e-9:
                        top = (val, (i, j), set(acc))
            return top

        val, span, got = best(set(), max_lines)
        if not span:
            return 0.0, []
        cov = cov_of(got)
        if trace is not None:
            trace.append((cov, len(got), len(need), sorted(need[k] for k in range(len(need)) if k not in got)))
        # a long text (a model answer) cannot fit in one place: there a dense window of rare words is enough
        strong = len(need) > 25 and len(got) >= 7 and sum(weight[k] for k in got) >= 14
        if (cov < floor and not strong) or len(got) < 3:
            return cov, []
        spans = [span]
        val2, span2, got2 = best(got, max_lines)
        if span2 and len(got2) >= 3 and cov_of(got2) >= 0.2 and (span2[0] > span[1] + 1 or span2[1] < span[0] - 1):
            spans.append(span2)
            cov += cov_of(got2)
        rects = []
        for i, j in sorted(spans):
            part = {}
            for ln in lines[i:j + 1]:
                part.setdefault(ln[0], []).append(ln)
            for pg, ls in sorted(part.items()):
                x0, x1 = min(p[1] for p in ls), max(p[3] for p in ls)
                y0, y1 = min(p[2] for p in ls), max(p[4] for p in ls)
                x0, y0, x1, y1 = max(0, x0 - 0.006), max(0, y0 - 0.002), min(1, x1 + 0.006), min(1, y1 + 0.002)
                rects.append((pg, round(x0 * 1000), round(y0 * 1000), round((x1 - x0) * 1000), round((y1 - y0) * 1000)))
        return cov, rects
