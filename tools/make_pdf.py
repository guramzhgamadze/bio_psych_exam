"""Make pdf/*.pdf: all questions of an exam with their answers, for the download button of the start page.

usage: python -I -B tools/make_pdf.py            write the files (needs Google Chrome and the installed font Noto Serif Georgian)
       python -I -B tools/make_pdf.py --check    do the files still say exactly what js/data.js says? Run it after every rebuild.
A question that sits in several papers is printed once; archived papers are left out, except for LEFT_OVER. The questions
follow the topics of tools/topics.txt. A5 pages: readable on a phone without zooming, and two fit on a printed A4 sheet.
"""
import datetime
import html
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
SITE = "https://guramzhgamadze.github.io/bio_psych_exam/"
FILES = {"შუალედური 1": "shualeduri-1", "შუალედური 2": "shualeduri-2", "ფინალური": "finaluri"}   # as in js/welcome.js
LEFT_OVER = {"fin-4": ["k32", "k62", "k64", "k65"]}   # short questions of an archived paper that no variant took over
CSS = """
@page { size: A5; margin: 12mm 11mm 15mm; @bottom-center { content: counter(page); font: 9pt 'Noto Serif Georgian'; color: #57534b; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font: 10.5pt/1.45 'Noto Serif Georgian', Cambria, serif; color: #1c1c1c; }
h1, h2, h3 { color: #1b3c70; break-after: avoid; }
h1 { font-size: 18pt; line-height: 1.2; }
.sub { font-size: 13pt; font-weight: 600; line-height: 1.3; color: #1b3c70; margin: 1mm 0 3mm; }
.about span, .nb { white-space: nowrap; }
.about { font-size: 9.5pt; color: #45413a; margin-bottom: 6mm; padding-bottom: 4mm; border-bottom: .4mm solid #1b3c70; }
h2 { font-size: 15pt; margin: 8mm 0 3mm; }
h3 { font-size: 11.5pt; font-weight: 600; margin: 6mm 0 2.5mm; }
h2 + h3, .about + h2 { margin-top: 0; }
.q { margin-bottom: 4mm; }
.test { break-inside: avoid; }
.ask { font-weight: 600; break-inside: avoid; break-after: avoid; }
.opts { list-style: none; margin-top: .8mm; }
.opts li { padding-left: 9.5mm; text-indent: -4.5mm; }
.ok { font-weight: 600; color: #1f5a23; }
.a { margin-top: 1mm; orphans: 3; widows: 3; }
a { color: #1b3c70; text-decoration: none; }
.note { font-size: 9.5pt; color: #57534b; margin-top: 1mm; break-before: avoid; }
"""


def constant(name, file):
    m = re.search(rf"^const {name} = (.*?);$", (ROOT / "js" / file).read_text(encoding="utf-8"), re.S | re.M)
    return json.loads(m.group(1))


def book(year, exams, topics, topic_of):
    """[(part title, [(topic title or None, [question, …]), …]), …] of one exam"""
    parts = {"ტესტები": {}, "თემები": {}, "ღია კითხვები": {}, "მოკლე კითხვები": {}}
    for key, paper in exams.items():
        if paper["year"] != year:
            continue
        for q in paper["questions"]:
            if paper.get("hidden") and q["bank"] not in LEFT_OVER.get(key, []):
                continue
            part = ("ტესტები" if q["type"] == "mcq" else "თემები" if q["score"] == 5
                    else "მოკლე კითხვები" if key in LEFT_OVER else "ღია კითხვები")
            parts[part].setdefault(q["bank"], q)
    out = []
    for title, found in parts.items():
        by_topic = {}
        for q in found.values():
            by_topic.setdefault(topic_of[q["bank"]][0], []).append(q)
        if title == "ტესტები":
            groups = [(topics[i]["title"], by_topic[i]) for i in sorted(by_topic)]
        else:                                   # a heading over every second question would only get in the way
            groups = [(None, [q for i in sorted(by_topic) for q in by_topic[i]])]
        if found:
            out.append((title, groups))
    return out


def keep(markup):
    """„ცნს-ში“ and „K⁺-ის“ must not break after the hyphen."""
    return "".join(t if t.startswith("<") else re.sub(r"\S{1,14}-\S{1,12}", r'<span class="nb">\g<0></span>', t)
                   for t in re.split(r"(<[^>]+>)", markup))


def composed(q):
    """Only the question and the right answer are real, the bank says so in the explanation."""
    return "დაგენერირებულ" in (q["explain"] or "")


def question(n, q):
    text = html.escape(q["text"], quote=False)
    if q["type"] == "mcq":
        opts = "".join(f'<li class="ok">{html.escape(c, quote=False)}&nbsp;✓</li>' if q["answer"] and c[0] in q["answer"].split("|")
                       else f"<li>{html.escape(c, quote=False)}</li>" for c in q["choices"])
        note = "" if q["answer"] else '<p class="note">ამ კითხვის პასუხი არც წიგნშია და არც ლექტორის პრეზენტაციებში.</p>'
        return f'<div class="q test"><p class="ask">{n}{"*" if composed(q) else ""}. {text}</p><ul class="opts">{opts}</ul>{note}</div>'
    note = f'<p class="note">{q["note"]}</p>' if q["note"] and "ფოტო" not in q["note"] else ""   # what the photo of a ticket shows matters only in that paper
    return f'<div class="q"><p class="ask">{n}. {text}</p><p class="a">{q["single_answer"]}</p>{note}</div>'


def page(year, parts):
    count = {title: sum(len(qs) for _, qs in groups) for title, groups in parts}
    names = {"ტესტები": "ტესტი", "თემები": "თემა", "ღია კითხვები": "ღია კითხვა", "მოკლე კითხვები": "მოკლე კითხვა"}
    body = ""
    for title, groups in parts:
        body += f"<h2>{title}</h2>"
        n = 0
        for topic, qs in groups:
            body += f"<h3>{topic}</h3>" if topic else ""
            for q in qs:
                n += 1
                body += keep(question(n, q))
    about = (", ".join(f"{count[t]} {names[t]}" for t, _ in parts) + ". ტესტის სწორი პასუხი მუქია და ✓ აქვს. "
             f"კითხვები თემების მიხედვითაა დალაგებული. "
             + ("ვარსკვლავიან (*) ტესტებში კითხვა და სწორი პასუხი ნამდვილია, დანარჩენი სავარაუდო პასუხები დაგენერირებულია სხვა ტესტების მიხედვით. "
                if any(composed(q) for _, groups in parts for _, qs in groups for q in qs) else "")
             + ("„ახ.“ იოსელიანის წიგნის ახალი, აწყობილი გამოცემის გვერდია. " if "(ახ. " in body else "")
             + f"<span>განახლებულია {datetime.date.today()}.</span>")
    return (f'<!DOCTYPE html><html lang="ka"><head><meta charset="utf-8"><base href="{SITE}"><title>ბიოლოგიური ფსიქოლოგია, {year}: ყველა კითხვა პასუხებით</title>'
            f'<style>{CSS}</style></head><body><h1>ბიოლოგიური ფსიქოლოგია</h1>'
            f'<p class="sub">{year}: ყველა კითხვა პასუხებით</p><p class="about">{about}</p>{body}</body></html>')


def words_of(markup):
    markup = re.sub(r"<(style|title)>.*?</\1>", " ", markup, flags=re.S)
    return html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"</?strong>", "", markup))).split()


def plain(words):
    """Characters without spaces: a line may break after a hyphen. The day the file was made is not a difference."""
    return re.sub(r"\d{4}-\d\d-\d\d\.", "", "".join(words))


def words_in(pdf):
    import fitz
    out = []
    with fitz.open(pdf) as doc:
        for p in doc:
            foot = p.rect.height - 15 / 25.4 * 72       # the page number stands in the bottom margin
            out += [w[4] for w in p.get_text("words", sort=False) if w[1] < foot]
        return out, len(doc)


def main():
    exams, topics, topic_of = constant("EXAMS", "data.js"), constant("TOPICS", "topics.js"), constant("TOPIC_OF", "topics.js")
    years = {e["year"] for e in exams.values() if not e.get("hidden")}
    assert years == set(FILES), f"exams without a file name, or the other way round: {years ^ set(FILES)}"
    page_js = (ROOT / "js" / "welcome.js").read_text(encoding="utf-8")
    assert all(f"'{year}': '{name}'" in page_js for year, name in FILES.items()), "js/welcome.js links to other files"
    bad = 0
    for year, name in FILES.items():
        markup = page(year, book(year, exams, topics, topic_of))
        pdf = ROOT / "pdf" / f"{name}.pdf"
        if "--check" not in sys.argv:
            pdf.parent.mkdir(exist_ok=True)
            with tempfile.TemporaryDirectory() as tmp:
                src = Path(tmp) / "page.html"
                src.write_text(markup, encoding="utf-8")
                subprocess.run([CHROME, "--headless=new", "--disable-gpu", f"--user-data-dir={tmp}/profile", "--virtual-time-budget=10000",
                                "--no-pdf-header-footer", "--generate-pdf-document-outline", f"--print-to-pdf={pdf}", src.as_uri()],
                               check=True, capture_output=True, timeout=120)
            import fitz
            with fitz.open(pdf) as doc:
                titles = re.findall(r"<h[123]>(.*?)</h[123]>", markup)
                assert len(titles) == len(doc.get_toc()), f"{len(titles)} headings, {len(doc.get_toc())} bookmarks"
                doc.set_toc([[level, t, at] for (level, _, at), t in zip(doc.get_toc(), titles)])
                small = doc.tobytes(garbage=3, deflate=True)
            pdf.write_bytes(small)
        got, pages = words_in(pdf)
        want, got = plain(words_of(markup)), plain(got)
        if want == got:
            print(f"{pdf.name}: {pages} pages, {pdf.stat().st_size // 1024} KB, {len(got)} characters, the same as data.js")
        else:
            bad = 1
            at = next((i for i, (a, b) in enumerate(zip(want, got)) if a != b), min(len(want), len(got)))
            print(f"{pdf.name}: DIFFERS from data.js: {want[max(at - 25, 0):at + 40]!r} | in the file {got[max(at - 25, 0):at + 40]!r}")
    sys.exit(bad)


if __name__ == "__main__":
    main()
