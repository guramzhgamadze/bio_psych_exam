// ============================================================
// ui.js  —  What all pages share: icons, dates, the colours of a result, the question before something is lost
// ============================================================

const ICONS = {
  redo:   '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  down:   '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01"/>',
  chart:  '<path d="M5 20v-9M11 20V4M17 20v-6M3 20h18"/>',
  book:   '<path d="M12 6c-2-1-5-2-9-2v14c4 0 7 1 9 2 2-1 5-2 9-2V4c-4 0-7 1-9 2zM12 6v14"/>',
  left:   '<path d="M15 5l-7 7 7 7"/>',
  right:  '<path d="M9 5l7 7-7 7"/>',
  up:     '<path d="M12 19V5M6 11l6-6 6 6"/>',
  more:   '<path d="M6 9l6 6 6-6"/>',
  close:  '<path d="M6 6l12 12M18 6L6 18"/>',
  home:   '<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>',
  clock:  '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2h5"/>',
  trash:  '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  save:   '<path d="M12 15V4M8 8l4-4 4 4M5 20h14"/>',
  page:   '<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>',
  play:   '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/* ── Saved data ─────────────────────────────────────────────────────────── */
// In the browser's storage; where that is blocked or full, in memory until the page is closed
const unsaved = {};
const store = {
  get(key) {
    if (key in unsaved) return unsaved[key];
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, text) {
    try {
      localStorage.setItem(key, text);
      delete unsaved[key];
    } catch (e) {
      unsaved[key] = text;
      console.warn('Kept in memory only:', e);
    }
  },
  drop(key) {
    delete unsaved[key];
    try { localStorage.removeItem(key); } catch { /* nothing is stored there */ }
  },
};

/* ── Dates ──────────────────────────────────────────────────────────────── */
// By hand: browsers without a Georgian locale print 12/27/2026 06:25 PM
const MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];

function dayOf(iso) {
  const d = new Date(iso);
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}
const timeOf = iso => new Date(iso).toTimeString().slice(0, 5);

/* ── A result has four levels ───────────────────────────────────────────── */
// From this per cent up. The start page of the site (bestResult in welcome.js) changes its colour at 55 and 80 too.
const LEVELS = [
  [80, 'good', 'კარგი'],
  [70, 'fair', 'საშუალო'],
  [55, 'weak', 'სუსტი'],
  [0,  'bad',  'ცუდი'],
];
const level = pct => 'lv-' + LEVELS.find(([from]) => pct >= from)[1];
const meter = pct => `<span class="meter ${level(pct)}" aria-hidden="true"><i style="--p:${pct}"></i></span>`;

/* ── Text ───────────────────────────────────────────────────────────────── */
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// "ა) ტექსტი" → ["ა", "ტექსტი"]
function splitChoice(choice) {
  const i = choice.indexOf(')');
  return [choice.slice(0, i).trim(), choice.slice(i + 1).trim()];
}

/* ── The question before something is lost ──────────────────────────────── */
// Resolves to true only when the named button is pressed: the other button, Esc and a second question mean no.
function ask({ title, text = '', yes, no = 'გაუქმება', danger = true }) {
  const box = document.getElementById('ask');
  if (!box.showModal) return Promise.resolve(confirm(`${title} ${text}`));   // Safari before 15.4
  if (box.open) return Promise.resolve(false);
  box.innerHTML = `<form method="dialog">
    <h2 id="ask-title">${title}</h2>
    ${text ? `<p id="ask-text">${text}</p>` : ''}
    <div>
      ${no ? `<button class="btn" value="">${no}</button>` : ''}
      <button class="btn ${danger ? 'btn-del' : 'btn-main'}" value="yes">${yes}</button>
    </div>
  </form>`;
  box.returnValue = '';
  box.showModal();   // the first button has the focus, so Enter pressed by accident answers no
  return new Promise(answer => { box.onclose = () => answer(box.returnValue === 'yes'); });
}
const tell = (title, text) => ask({ title, text, yes: 'კარგი', no: '', danger: false });

function closeAsk() {
  const box = document.getElementById('ask');
  if (box.open) box.close();
}

/* ── Back to the top of a long page ─────────────────────────────────────── */
const scrollCalmly = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

function toTop() {
  window.scrollTo({ top: 0, behavior: scrollCalmly() });
  document.getElementById('page').focus({ preventScroll: true });
}

window.addEventListener('scroll', () => {
  const far = !document.getElementById('page').hidden && window.scrollY > window.innerHeight * 0.7;
  document.getElementById('to-top').classList.toggle('is-on', far);
}, { passive: true });
