"""Source references in the bank texts (E:, N:, A:, U:) and the links that build_data.py puts on them.

{p:110} / {p:110-111}   Ioseliani, original page(s); the link opens the new version of the book (wyaro/, source "iosn")
„deck name“, სლ. 3, 6–7  a lecturer's presentation; every number or range gets its own link
"პრეზენტაცია 2022, სლ. 5" is the 2022 deck.  Names that are not in DECKS stay plain text (check_links.py reports them).
"""
import re

PAGE = re.compile(r"\{p:(\d+)(?:-(\d+))?\}")
DECK = re.compile(
    r"(?:„(?P<name>[^“]{2,60})“|(?P<year>2022))\s*,\s*(?P<unit>სლ\.|გვ\.)\s*"
    r"(?P<nums>\d{1,3}(?:\s*[–-]\s*\d{1,3})?(?:\s*,\s*\d{1,3}(?:\s*[–-]\s*\d{1,3})?)*)"
)
NUM = re.compile(r"(\d{1,3})(?:\s*[–-]\s*(\d{1,3}))?")
DECKS = {
    "ბიოლოგიური ფსიქოლოგია_1": "bp1",
    "ზურგის ტვინი": "bpzt",
    "თავის ტვინის უბნები_1": "bpu1",
    "თავის ტვინის უბნები_2": "bpu2",
    "თავის ტვინის უბნები_3": "bpu3",
    "ტელენცეფალონი": "bptel",
    "ვეგეტატიური ნერვული სისტემა": "bpveg",
    "ნეირონის თვისებები": "bpnt",
    "ნეირონი, სინაფსები": "bpsin",
    "ცხოველთა ქცევის ორგანიზაცია": "bpqc",
    "ჰომეოსტაზი": "bphom",
    "2022": "bp22",
}
READER = "wyaro/"
TAGS = re.compile(r"<[^>]+>|\*\*")


def book_refs(text):
    """[(n, start, end, first page, last page)] of the {p:} tokens, n counted from 0 within the text."""
    return [(n, m.start(), m.end(), int(m.group(1)), int(m.group(2) or m.group(1))) for n, m in enumerate(PAGE.finditer(text))]


def claim_before(text, start, end):
    """Our words that a token rests on: from the previous token (or the start) to this one; a short stub takes the
    rest of the sentence after the token too."""
    prev = 0
    for m in PAGE.finditer(text):
        if m.end() <= start:
            prev = m.end()
    before = TAGS.sub("", PAGE.sub(" ", text[prev:start]))
    if len(re.findall("[ა-ჰ]{4,}", before)) >= 4:
        return before
    tail = re.split(r"(?<=[.;])\s", TAGS.sub("", PAGE.sub(" ", text[end:])), maxsplit=1)[0]
    return before + " " + tail


def deck_link(sid, a, b, label):
    return f'<a class="src" href="{READER}#{sid}-{a}" target="_blank" rel="noopener">{label}</a>'


def link_decks(html):
    """Puts a link on every slide or page number of a deck mention."""
    def one(m):
        sid = DECKS.get(m.group("name") or m.group("year"))
        if not sid:
            return m.group(0)
        nums = m.group("nums")
        base = m.start("nums") - m.start()
        out = m.group(0)[:base]
        last = 0
        for k in NUM.finditer(nums):
            out += nums[last:k.start()] + deck_link(sid, int(k.group(1)), int(k.group(2) or k.group(1)), k.group(0))
            last = k.end()
        return out + nums[last:]
    return DECK.sub(one, html)
