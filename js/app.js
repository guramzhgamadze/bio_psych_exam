// ============================================================
// app.js  —  Pages and their addresses, the cover of a paper, the exam itself
// Depends on: data.js, topics.js, ui.js; calls analytics.js, practice.js and welcome.js
// ============================================================

/* ════════════════════════════════════════════════════════════
   PAPERS
═══════════════════════════════════════════════════════════════ */
// answerKey is one letter ("ა") or several right ones ("ა|გ")
function mcqIsCorrect(selected, answerKey) {
  if (!selected || !answerKey) return false;
  return answerKey.split('|').map(s => s.trim()).includes(selected.trim());
}

// The exams (exam.year = "შუალედური 1", …) in course order, each with its papers. Archived papers (exam.hidden)
// stay in EXAMS only so that old results can be opened.
function examGroups() {
  const byYear = {};
  Object.entries(EXAMS).filter(([, exam]) => !exam.hidden && !exam.practice).forEach(([key, exam]) => {
    if (!byYear[exam.year]) byYear[exam.year] = { year: exam.year, order: exam.order || 0, variants: [] };
    byYear[exam.year].variants.push({ key, exam });
  });
  const groups = Object.values(byYear).sort((a, b) => a.order - b.order);
  groups.forEach(g => g.variants.sort((a, b) => (a.exam.vorder || 0) - (b.exam.vorder || 0)));
  return groups;
}

const isPaper   = key => !!EXAMS[key] && !!EXAMS[key].questions;      // not a word like „constructor“
const pointsOf  = exam => exam.questions.reduce((sum, q) => sum + q.score, 0);
const paperName = exam => `${exam.variantLabel}${exam.hidden ? ' (ძველი)' : ''}`;

// Time limit from "N სთ M წთ" / "N წთ"
function examSeconds(exam) {
  const h = /(\d+)\s*სთ/.exec(exam.duration || ''), m = /(\d+)\s*წთ/.exec(exam.duration || '');
  return ((h ? +h[1] * 60 : 0) + (m ? +m[1] : 0) || 60) * 60;
}

/* ════════════════════════════════════════════════════════════
   PAGES AND ADDRESSES
═══════════════════════════════════════════════════════════════ */
// The address says which page is open, so that the browser's back button and a refresh lead to the right place:
// nothing: the start page of the site;  #start-<paper>;  #exam;  #result-<id>;  #stats, #stats-topics, …
const leftAt = {};      // how far down a page was when it was left
let fromTop = false;    // go() opens a page at its top, the back button where it was left

function go(address, replace = false) {
  const url = address ? '#' + address : location.pathname + location.search;
  leftAt[location.hash] = window.scrollY;
  fromTop = true;
  if (replace) history.replaceState(null, '', url);
  else if (location.hash.slice(1) !== address) {
    if (address) {
      location.hash = address;   // the browser answers with hashchange, that is with route()
      return;
    }
    history.pushState(null, '', url);
  }
  route();
}

function route() {
  const [, page, what] = /^#([a-z]+)-?(.*)$/.exec(location.hash) || ['', '', ''];
  if (running() && page !== 'exam') {            // the back button in the middle of an exam
    history.pushState(null, '', '#exam');
    return exitExam();
  }
  if (running()) return;
  const taken = page === 'result' && loadStats().sessions.some(s => String(s.id) === what && EXAMS[s.examKey]);
  if (practice && !taken) return leavePractice();
  if (taken) return openResult(+what);
  if (page === 'exam') return resumeExam();
  if (page === 'start' && isPaper(what) && !EXAMS[what].hidden) return openCover(what);
  if (page === 'stats') return openStats(what);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);   // an address of nothing
  showWelcome();
}

function showScreen(id) {
  ['welcome-screen', 'page', 'exam-screen'].forEach(s => { document.getElementById(s).hidden = s !== id; });
}

function toItsPlace() {
  window.scrollTo(0, fromTop ? 0 : leftAt[location.hash] || 0);
  fromTop = false;
}

function showWelcome() {
  document.title = SITE_TITLE;
  renderWelcome();       // welcome.js
  showScreen('welcome-screen');
  toItsPlace();
}
const SITE_TITLE = 'ბიოლოგიური ფსიქოლოგია — სავარჯიშო ტესტები';

// stay: the same page drawn again (a filter, a grade), so the place on it and the pressed button are kept
function showPage(html, title, stay = false) {
  const page = document.getElementById('page');
  const pressed = stay && document.activeElement && document.activeElement.getAttribute('onclick');
  page.innerHTML = html;
  showScreen('page');
  document.title = `${title} — ბიოლოგიური ფსიქოლოგია`;
  if (stay) {
    const again = pressed && [...page.querySelectorAll('[onclick]')].find(e => e.getAttribute('onclick') === pressed);
    if (again) again.focus({ preventScroll: true });
    return;
  }
  toItsPlace();
  page.focus({ preventScroll: true });
}

// The blue head of a page; links: [address, icon, text]
function pageHead(title, sub, links) {
  return `<header class="pg-head${links.length > 1 ? ' is-full' : ''}">
    <div class="wlc-logo" aria-hidden="true">🧠</div>
    <div>
      <h1>${title}</h1>
      <p>${sub}</p>
    </div>
    <nav class="pg-nav" aria-label="გვერდები">${links.map(([address, name, text]) =>
      `<button onclick="go('${address}')">${icon(name)}<span>${text}</span></button>`).join('')}</nav>
  </header>`;
}
const HOME = ['', 'home', 'მთავარი'];

/* ════════════════════════════════════════════════════════════
   THE COVER OF A PAPER — the exams in a list, the paper beside it
═══════════════════════════════════════════════════════════════ */
let listOpen = false;   // on a phone the list is folded

const firstPaper = year => examGroups().find(g => g.year === year).variants[0].key;

function openCover(key) {
  const again = !document.getElementById('page').hidden && !!document.querySelector('#page .cv');
  openYear = EXAMS[key].year;    // a narrow start page will open on this exam
  showPage(coverPage(key), `${EXAMS[key].year}, ${EXAMS[key].variantLabel}`, again);
}

function toggleList(button) {
  listOpen = !listOpen;
  button.setAttribute('aria-expanded', listOpen);
  button.nextElementSibling.classList.toggle('is-open', listOpen);
}

function coverPage(key) {
  const { sessions } = loadStats(), saved = savedExam();
  const exam  = EXAMS[key], year = exam.year;
  const begun = !!saved && saved.examKey === key;

  const paper = v => {
    const p = paperState(v.key, sessions, saved);        // welcome.js
    const pct = /^(\d+)%$/.exec(p.text);
    const tag = p.state === 'new' ? p.text : `<b class="${pct ? level(+pct[1]) : 'lv-todo'}">${p.text}</b>`;
    const open = p.review ? `go('result-${p.review}')` : `go('start-${v.key}', true)`;       // „შეაფასეთ“ leads to the answers
    return `<button aria-pressed="${v.key === key}" onclick="listOpen = false; ${open}">${v.exam.variantLabel}<span>${tag}</span></button>`;
  };
  const group = g => `<div class="sl-exam">
      <button aria-expanded="${g.year === year}" onclick="listOpen = true; go('start-${firstPaper(g.year)}', true)">${g.year}${icon('more')}</button>
      ${g.year === year ? `<div class="sl-papers">${g.variants.map(paper).join('')}</div>` : ''}
    </div>`;

  return `<div class="pg"><div class="pg-card sl">
    <nav class="sl-side" aria-label="გამოცდები">
      <button class="sl-home" onclick="go('')"><span class="wlc-logo" aria-hidden="true">🧠</span>მთავარი გვერდი</button>
      <button class="sl-open" aria-expanded="${listOpen}" onclick="toggleList(this)">${year}, ${exam.variantLabel}${icon('more')}</button>
      <div class="sl-list${listOpen ? ' is-open' : ''}">${examGroups().map(group).join('')}</div>
      <button class="sl-stat" onclick="go('stats')">${icon('chart')}<span>სტატისტიკა</span></button>
    </nav>
    <main class="cv">
      <div class="cv-top">
        <p>ბიოლოგიური ფსიქოლოგია<br>სავარჯიშო ტესტები</p>
        <p>${year}<br>${exam.date.split(' · ').slice(1).join(', ').replaceAll(' ქულა)', '&nbsp;ქულა)')}</p>
      </div>
      <h1>${exam.title}</h1>
      <p class="cv-sub">${exam.variantLabel}</p>
      <div class="cv-box">
        <h2>ინსტრუქცია</h2>
        <p>თქვენ წინაშეა წინა წლების საგამოცდო კითხვების ბუკლეტი.</p>
        ${exam.about ? `<p class="note">${exam.about[1]}</p>` : ''}
        <p>ტესტები ავტომატურად შემოწმდება. ღია კითხვებზე პასუხს დასრულების შემდეგ სამოდელო პასუხს შეადარებთ და თავად შეაფასებთ.</p>
        <div class="cv-facts">
          <p>ტესტის მაქსიმალური ქულაა - ${pointsOf(exam)}.</p>
          <p>ტესტის შესასრულებლად გეძლევათ ${exam.duration}.</p>
          <p>თითოეული დავალების ნომრის გვერდით მითითებულია დავალების ქულა.</p>
          <p class="cv-luck">გისურვებთ წარმატებას!</p>
        </div>
      </div>
      <div class="cv-foot">
        <p class="cv-hint">შემდეგ გვერდზე გადასასვლელად და უკან დასაბრუნებლად შეგიძლიათ გამოიყენოთ კლავიატურაზე არსებული ღილაკები</p>
        <div class="cv-keys" aria-hidden="true"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></div>
        <div class="cv-btns">
          ${begun ? `<button class="btn" onclick="startExam('${key}')">თავიდან დაწყება</button>` : ''}
          <button class="btn btn-main" onclick="${begun ? 'resumeExam()' : `startExam('${key}')`}">${icon('play')}${begun ? 'გაგრძელება' : 'გამოცდის დაწყება'}</button>
        </div>
      </div>
    </main>
  </div></div>`;
}

/* ════════════════════════════════════════════════════════════
   AUTOSAVE — an unfinished exam survives a reload
═══════════════════════════════════════════════════════════════ */
const PROGRESS_KEY = 'biopsych_exam_progress_v1';   // own key: the national-exam app lives on the same origin

function saveProgress() {
  if (!running() || practice) return;                        // practice must not overwrite an unfinished exam
  if (document.hidden && !store.get(PROGRESS_KEY)) return;   // deleted in another tab: a background tab must not bring it back
  store.set(PROGRESS_KEY, JSON.stringify({
    examKey: currentExamKey, qIndex: currentQIndex, answers, secondsLeft, savedAt: Date.now(),
  }));
}

function clearProgress() {
  store.drop(PROGRESS_KEY);
}

// The unfinished exam, unless its paper is no longer on the site
function savedExam() {
  let p = null;
  try {
    p = JSON.parse(store.get(PROGRESS_KEY));
  } catch { /* damaged: nothing to go on with */ }
  return p && EXAMS[p.examKey] ? { ...p, answers: p.answers || {} } : null;
}

const isDone  = (q, given) => q.type === 'mcq' ? given[q.id] !== undefined : !!(given['open_' + q.id] || '').trim();
const filled  = p => EXAMS[p.examKey].questions.filter(q => isDone(q, p.answers)).length;
const savedAs = p => `${EXAMS[p.examKey].year}, ${EXAMS[p.examKey].variantLabel}`;

async function discardProgress() {
  const p = savedExam();
  if (p && !await ask({ title: 'წაიშალოს დაუსრულებელი გამოცდა?', text: `${savedAs(p)}: შევსებულია ${filled(p)} კითხვა. წაშლილს ვეღარ დააბრუნებთ.`, yes: 'წაშლა' })) return;
  clearProgress();
  renderWelcome();
}

// Only one unfinished exam is kept: a new one takes its place
async function mayReplace(key) {
  const p = savedExam();
  if (!p || !filled(p)) return true;
  return ask(p.examKey === key
    ? { title: 'დაიწყოს გამოცდა თავიდან?', text: `შევსებულია ${filled(p)} კითხვა. თავიდან დაწყებისას ეს პასუხები წაიშლება.`, yes: 'თავიდან დაწყება' }
    : { title: 'წინა გამოცდა დაუსრულებელია', text: `${savedAs(p)}: შევსებულია ${filled(p)} კითხვა. ახალს თუ დაიწყებთ, ეს პასუხები წაიშლება.`, yes: 'წაშლა და დაწყება' });
}

/* ════════════════════════════════════════════════════════════
   THE EXAM
═══════════════════════════════════════════════════════════════ */
let currentExamKey = null;   // the paper that runs now
let currentQIndex  = 0;
let answers        = {};     // { [question id]: letter, ['open_' + question id]: text }
let secondsLeft    = 0;
let timerInterval  = null;
let outOfTime      = false;   // the last exam ended by the clock

const running = () => currentExamKey !== null;

async function startExam(key) {
  if (!practice && !await mayReplace(key)) return;
  begin({ examKey: key, qIndex: 0, answers: {}, secondsLeft: examSeconds(EXAMS[key]) });
  saveProgress();
}

function resumeExam() {
  const p = savedExam();
  if (!p) return go('', true);
  begin(p);
}

function begin(p) {
  const exam = EXAMS[p.examKey];
  currentExamKey = p.examKey;
  currentQIndex  = Math.min(Math.max(p.qIndex || 0, 0), exam.questions.length - 1);
  answers        = p.answers;
  secondsLeft    = p.secondsLeft > 0 ? p.secondsLeft : examSeconds(exam);
  if (!practice) openYear = exam.year;   // a narrow start page will open on this exam
  document.title = `${exam.year}, ${exam.variantLabel} — ბიოლოგიური ფსიქოლოგია`;
  document.getElementById('exam-screen').innerHTML = examFrame(exam);
  showScreen('exam-screen');
  document.addEventListener('keydown', handleKey);
  startTimer();
  renderQuestion();
  go('exam');
}

// Nothing runs any more: a refresh must not save the exam again after it was deleted
function stopExam() {
  clearInterval(timerInterval);
  document.removeEventListener('keydown', handleKey);
  document.getElementById('exam-screen').innerHTML = '';   // with its sheet: left open, it would block the next page
  currentExamKey = null;
}

async function exitExam() {
  if (!await ask(practice
    ? { title: 'გსურთ ვარჯიშიდან გასვლა?', text: 'ამ ვარჯიშის პასუხები არ შეინახება.', yes: 'გასვლა', no: 'დარჩენა' }
    : { title: 'გსურთ გამოცდიდან გასვლა?', text: 'პასუხები და დარჩენილი დრო შეინახება. გაგრძელებას მთავარი გვერდიდან შეძლებთ.', yes: 'გასვლა', no: 'დარჩენა', danger: false })) return;
  if (!running()) return;       // the time ran out meanwhile
  saveProgress();
  stopExam();
  go(practice ? 'stats' : '', true);
}

function finishQuestion() {
  const empty = EXAMS[currentExamKey].questions.filter(q => !isDone(q, answers)).map(q => q.num);
  const more  = empty.length > 12 ? ` და კიდევ ${empty.length - 12} კითხვას` : '';
  return {
    title: practice ? 'დასრულდეს ვარჯიში?' : 'დასრულდეს გამოცდა?',
    text: empty.length
      ? `პასუხი აკლია კითხვებს: ${empty.slice(0, 12).join(', ')}${more}. დასრულების შემდეგ ვეღარ შეავსებთ.`
      : 'ყველა კითხვას უპასუხეთ. დასრულების შემდეგ პასუხებს ვეღარ შეცვლით.',
    yes: 'დასრულება', no: 'გაგრძელება',
  };
}

async function submitExam(timeUp = false) {
  if (!running()) return;
  if (!timeUp && !await ask(finishQuestion())) return;
  if (!running()) return;       // the time ran out while the question was open
  const key = currentExamKey;
  outOfTime = timeUp;
  stopExam();
  closeAsk();
  if (!practice) clearProgress();
  go('result-' + recordSession(key, answers), true);
}

/* ── Timer ──────────────────────────────────────────────────────────────── */
function startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    secondsLeft--;
    showTime();
    if (secondsLeft % 5 === 0) saveProgress();   // the remaining time too
    if (secondsLeft <= 0) submitExam(true);
  }, 1000);
  showTime();
}

function showTime() {
  const two = n => String(n).padStart(2, '0');
  const el  = document.getElementById('exam-timer');
  el.textContent = `${Math.floor(secondsLeft / 3600)}:${two(Math.floor(secondsLeft % 3600 / 60))}:${two(secondsLeft % 60)}`;
  el.className   = secondsLeft < 300 ? 'is-late' : secondsLeft < 600 ? 'is-soon' : '';
}

/* ── The screen ─────────────────────────────────────────────────────────── */
function examFrame(exam) {
  const name = exam.practice ? `${exam.title}: ${exam.variantLabel}`
    : `${exam.year}, ${isVariant({ exam }) ? `<i>ვარიანტი </i>${exam.variant}` : exam.variantLabel}`;   // <i>: left out on a phone
  return `<div class="ex">
    <header class="ex-top">
      <button class="ex-exit" onclick="exitExam()" aria-label="გასვლა">${icon('close')}<span>გასვლა</span></button>
      <h1>${name}</h1>
      <p class="ex-time">${icon('clock')}<span id="exam-timer" role="timer"></span></p>
    </header>
    <div class="ex-line"><i id="ex-line"></i></div>
    <main class="ex-main" id="ex-main"><article class="ex-card" id="exam-card" aria-live="polite"></article></main>
    <aside class="ex-side" id="ex-side" aria-label="კითხვები"></aside>
    <footer class="ex-foot">
      <button class="ex-go ex-prev" id="btn-prev" onclick="navigate(-1)" aria-label="წინა კითხვა">${icon('left')}<span>წინა</span></button>
      <button class="ex-go ex-count" onclick="document.getElementById('ex-sheet').showModal()" aria-haspopup="dialog"><span id="q-counter"></span>${icon('up')}</button>
      <button class="ex-go ex-next" id="btn-next"></button>
    </footer>
    <dialog class="sheet" id="ex-sheet" aria-label="კითხვები" onclick="if (event.target === this) this.close()"></dialog>
  </div>`;
}

function renderQuestion() {
  const { questions } = EXAMS[currentExamKey];
  const q = questions[currentQIndex], last = currentQIndex === questions.length - 1, open = q.type === 'open';

  document.getElementById('q-counter').textContent = `${currentQIndex + 1} / ${questions.length}`;
  document.getElementById('ex-line').style.width   = `${(currentQIndex + 1) / questions.length * 100}%`;
  document.getElementById('btn-prev').disabled     = currentQIndex === 0;
  const next = document.getElementById('btn-next');
  next.innerHTML = last ? 'დასრულება' : `შემდეგი${icon('right')}`;
  next.className = `ex-go ${last ? 'ex-end' : 'ex-next'}`;
  next.onclick   = () => last ? submitExam() : navigate(1);

  document.getElementById('exam-card').innerHTML = `
    <p class="ex-meta"><b>${q.num}</b><span>${open ? 'ღია კითხვა, ' : ''}${q.score} ქულა</span></p>
    ${q.note ? `<p class="note">${q.note}</p>` : ''}
    <h2 id="ex-text">${q.text}</h2>
    ${open
      ? `<label for="ex-answer">ყურადღებით გაეცანით დავალების პირობას და გაეცით კონკრეტული, ამომწურავი პასუხი.</label>
         <textarea id="ex-answer" placeholder="ჩაწერეთ პასუხი..." oninput="saveText('${q.id}', this.value)">${escHtml(answers['open_' + q.id] || '')}</textarea>`
      : `<div class="ex-opts" role="group" aria-labelledby="ex-text">${q.choices.map(c => {
          const [letter, text] = splitChoice(c);
          return `<button class="ex-opt" data-letter="${letter}" aria-pressed="${answers[q.id] === letter}" onclick="choose('${letter}')"><b>${letter}</b><span>${text}</span></button>`;
        }).join('')}</div>`}`;
  document.getElementById('ex-main').scrollTop = 0;
  showNumbers();
}

// The numbers of the questions: beside the question on a computer, in a sheet from below on a phone
function showNumbers() {
  const { questions } = EXAMS[currentExamKey];
  const done = questions.filter(q => isDone(q, answers)).length;
  const cell = (q, i) => `<button class="nb${isDone(q, answers) ? ' is-done' : ''}"${i === currentQIndex ? ' aria-current="true"' : ''} onclick="toNumber(${i})" aria-label="კითხვა ${q.num}${isDone(q, answers) ? ', შევსებულია' : ''}">${q.num}</button>`;
  const part = (type, name) => {
    const cells = questions.map((q, i) => q.type === type ? cell(q, i) : '').join('');
    return cells && `<p class="nb-name">${name}</p><div class="nb-grid">${cells}</div>`;
  };
  const open  = questions.filter(q => q.type === 'open');
  const head  = `<strong>შევსებულია ${done} / ${questions.length}</strong>`;
  const parts = part('mcq', 'ტესტები') + part('open', open.length === 1 && open[0].score > 2 ? 'თემა' : 'ღია კითხვები');
  const end   = `<button class="ex-go ex-end" onclick="submitExam()">${practice ? 'ვარჯიშის' : 'გამოცდის'} დასრულება</button>`;
  document.getElementById('ex-side').innerHTML = `${head}${parts}
    <p class="ex-keys">კითხვები: <kbd>←</kbd> <kbd>→</kbd> პასუხი: <kbd>1</kbd>–<kbd>4</kbd></p>${end}`;
  document.getElementById('ex-sheet').innerHTML = `<header>${head}<button class="sheet-x" onclick="this.closest('dialog').close()" aria-label="დახურვა">${icon('close')}</button></header>${parts}${end}`;
}

/* ── Moving and answering ───────────────────────────────────────────────── */
function goToQuestion(i) {
  if (i < 0 || i >= EXAMS[currentExamKey].questions.length) return;
  currentQIndex = i;
  renderQuestion();
  saveProgress();
}

function navigate(by) {
  goToQuestion(currentQIndex + by);
}

function toNumber(i) {
  document.getElementById('ex-sheet').close();
  goToQuestion(i);
  document.querySelector('#ex-side [aria-current]').focus({ preventScroll: true });   // the pressed button was drawn anew
}

function choose(letter) {
  answers[EXAMS[currentExamKey].questions[currentQIndex].id] = letter;
  document.querySelectorAll('.ex-opt').forEach(o => o.setAttribute('aria-pressed', o.dataset.letter === letter));
  showNumbers();
  saveProgress();
}

function saveText(id, text) {
  const before = (answers['open_' + id] || '').trim();
  answers['open_' + id] = text;
  if (!before !== !text.trim()) showNumbers();   // only when the answer appears or disappears
  saveProgress();
}

function handleKey(e) {
  if (e.target.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); navigate(1); }
  if (e.key === 'ArrowUp'   || e.key === 'ArrowLeft')  { e.preventDefault(); navigate(-1); }
  const option = document.querySelectorAll('.ex-opt')[e.key - 1];   // 1–4 choose an answer
  if (option) choose(option.dataset.letter);
}

// On a phone a swipe turns to the next or the previous question
(() => {
  let x = 0, y = 0;
  document.addEventListener('touchstart', e => {
    x = e.touches[0].clientX;
    y = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!running() || e.target.closest('textarea, dialog')) return;
    const dx = e.changedTouches[0].clientX - x, dy = Math.abs(e.changedTouches[0].clientY - y);
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * dy) navigate(dx < 0 ? 1 : -1);
  }, { passive: true });
})();

/* ── Source links ───────────────────────────────────────────────────────── */
// A source link (a.src: book page or slide in the reader) always opens in a new tab. target="_blank" alone is
// not honoured everywhere (some built-in browsers and app views open it in the same tab), so a plain click
// opens the tab itself; when the browser refuses the new tab, the link works as an ordinary link.
document.addEventListener('click', e => {
  const a = e.target.closest ? e.target.closest('a.src') : null;
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const w = window.open(a.href, '_blank');
  if (w) {
    try { w.opener = null; } catch { /* the new tab belongs to another origin */ }
    e.preventDefault();
  }
});

/* ── Start ──────────────────────────────────────────────────────────────── */
window.addEventListener('DOMContentLoaded', route);
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', saveProgress);   // the moment the tab is closed, refreshed or left
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveProgress();
});
