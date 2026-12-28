// Self-check of the site's scripts on made-up results: the mistakes test and the weak topics, the start page, the
// refresh of results after a change of the site, the question before anything is lost, the addresses of the pages
// (back button, refresh), the colours of a result, results saved by older versions, export and import.
// usage: node tools/check_practice.js [--plant [part/parts]]     --plant breaks the code in many ways; every break must be
// noticed (--plant 1/4 … 4/4 share the work between four runs side by side)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const SOURCE = ['data.js', 'topics.js', 'ui.js', 'app.js', 'analytics.js', 'practice.js', 'welcome.js']
  .map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
const STATS = 'biopsych_exam_stats_v1', PROGRESS = 'biopsych_exam_progress_v1';

// A browser as small as the scripts need: saved data, addresses with a history, one dialog, a clock that ticks by hand.
// answer: what the student presses in a question: 'yes', '' (the other button) or null (nothing yet)
// store: what the browser has saved, null for a browser that stores nothing
function app([from, to] = ['', ''], store = {}, hash = '') {
  const listeners = {}, files = [], asked = [], entries = [hash];
  let at = 0, tick = null;
  const listen = (name, f) => { (listeners[name] = listeners[name] || []).push(f); };
  const fire   = name => (listeners[name] || []).forEach(f => f());
  const element = () => new Proxy(function () {}, {
    get: (t, k) => k === 'classList' ? { toggle() {} } : k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : element(),
    set: () => true, apply: () => element(),
  });
  const part = () => ({ hidden: true, innerHTML: '', focus() {}, querySelectorAll: () => [], classList: { toggle() {} } });
  const parts = { page: part(), 'welcome-screen': part(), 'exam-screen': part(), 'wlc-body': part(), 'ex-side': part(), 'exam-card': part() };
  const site = { answer: 'yes', asked, store, files, parts, fire, press: value => { box.returnValue = value; box.close(); } };
  const box = parts.ask = {
    open: false,
    showModal() {
      box.open = true;
      asked.push(box.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
      if (asked.length > 100) throw new Error('asks for ever');
      if (site.answer !== null) site.press(site.answer);
    },
    close() {
      box.open = false;
      setImmediate(() => box.onclose());      // a browser tells it a moment later
    },
  };
  const c = {
    console: { ...console, warn() {} }, scrollTo() {}, scrollY: 0, innerHeight: 800, addEventListener: listen,
    localStorage: store && { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: id => parts[id] || element(), querySelector: element, querySelectorAll: () => [], addEventListener: listen, removeEventListener() {}, createElement: element, body: element() },
    setInterval: f => { tick = f; return 1; }, clearInterval: () => { tick = null; }, matchMedia: () => ({ matches: false }),
    Blob: class { constructor(content) { files.push(content.join('')); } }, URL: { createObjectURL: () => '', revokeObjectURL() {} },
    location: {
      pathname: '/', search: '',
      get hash() { return entries[at].length > 1 ? entries[at] : ''; },
      set hash(address) { entries.splice(at + 1, Infinity, '#' + address); at++; fire('hashchange'); },
    },
    history: {
      pushState: (state, title, url) => { entries.splice(at + 1, Infinity, url.startsWith('#') ? url : ''); at++; },
      replaceState: (state, title, url) => { entries[at] = url.startsWith('#') ? url : ''; },
    },
  };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(SOURCE.replace(from, () => to) + `
    ;Object.assign(window, { EXAMS, TOPICS, TOPIC_OF, ANSWER_PDF, setAnswers: a => { answers = a; }, setTime: s => { secondsLeft = s; },
      practiceNow: () => practice, runs: () => currentExamKey, given: () => answers, shownYear: () => openYear, level });`, c);
  fire('DOMContentLoaded');
  return Object.assign(site, {
    c, EXAMS: c.EXAMS,
    run: code => vm.runInContext(code, c),
    tick: () => tick && tick(),
    back: () => { at--; fire('hashchange'); },
    hash: () => entries[at],
    entries: () => entries.slice(0, at + 1),
    screen: () => ['welcome-screen', 'page', 'exam-screen'].filter(id => !parts[id].hidden).join(),
    html: () => parts.page.innerHTML,
    stats: () => JSON.parse(store[STATS]),
    later: () => new Promise(done => setImmediate(done)),     // everything already promised has happened
  });
}

const tests = exam => exam.questions.filter(q => q.type === 'mcq');
const opens = exam => exam.questions.filter(q => q.type === 'open');
const count = (html, what) => html.split(what).length - 1;
const plain = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

// a finished exam: everything right, except `wrong` (another letter), `blank`, and the open answers graded in `grades`
function session(EXAMS, key, date, { wrong = [], blank = [], grades = {} }) {
  const mcqResults = tests(EXAMS[key]).map(q => {
    const other = ['ა', 'ბ', 'გ', 'დ'].find(l => !(q.answer || '').includes(l));
    const selected = blank.includes(q.bank) ? null : wrong.includes(q.bank) ? other : (q.answer || 'ა').split('|')[0];
    return { qId: q.id, num: q.num, text: '', selected, correct: q.answer, isRight: q.answer ? !wrong.includes(q.bank) && !blank.includes(q.bank) : null };
  });
  const open = opens(EXAMS[key]);
  return { id: +new Date(date), examKey: key, year: EXAMS[key].year, label: key, date, mcqResults, rechecked: true,
    openResults: open.map(q => ({ qId: q.id, num: q.num, text: '', typed: 'x', items: [] })),
    openGrades: Object.fromEntries(open.filter(q => q.bank in grades).map(q => [q.id, grades[q.bank]])) };
}
const marks = (exam, value) => Object.fromEntries(opens(exam).map(q => [q.bank, value]));
const first = (exam, n) => tests(exam).filter(q => q.answer).slice(0, n).map(q => q.bank);

async function checkPractice(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  const { TOPICS, TOPIC_OF } = c;
  const banks = list => Array.from(list, k => k.q.bank).sort();
  const has = (key, bank) => assert(EXAMS[key].questions.some(q => q.bank === bank), `${key} no longer holds ${bank}: update this check`);
  ['m45', 'm31', 'm17', 'o01', 'o02'].forEach(b => has('mt1v-1', b));
  ['m31', 'n20', 'b1q5'].forEach(b => has('finv-1', b));
  has('finv-2', 'n05');

  const sessions = [
    session(EXAMS, 'mt1v-1', '2026-11-01T10:00:00Z', { wrong: ['m45', 'm31'], blank: ['m17'], grades: { o01: false, o02: true } }),
    session(EXAMS, 'finv-1', '2026-12-20T10:00:00Z', { wrong: ['n20'], grades: { b1q5: false } }),       // m31 is right this time
    session(EXAMS, 'finv-2', '2026-12-21T10:00:00Z', {}),                                               // n05 has no known answer
  ];
  store[STATS] = JSON.stringify({ sessions });
  store[PROGRESS] = '{"examKey":"finv-3"}';                                                      // an unfinished exam waits

  let known = c.knowledge();
  assert.deepStrictEqual(banks(c.mistakesOf(known, 'შუალედური 1')), ['m17', 'm45', 'o01'], 'midterm 1: wrong, blank and ✗, but not m31 (corrected later)');
  assert.deepStrictEqual(banks(c.mistakesOf(known, 'ფინალური')), ['b1q5', 'n20']);
  assert.strictEqual(c.mistakesOf(known, 'შუალედური 2').length, 0);
  assert(!known.some(k => k.q.bank === 'n05'), 'a question without a known answer is never counted');

  // the weak topics come with the section of the book that teaches the missed question
  c.go('stats-topics');
  const topic  = TOPICS[TOPIC_OF.n20[0]];
  const advice = topic.read[TOPIC_OF.n20[1][0]];
  assert(s.html().includes(topic.title) && s.html().includes(`<li>${advice}</li>`), 'reading advice for n20');
  assert.strictEqual(count(s.html(), '<li>'), new Set(known.filter(k => !k.ok).flatMap(k => TOPIC_OF[k.q.bank][1].map(n => TOPIC_OF[k.q.bank][0] + '-' + n))).size,
    'only what the missed questions need');
  c.go('stats');
  assert(/startMistakes\('შუალედური 1'\)">.*?<small>3 კითხვა/.test(s.html()), 'three mistakes to practise in midterm 1');
  assert(!s.html().includes(`startMistakes('შუალედური 2')`) && s.html().includes('ჯერ არ გაგივლიათ'), 'nothing to practise in midterm 2');
  assert(!s.html().includes('ერთ ტესტში მაქსიმუმ'), 'the limit is named only when it matters');

  // the mistakes test of midterm 1: exactly its three questions, one right, one wrong, the open one corrected
  c.startMistakes('შუალედური 1');
  assert.strictEqual(s.screen(), 'exam-screen');
  const qs = EXAMS.practice.questions;
  assert.deepStrictEqual(Array.from(qs, q => q.bank).sort(), ['m17', 'm45', 'o01']);
  assert.deepStrictEqual(Array.from(qs, q => q.type), ['mcq', 'mcq', 'open'], 'tests first');
  const q = b => qs.find(x => x.bank === b);
  c.setAnswers({ [q('m45').id]: q('m45').answer, [q('m17').id]: ['ა', 'ბ', 'გ', 'დ'].find(l => l !== q('m17').answer), ['open_' + q('o01').id]: 'x' });
  await c.submitExam();
  assert.strictEqual(s.asked.length, 1, 'finishing a practice test is asked about');
  const id = c.practiceNow().stats.sessions[0].id;
  assert(s.hash() === `#result-${id}` && s.html().includes('შეცდომების ტესტი: შუალედური 1'));

  // its written answer has no grade yet: leaving asks first, and staying keeps the result open
  s.answer = '';
  c.go('stats');
  await s.later();
  assert(s.asked.length === 2 && c.practiceNow() && s.hash() === `#result-${id}`, 'the ungraded answer is not lost without a question');
  c.gradeOpenResult(id, q('o01').id, true);
  c.go('stats');
  await s.later();
  assert.strictEqual(s.asked.length, 2, 'everything is graded: nothing to ask');

  const saved = s.stats();
  assert.deepStrictEqual(saved.sessions, JSON.parse(JSON.stringify(sessions)), 'practice must not touch the exam sessions');
  assert.strictEqual(store[PROGRESS], '{"examKey":"finv-3"}', 'the unfinished exam is still there');
  assert(!('practice' in EXAMS) && c.practiceNow() === null, 'the practice test is gone');
  known = c.knowledge();
  assert.deepStrictEqual(banks(c.mistakesOf(known, 'შუალედური 1')), ['m17'], 'corrected questions leave the list, the missed one stays');

  // a later exam outweighs practice; a practised mistake waits behind the ones not practised yet
  saved.sessions.push(session(EXAMS, 'mt1v-1', '2099-01-01T10:00:00Z', { wrong: ['m45'], grades: {} }));
  store[STATS] = JSON.stringify(saved);
  assert.deepStrictEqual(banks(c.mistakesOf(c.knowledge(), 'შუალედური 1')), ['m45']);

  // topic practice: only that topic, the missed question first
  c.startMistakes('ფინალური');
  assert(s.parts['ex-side'].innerHTML.includes('ღია კითხვები') && !s.parts['ex-side'].innerHTML.includes('თემა'), 'one open question for two points is no essay topic');
  s.answer = 'yes';
  await c.exitExam();
  c.startTopic(TOPIC_OF.n20[0]);
  assert(EXAMS.practice.questions.every(x => TOPIC_OF[x.bank][0] === TOPIC_OF.n20[0]) && EXAMS.practice.questions[0].bank === 'n20');
  s.answer = 'yes';
  await c.exitExam();
  assert(!('practice' in EXAMS) && s.hash() === '#stats', 'left for the statistics');

  // more mistakes than one test takes: 30 tests and 10 open questions at most, and the page says so
  store[STATS] = JSON.stringify({ sessions: ['mt1v-1', 'mt1v-2', 'mt1v-3', 'mt1v-4', 'mt1v-5'].map((key, i) =>
    session(EXAMS, key, `2026-11-0${i + 1}T10:00:00Z`, { wrong: first(EXAMS[key], 10), grades: marks(EXAMS[key], false) })) });
  c.go('stats-history');
  c.go('stats');
  assert(s.html().includes('ერთ ტესტში მაქსიმუმ 30 ტესტური და 10 ღია კითხვაა'));
  c.startMistakes('შუალედური 1');
  assert.deepStrictEqual([tests(EXAMS.practice).length, opens(EXAMS.practice).length], [30, 10]);
}

async function checkStartPage(plant) {
  const s = app(plant), { c, store, EXAMS, fire } = s;
  const says   = paper => (c.welcomeHtml().match(new RegExp(`aria-label="${paper}: ([^"]*)"`)) || [])[1];
  const opened = () => c.welcomeHtml().match(/wlc-exam is-open" data-year="([^"]*)"/)[1];

  // a new student: every variant is „გაუვლელი“, nothing to continue or to correct, two PDFs for every exam
  let html = c.welcomeHtml();
  assert(s.screen() === 'welcome-screen' && s.parts['wlc-body'].innerHTML === html, 'the site opens on it');
  assert.strictEqual(count(html, '<span>გაუვლელი</span>'), 18, 'eighteen variants, none taken');
  assert(!html.includes('ახალი'), '„ახალი“ reads as newly added');
  assert(!html.includes('startMistakes') && !html.includes('wlc-unfinished'));
  assert.strictEqual(opened(), 'ფინალური');
  Object.entries(c.ANSWER_PDF).forEach(([year, name]) => {
    const column = html.match(new RegExp(`<section class="wlc-exam[^"]*" data-year="${year}">([^]*?)</section>`))[1];
    [[name, 'ყველა კითხვა პასუხებით'], [`${name}-nabijebi`, 'კონსპექტი ნაბიჯ-ნაბიჯ']].forEach(([file, title]) => {
      assert(column.includes(`href="pdf/${file}.pdf" download="ბიოლოგიური ფსიქოლოგია – ${year} – ${title}.pdf"`) && column.includes(`<span>${title}</span>`), `no button „${title}“ for ${year}`);
      assert.strictEqual(fs.readFileSync(path.join(ROOT, 'pdf', `${file}.pdf`)).subarray(0, 5).toString(), '%PDF-');
    });
  });

  // results: the best finished attempt; an attempt with ungraded open answers does not hide it, alone it asks for grading
  const taken = (key, date, wrong, grade) => session(EXAMS, key, date, { wrong: first(EXAMS[key], wrong), grades: grade === undefined ? {} : marks(EXAMS[key], grade) });
  const sessions = [
    taken('finv-1', '2026-12-20T10:00:00Z', 1, true),     // 39 of 40
    taken('finv-1', '2026-12-21T10:00:00Z', 4, true),     // 36 of 40
    taken('finv-1', '2026-12-22T10:00:00Z', 0),
    taken('finv-4', '2026-12-22T11:00:00Z', 0),
    taken('mt2v-1', '2026-12-10T10:00:00Z', 4, true),     // 16 of 20
    taken('mt2v-2', '2026-12-11T10:00:00Z', 5, true),     // 15 of 20
    taken('mt2v-3', '2026-12-12T10:00:00Z', 5, false),    // 10 of 20
  ];
  store[STATS] = JSON.stringify({ sessions });
  assert.strictEqual(says('ფინალური, ვარიანტი I'), '98%');
  assert.strictEqual(says('ფინალური, ვარიანტი IV'), 'შეაფასეთ');
  assert.strictEqual(says('ფინალური, ვარიანტი V'), 'გაუვლელი');
  assert.strictEqual(says('შუალედური 2, ღია კითხვები'), '16 კითხვა');
  html = c.welcomeHtml();
  [['I', 'good', '80%'], ['II', 'mid', '75%'], ['III', 'low', '50%']].forEach(([n, state, pct]) =>
    assert(html.includes(`is-${state}" onclick="openPaper('mt2v-${n.length}')" aria-label="შუალედური 2, ვარიანტი ${n}: ${pct}"`), `midterm 2, ${n}: ${pct} is ${state}`));
  assert(html.includes('<small>7 გავლილი გამოცდა</small>'));
  assert(!html.includes('ძველი ბუკლეტები'), 'only today\'s papers were taken');
  const missed = year => c.mistakesOf(c.knowledge(), year).length;
  assert(missed('შუალედური 2') > 0 && missed('შუალედური 1') === 0);
  assert(html.includes(`startMistakes('შუალედური 2')`) && html.includes(`<small>${missed('შუალედური 2')} კითხვა</small>`), 'the mistakes of midterm 2');
  assert(!html.includes(`startMistakes('შუალედური 1')`), 'midterm 1 has nothing to practise');

  // booklets taken before the papers were rearranged: today's variants are other tests, but the page says what was done
  store[STATS] = JSON.stringify({ sessions: [...sessions,
    taken('mt1-1', '2026-10-25T10:00:00Z', 3, true),      // 27 of 30
    taken('mt1-1', '2026-10-26T10:00:00Z', 6, true),
    taken('mt1-3', '2026-10-27T10:00:00Z', 0)] });
  assert.strictEqual(says('შუალედური 1, ვარიანტი I'), 'გაუვლელი');
  assert.strictEqual(says('შუალედური 1, ძველი ბუკლეტები'), '2 გავლილი, 90%', 'two old booklets of midterm 1, the best result');
  assert(!says('შუალედური 2, ძველი ბუკლეტები') && !says('ფინალური, ძველი ბუკლეტები'));
  store[STATS] = JSON.stringify({ sessions });

  // every paper leads where its button says: to its cover, to the grading, back into the exam
  c.openPaper('finv-5');
  assert(s.hash() === '#start-finv-5' && s.html().includes('ვარიანტი V'));
  c.openPaper('finv-4');
  assert(s.hash() === `#result-${sessions[3].id}` && s.html().includes('საბოლოო შედეგი 5 ღია პასუხის შეფასების შემდეგ გამოჩნდება'));

  // a paper archived while a student was in the middle of it: no tile, but it can still be finished
  store[PROGRESS] = JSON.stringify({ examKey: 'fin-4', answers: {}, qIndex: 3 });
  assert(EXAMS['fin-4'].hidden && !says('ფინალური, მოკლე კითხვები'));
  assert(c.welcomeHtml().includes('ფინალური, მოკლე კითხვები</strong>'), 'an unfinished archived paper is lost');
  await c.discardProgress();

  // an unfinished exam: saved while it runs and when it is left; deleted, it stays deleted whatever the browser does next
  await c.startExam('mt1v-2');
  const [test, open] = [tests(EXAMS['mt1v-2']), opens(EXAMS['mt1v-2'])];
  c.setAnswers({ [test[0].id]: 'ა', ['open_' + open[0].id]: 'პასუხი', ['open_' + open[1].id]: ' ' });
  delete store[PROGRESS];
  fire('beforeunload');
  assert(store[PROGRESS], 'a refresh in the middle of an exam loses nothing');
  c.document.hidden = true;
  c.document.visibilityState = 'hidden';
  c.navigate(1);
  assert.strictEqual(JSON.parse(store[PROGRESS]).qIndex, 1, 'a background tab keeps saving');
  delete store[PROGRESS];
  fire('visibilitychange');
  assert(!store[PROGRESS], 'an exam deleted in another tab was brought back by the background one');
  c.document.hidden = false;
  c.document.visibilityState = 'visible';
  await c.exitExam();
  assert.strictEqual(s.screen(), 'welcome-screen');
  assert.strictEqual(says('შუალედური 1, ვარიანტი II'), 'დაწყებული');
  assert(c.welcomeHtml().includes('შუალედური 1, II ვარიანტი') && c.welcomeHtml().includes('20 კითხვიდან 2 შევსებულია'));
  assert.strictEqual(opened(), 'შუალედური 1', 'a narrow screen opens on the exam started last');
  c.openPaper('mt1v-2');
  assert(s.screen() === 'exam-screen' && c.given()[test[0].id] === 'ა', 'the button of an unfinished paper goes on with it');
  await c.exitExam();
  await c.discardProgress();
  c.document.visibilityState = 'hidden';
  fire('visibilitychange');
  fire('beforeunload');
  assert(!store[PROGRESS], 'the deleted exam came back');
  assert.strictEqual(says('შუალედური 1, ვარიანტი II'), 'გაუვლელი');
}

// The list of the exams beside the paper that is open
async function checkCover(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  c.go('start-finv-7');
  assert(s.html().includes(EXAMS['finv-7'].about[1]) && s.html().includes('ტესტის მაქსიმალური ქულაა - 40.') && s.html().includes('ტესტის შესასრულებლად გეძლევათ 2 სთ 30 წთ.'), 'the cover of variant VII');
  assert(/aria-pressed="true"[^>]*>ვარიანტი VII</.test(s.html()) && count(s.html(), 'aria-pressed="true"') === 1, 'the open paper is marked in the list');
  assert(s.html().includes('სავარაუდო პასუხები დაგენერირებულია'), 'the origin of the paper stands on it');

  // results and colours in the list; the button goes on with an unfinished exam, starting anew asks first
  store[STATS] = JSON.stringify({ sessions: [session(EXAMS, 'finv-1', '2026-12-20T10:00:00Z', { wrong: first(EXAMS['finv-1'], 14), grades: marks(EXAMS['finv-1'], true) })] });   // 26 of 40
  store[PROGRESS] = JSON.stringify({ examKey: 'finv-2', answers: { [tests(EXAMS['finv-2'])[0].id]: 'ა' }, qIndex: 0, secondsLeft: 100 });
  c.go('start-finv-2');
  assert(s.html().includes('<b class="lv-weak">65%</b>') && s.html().includes('<b class="lv-todo">დაწყებული</b>') && s.html().includes('<span>გაუვლელი</span>'));
  assert(s.html().includes('onclick="resumeExam()"') && s.html().includes(`onclick="startExam('finv-2')">თავიდან დაწყება`));
  c.go('start-finv-1');
  assert(!s.html().includes('resumeExam()'), 'another paper simply starts');

  // „შეაფასეთ“ in the list opens the answers that wait for a grade
  const waits = session(EXAMS, 'finv-3', '2026-12-21T10:00:00Z', {});
  store[STATS] = JSON.stringify({ sessions: [waits] });
  c.go('start-finv-1');
  assert(new RegExp(`go\\('result-${waits.id}'\\)">ვარიანტი III<span><b class="lv-todo">შეაფასეთ`).test(s.html()));
}

async function checkRefresh(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  const saved    = () => s.stats().sessions;
  const outdated = () => saved().filter(x => c.isOutdated(x)).map(x => x.examKey);
  const see      = tab => { c.go('start-mt1v-1'); c.go('stats' + tab); return s.html(); };
  const button   = () => see('').includes('recheckAllSessions()');

  // every paper taken just now, by the code of the site itself: nothing to refresh
  const keys = Object.keys(EXAMS).filter(k => !EXAMS[k].hidden);
  let clock = 1.8e12;
  s.run('Date.now = () => window.clock');
  for (const key of keys) {
    c.clock = clock += 1000;                                                                // every result has its own number
    await c.startExam(key);
    c.setAnswers(Object.fromEntries(EXAMS[key].questions.map(q => q.type === 'mcq' ? [q.id, 'ა'] : ['open_' + q.id, 'პასუხი'])));
    await c.submitExam(true);
  }
  assert.strictEqual(saved().length, keys.length);
  assert.deepStrictEqual(outdated(), [], 'a test taken just now has nothing to refresh');
  assert(!button(), 'the refresh button after a new test');
  assert(!see('-history').includes('საიტზე შეიცვალა'));

  // the key of one question changes on the site: only the test that holds it is marked and refreshed
  const stats = s.stats();
  stats.sessions.find(x => x.examKey === 'finv-4').openGrades = Object.fromEntries(opens(EXAMS['finv-4']).map(q => [q.id, true]));
  stats.sessions.push({ ...stats.sessions[0], id: 5, examKey: 'mt0-9' });                    // its paper no longer exists: left as it is
  store[STATS] = JSON.stringify(stats);
  const before = saved(), points = c.computeReviewTotals(before.find(x => x.examKey === 'finv-4'), EXAMS['finv-4']).totalRight;
  EXAMS['finv-4'].questions.find(q => q.answer === 'ა').answer = 'ბ';
  assert.deepStrictEqual(outdated(), ['finv-4']);
  assert(button() && s.html().includes('საიტზე შეიცვალა 1 გავლილი გამოცდის'));
  assert.strictEqual(count(see('-history'), '>საიტზე შეიცვალა<'), 1);
  await c.recheckAllSessions();
  assert(s.asked.pop().includes('1 გამოცდის ქულა შეიცვალა'), 'the page says what the refresh changed');
  assert.deepStrictEqual(outdated(), []);
  assert(!button(), 'the button goes once the result is refreshed');
  assert(see('-history').includes(`${points - 1} / 40<small>ადრე: ${points} / 40</small>`), 'the points before and after');
  assert.deepStrictEqual(saved().filter(x => x.examKey !== 'finv-4'), before.filter(x => x.examKey !== 'finv-4'), 'the other results stay as they are');

  // the next change is noticed too: a model answer, then a question
  opens(EXAMS['finv-4'])[0].single_answer += ' დამატება';
  assert.deepStrictEqual(outdated(), ['finv-4']);
  await c.recheckAllSessions();
  assert(s.asked.pop().includes('ქულები არ შეცვლილა'));
  EXAMS['mt2v-1'].questions[0].text = 'შეცვლილი კითხვა';
  assert.deepStrictEqual(outdated(), ['mt2v-1']);
  await c.recheckAllSessions();
  assert(!button() && see('-history').includes(`ადრე: ${points} / 40`), 'the former points are not forgotten');
}

// Nothing is deleted, cleared or finished by one press: a question comes first, and „no“ changes nothing
async function checkQuestions(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  const sessions = [
    session(EXAMS, 'mt1v-1', '2026-11-01T10:00:00Z', { wrong: ['m45'], grades: marks(EXAMS['mt1v-1'], true) }),
    session(EXAMS, 'mt2v-1', '2026-12-01T10:00:00Z', { wrong: first(EXAMS['mt2v-1'], 2), grades: marks(EXAMS['mt2v-1'], true) }),
  ];
  const five = Object.fromEntries(tests(EXAMS['finv-3']).slice(0, 5).map(q => [q.id, 'ა']));
  const reset = () => {
    store[STATS] = JSON.stringify({ sessions });
    store[PROGRESS] = JSON.stringify({ examKey: 'finv-3', qIndex: 2, answers: five, secondsLeft: 3000 });
  };

  // every button of every page that speaks of deleting, clearing, finishing or starting anew, pressed with the answer „no“
  const pages = ['', 'start-finv-3', 'start-finv-1', 'stats', 'stats-topics', 'stats-history', 'stats-mistakes', `result-${sessions[0].id}`, 'exam'];
  const pressed = new Set();
  for (const address of pages) {
    reset();
    c.go('stats');
    c.go(address);
    const html = [s.parts[s.screen()], s.parts['wlc-body'], s.parts['ex-side']].map(p => p.innerHTML).join('');
    const risky = [...html.matchAll(/<button[^>]*?onclick="([^"]*)"[^>]*>(.*?)<\/button>/gs)]
      .filter(([tag, , text]) => /წაშლ|გასუფთავ|დასრულ|თავიდან/.test(plain(text) + (tag.match(/aria-label="([^"]*)"/) || [])[1]));
    for (const [, action] of risky) {
      const before = JSON.stringify(store), n = s.asked.length, runs = c.runs();
      s.answer = '';
      s.run(action);
      await s.later();
      assert.strictEqual(s.asked.length, n + 1, `no question before ${action}`);
      assert(/გაუქმება|დარჩენა|გაგრძელება/.test(s.asked[n]), 'the question has a way back');
      assert(JSON.stringify(store) === before && c.runs() === runs, `„no“ and still ${action}`);
      pressed.add(action.replace(/\d{5,}/, 'N'));
    }
    s.answer = 'yes';
    if (c.runs()) await c.exitExam();
  }
  assert.deepStrictEqual([...pressed].sort(), ['confirmReset()', 'deleteAttempt(N)', 'discardProgress()', `startExam('finv-3')`, 'submitExam()'], 'all five kinds of buttons were found and pressed');

  // „yes“ does it, and only that
  reset();
  c.go('stats-history');
  await c.deleteAttempt(sessions[0].id);
  assert(s.asked.pop().includes('შუალედური 1, ვარიანტი I, 1 ნოემბერი'), 'the question names the exam');
  assert.deepStrictEqual(s.stats().sessions.map(x => x.examKey), ['mt2v-1']);
  await c.confirmReset();
  assert(/1 გამოცდის შედეგი.*ექსპორტი/.test(s.asked.pop()), 'clearing names what is lost and offers the export');
  assert(!store[STATS] && store[PROGRESS], 'the statistics are cleared, the unfinished exam is not');
  assert(s.html().includes('ჯერ ცარიელია'));
  c.go('');
  await c.discardProgress();
  assert(s.asked.pop().includes('ფინალური, ვარიანტი III: შევსებულია 5 კითხვა') && !store[PROGRESS]);

  // another exam takes the place of an unfinished one only after a question; an empty one is no loss
  reset();
  s.answer = '';
  await c.startExam('finv-1');
  assert(!c.runs() && JSON.parse(store[PROGRESS]).examKey === 'finv-3' && s.asked.pop().includes('წინა გამოცდა დაუსრულებელია'));
  s.answer = 'yes';
  await c.startExam('finv-1');
  assert(c.runs() === 'finv-1' && JSON.parse(store[PROGRESS]).examKey === 'finv-1');
  await c.exitExam();
  s.asked.length = 0;
  await c.startExam('finv-2');
  assert(c.runs() === 'finv-2' && !s.asked.length, 'nothing was filled in: no question');

  // the question before the end names what is missing
  const [a, b] = [tests(EXAMS['finv-2']), opens(EXAMS['finv-2'])];
  c.setAnswers({ ...Object.fromEntries(a.slice(2).map(q => [q.id, 'ა'])), ...Object.fromEntries(b.map(q => ['open_' + q.id, 'პასუხი'])) });
  s.answer = '';
  await c.submitExam();
  assert(s.asked.pop().includes('პასუხი აკლია კითხვებს: 1, 2. დასრულების შემდეგ') && c.runs());
  c.setAnswers({ ...c.given(), [a[0].id]: 'ა', [a[1].id]: 'ა' });
  await c.submitExam();
  assert(s.asked.pop().includes('ყველა კითხვას უპასუხეთ') && c.runs());

  // the time runs out while a question is open: the exam ends without an answer and is counted once
  s.answer = null;
  const waiting = c.submitExam();
  c.setTime(1);
  s.tick();
  await waiting;
  assert(!c.runs() && !s.parts.ask.open && !store[PROGRESS] && s.stats().sessions.length === 3, 'one result, no question left open');
  assert(s.html().includes('დრო ამოიწურა: '));

  // „yes“ is pressed in the very last second: still one result
  await c.startExam('finv-5');
  const last = c.submitExam();
  s.press('yes');
  c.setTime(1);
  s.tick();
  await last;
  assert.strictEqual(s.stats().sessions.length, 4);
}

// The address says what is open: the back button and a refresh lead to the right place
async function checkAddresses(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  c.go('start-mt1v-1');
  await c.startExam('mt1v-1');
  assert.deepStrictEqual(s.entries(), ['', '#start-mt1v-1', '#exam']);
  c.choose('ბ');
  c.navigate(1);

  // back in the middle of an exam asks; „no“ stays, „yes“ leaves and keeps the answers
  s.answer = '';
  s.back();
  await s.later();
  assert(s.asked.length === 1 && c.runs() && s.hash() === '#exam', 'the back button must not leave an exam silently');
  const reload = app(plant, { ...store }, '#exam');
  assert(reload.screen() === 'exam-screen' && Object.values(reload.c.given()).join() === 'ბ' && JSON.parse(reload.store[PROGRESS]).qIndex === 1, 'a refresh goes on with the exam');
  s.answer = 'yes';
  s.back();
  await s.later();
  assert(!c.runs() && s.screen() === 'welcome-screen' && s.hash() === '' && JSON.parse(store[PROGRESS]).qIndex === 1);

  // a finished exam takes the place of the running one: back leads to its cover
  c.go('start-mt1v-1');
  c.resumeExam();
  await c.submitExam();
  const id = s.stats().sessions[0].id;
  assert.deepStrictEqual(s.entries().slice(-2), ['#start-mt1v-1', `#result-${id}`]);
  assert(s.html().includes('გამოცდა დასრულდა'));
  s.back();
  assert(s.hash() === '#start-mt1v-1' && s.html().includes('class="cv"'));
  assert(app(plant, { ...store }, `#result-${id}`).html().includes('გავლილია: '), 'a refresh shows the same result');

  // the parts of the statistics are one step in the history
  c.go('stats');
  s.run(s.html().match(/onclick="(go\('stats-history', true\))"/)[1]);
  assert(s.html().includes('class="hs"') && s.hash() === '#stats-history');
  s.back();
  assert.strictEqual(s.hash(), '#start-mt1v-1');

  // an address of nothing opens the start page
  ['#start-constructor', '#start-mt1-1', '#result-1', '#result-constructor', '#nothing', '#exam', '#', '#start-'].forEach(hash => {
    const other = app(plant, {}, hash);
    assert(other.screen() === 'welcome-screen' && other.hash() === (hash === '#' ? '#' : ''), hash);
  });
  assert(app(plant, { ...store }, '#stats-constructor').html().includes('class="sx-cols"'));
}

// A browser that stores nothing: the exam, its result and the statistics still work until the page is closed
async function checkNoStorage(plant) {
  const s = app(plant, null), { c, EXAMS } = s;
  await c.startExam('mt2v-1');
  c.choose('ა');
  await c.exitExam();
  assert(c.welcomeHtml().includes('16 კითხვიდან 1 შევსებულია'));
  c.resumeExam();
  await c.submitExam();
  assert(s.html().includes('გამოცდა დასრულდა') && count(s.html(), 'class="rv-q"') === 16, 'the result is shown');
  c.go('stats');
  assert(s.html().includes('1 გავლილი გამოცდა'));
  await c.confirmReset();
  assert(s.html().includes('ჯერ ცარიელია'));
}

// Four colours; the start page changes its own at the same limits
function checkLevels(plant) {
  const { c, EXAMS } = app(plant);
  assert.deepStrictEqual([0, 54, 55, 69, 70, 79, 80, 100].map(c.level), ['lv-bad', 'lv-bad', 'lv-weak', 'lv-weak', 'lv-fair', 'lv-fair', 'lv-good', 'lv-good']);
  const exam = EXAMS['mt2v-1'];      // 15 tests and a topic for 5 points
  for (let wrong = 0; wrong <= 15; wrong++) {
    const { state, text } = c.bestResult([session(EXAMS, 'mt2v-1', '2026-12-01T10:00:00Z', { wrong: first(exam, wrong), grades: marks(exam, true) })]);
    const colour = { good: ['lv-good'], mid: ['lv-weak', 'lv-fair'], low: ['lv-bad'] }[state];
    assert(colour.includes(c.level(parseInt(text))), `${text} is ${state} on the start page and ${c.level(parseInt(text))} in the statistics`);
  }
}

// The numbers of the statistics, also with results of papers and versions that are gone
async function checkStatistics(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  const see = tab => { c.go('start-mt1v-1'); c.go('stats' + tab); return s.html(); };
  assert(see('').includes('ჯერ ცარიელია') && s.html().includes('pickStatsFile()'), 'a new student can bring the results of another device');

  const full = (key, date, wrong) => session(EXAMS, key, date, { wrong: first(EXAMS[key], wrong), grades: marks(EXAMS[key], true) });
  const old = full('mt1-1', '2026-10-25T10:00:00Z', 3);                                                                      // an archived booklet, 27 of 30
  delete old.openResults;
  const gone = { ...full('mt1-1', '2026-10-20T10:00:00Z', 0), examKey: 'mt0-9' };                                            // a paper that no longer exists
  const list = [gone, old, full('mt2v-1', '2026-12-10T10:00:00Z', 5), full('mt2v-1', '2026-12-11T10:00:00Z', 1),             // 15 and 19 of 20
    session(EXAMS, 'mt2v-2', '2026-12-12T10:00:00Z', {})];                                                                   // its topic waits for a grade
  list[2].shift = [-1, 0];
  delete list[4].openGrades;
  store[STATS] = JSON.stringify({ sessions: list });

  let html = see('');
  assert(html.includes('4 გავლილი გამოცდა') && html.includes('<strong>შუალედური 2, ვარიანტი II:</strong> 1 ღია პასუხი შესაფასებელია'));
  assert(plain(html).includes('შუალედური 2 85% საშუალო შედეგი, 2 გამოცდა 34 ქულა 40-დან, ღია: 2 / 2'), 'the two graded attempts: 34 of 40');
  assert(plain(html).includes('შუალედური 1 90% ერთი გამოცდა, 25 ოქტომბერი 27 ქულა 30-დან'));
  assert(plain(html).includes('სულ ქულა 61 / 70 (87%)') && plain(html).includes('დაკარგული ქულა 9'));
  assert.strictEqual(count(html, 'aria-label="ვარიანტი I (ძველი), 25 ოქტომბერი: 90%"'), 1, 'one bar for the old booklet');

  html = see('-history');
  assert.strictEqual(count(html, 'class="hs-go"'), 4);
  assert(html.indexOf('12 დეკემბერი') < html.indexOf('11 დეკემბერი') && html.indexOf('10 დეკემბერი') < html.indexOf('25 ოქტომბერი'), 'the latest first');
  assert(html.includes('<small>ვარიანტი I (ძველი)</small>') && html.includes('შესაფასებელი') && html.includes('ადრე: 16 / 20'));
  c.showYear('შუალედური 1');
  assert(count(s.html(), 'class="hs-go"') === 1 && s.html().includes('(ძველი)'), 'only midterm 1');
  c.go(`result-${old.id}`);
  s.back();
  assert.strictEqual(count(s.html(), 'class="hs-go"'), 1, 'back from a result: still only midterm 1');
  see('');
  assert.strictEqual(count(see('-history'), 'class="hs-go"'), 4, 'opened anew: all exams');

  // a question that stands in two papers is one mistake
  const shared = tests(EXAMS['mt1v-1']).map(q => q.bank).find(b => tests(EXAMS['finv-1']).some(q => q.bank === b));
  store[STATS] = JSON.stringify({ sessions: [
    session(EXAMS, 'mt1v-1', '2026-11-01T10:00:00Z', { wrong: [shared], grades: marks(EXAMS['mt1v-1'], true) }),
    session(EXAMS, 'finv-1', '2026-12-01T10:00:00Z', { blank: [shared], grades: { ...marks(EXAMS['finv-1'], true), b1q5: false } })] });
  html = see('-mistakes');
  assert.strictEqual(count(html, 'class="fold ms"'), 2);
  assert(html.includes('<summary><b>2×</b>') && html.includes('შუალედური 1, ფინალური: 2 ცდიდან 0 სწორი') && html.includes('თქვენი პასუხი') && html.includes('პასუხი გამოტოვებულია'));
  c.showYear('შუალედური 1');
  assert.strictEqual(count(s.html(), 'class="fold ms"'), 1);

  // the result of an exam: every question with its mark, grading, the mistakes alone; nothing typed becomes code
  const typed = opens(EXAMS['finv-1'])[0];
  const paper = session(EXAMS, 'finv-1', '2026-12-02T10:00:00Z', { wrong: first(EXAMS['finv-1'], 3), blank: [tests(EXAMS['finv-1'])[10].bank], grades: {} });
  paper.openResults.find(r => r.qId === typed.id).typed = '<img src=x onerror=alert(1)>';
  store[STATS] = JSON.stringify({ sessions: [paper] });
  c.go(`result-${paper.id}`);
  assert(!s.html().includes('<img') && s.html().includes('&lt;img src=x'), 'a typed answer is shown as text');
  assert.strictEqual(count(s.html(), 'class="rv-q"'), 35);
  assert(plain(s.html()).includes('26 სწორი 3 არასწორი 1 გამოტოვებული 5 შესაფასებელი') && s.html().includes('26 ქულა 40-დან. საბოლოო შედეგი 5 ღია'));
  opens(EXAMS['finv-1']).forEach(q => c.gradeOpenResult(paper.id, q.id, true));
  assert(plain(s.html()).includes('90% 36 ქულა 40-დან') && s.html().includes('<strong class="lv-good">90%'));
  c.gradeOpenResult(paper.id, typed.id, true);
  assert(s.html().includes('საბოლოო შედეგი 1 ღია'), 'the same grade again takes it back');
  c.gradeOpenResult(paper.id, typed.id, false);
  assert(plain(s.html()).includes('85% 34 ქულა 40-დან'));
  c.showOnlyWrong(true);
  assert.strictEqual(count(s.html(), 'class="rv-q"'), 5, 'three wrong, one blank, one open');
}

// The file of one browser opened in another one; a foreign or damaged file changes nothing
async function checkFiles(plant) {
  const s = app(plant), { c, store, EXAMS } = s;
  const one = session(EXAMS, 'mt1v-1', '2026-11-01T10:00:00Z', { wrong: ['m45'], grades: marks(EXAMS['mt1v-1'], true) });
  const two = session(EXAMS, 'finv-1', '2026-12-01T10:00:00Z', { wrong: ['n20'], grades: marks(EXAMS['finv-1'], true) });
  store[STATS] = JSON.stringify({ sessions: [one, two], practice: { m45: [5, true] } });
  c.exportStats();
  const bring = async (site, text) => { await site.c.importStats({ files: [{ text: async () => text }], value: 'x' }); await site.later(); return site.asked.pop(); };

  const other = app(plant, { [STATS]: JSON.stringify({ sessions: [two] }) }, '#stats');
  assert((await bring(other, s.files[0])).includes('დაემატა 1 გამოცდა'));
  assert.deepStrictEqual(other.stats(), JSON.parse(JSON.stringify({ sessions: [one, two], practice: { m45: [5, true] } })), 'the missing exam, in order, and the practice');
  assert((await bring(other, s.files[0])).includes('უკვე გაქვთ'));
  const kept = other.store[STATS];
  const broken = { id: 1, examKey: 'mt1v-1', date: '2026-11-01', mcqResults: [], openResults: [] };
  for (const text of ['not a file', '[]', '{"sessions":5}', JSON.stringify({ sessions: [null, { ...broken, examKey: 'constructor' }, { ...broken, id: "1');alert(1)//" },
    { ...broken, date: 'x' }, { ...broken, mcqResults: [null] }, { ...broken, openGrades: 5 }, { ...broken, shift: 5 }], practice: 'x' })]) {
    assert(/ვერ მოხერხდა|უკვე გაქვთ/.test(await bring(other, text)));
    assert.deepStrictEqual(JSON.parse(other.store[STATS]).sessions, JSON.parse(kept).sessions, text.slice(0, 40));
  }

  // the file for an AI: every question of every exam in full, no HTML
  c.exportForAI();
  const text = s.files[1], mistake = tests(EXAMS['mt1v-1']).find(q => q.bank === 'm45');
  assert.strictEqual(count(text, '\n**'), EXAMS['mt1v-1'].questions.length + EXAMS['finv-1'].questions.length);
  assert(text.includes(`**${mistake.num} [არასწორი]**`) && text.includes('- ქულა: ') && !/<\/?[a-z]/.test(text) && !text.includes('undefined'));
}

// Wrong answers we made up ourselves are never passed off as those of an old exam
function checkComposed(plant) {
  const { c, EXAMS } = app(plant);
  const labelled = q => /დაგენერირებულ/.test(q.explain);
  const all = keep => Object.keys(EXAMS).filter(keep).flatMap(k => tests(EXAMS[k]));
  assert(EXAMS['finv-7'].date.includes('სავარაუდო პასუხები დაგენერირებულია'), 'the cover of variant VII says so');
  assert(c.welcomeHtml().includes(`<p class="wlc-about">${EXAMS['finv-7'].about[0]}</p>`), 'and its button says why it differs');
  assert(all(k => k === 'finv-7').every(labelled) && !all(k => k !== 'finv-7').some(labelled), 'so does every test of it, and no other');
}

const CHECKS = { checkPractice, checkStartPage, checkCover, checkRefresh, checkQuestions, checkAddresses, checkNoStorage, checkLevels, checkStatistics, checkFiles, checkComposed };

const PLANTS = {
  'right answers taken for mistakes': ['k => !k.ok && (k.missedIn', 'k => k.ok && (k.missedIn'],
  'blank tests forgotten': ['q.id in picked ?', 'picked[q.id] ?'],
  'practice results ignored': ['if (k && at > k.at)', 'if (false)'],
  'practice outweighs a later exam': ['if (k && at > k.at)', 'if (k)'],
  'other exams mixed in': ['.has(group))', '.size > 0)'],
  'advice for every section': ['.filter(r => r.hits)', ''],
  'practice not closed': ['\n  practice = null;\n', '\n'],
  'an ungraded practice answer lost silently': ['if (left && !await ask(', 'if (false && !await ask('],
  'the limit of a practice test not named': ['.some(({ year }) => tooMany(', '.every(({ year }) => tooMany('],
  'the worst result shown': ['Math.max(...done)', 'Math.min(...done)'],
  'an ungraded attempt counted': ['tries.filter(t => t.complete)', 'tries'],
  'the unfinished exam not marked': ['saved.examKey === key) return', 'false) return'],
  'typed open answers not counted': ["!!(given['open_' + q.id] || '').trim()", 'false'],
  'mistakes of all exams on every button': ['mistakesOf(known, e.year).length', 'known.filter(k => !k.ok).length'],
  'a narrow screen opens on another exam': ['if (!practice) openYear = exam.year;', ''],
  'a deleted exam comes back': ["  currentExamKey = null;\n}", '}'],
  'a background tab brings a deleted exam back': ['if (document.hidden && !store.get(PROGRESS_KEY)) return;', ''],
  'a changed key goes unnoticed': ['[r.qId, r.text, r.correct]', '[r.qId, r.text, (exam.questions.find(q => q.id === r.qId) || {}).answer]'],
  'a changed model answer goes unnoticed': ['[r.qId, r.text, r.modelAnswer]', '[r.qId, r.text, (exam.questions.find(q => q.id === r.qId) || {}).single_answer]'],
  'unchanged results refreshed as well': ['outdated = stats.sessions.filter(isOutdated);', 'outdated = stats.sessions;'],
  'the former points forgotten': ['session.shift = (session.shift', 'session.moved = (session.shift'],
  'the old booklets forgotten': ['EXAMS[s.examKey] && EXAMS[s.examKey].hidden)', 'false)'],
  'an unfinished archived paper lost': ['p && EXAMS[p.examKey] ? {', 'p && EXAMS[p.examKey] && !EXAMS[p.examKey].hidden ? {'],
  'the note beside variant VII lost': ['p.exam.about ? `<p', 'false ? `<p'],
  'the note on the cover of variant VII lost': ['${exam.about ? `<p', '${false ? `<p'],
  'a composed test without its label': ['თვითონ ეს სამი პასუხი წიგნის მიხედვითაა დაგენერირებული.', ''],
  'the study file under another name': ['-nabijebi`, ', '-konspekti`, '],
  'the study button lost': ["      ${pdf(`${ANSWER_PDF[year]}-nabijebi`, 'კონსპექტი ნაბიჯ-ნაბიჯ')}\n", ''],
  'a PDF button lost': ["'შუალედური 2': 'shualeduri-2'", "'შუალედური 2': 'shualeduri'"],
  'an exam finished without a question': ['if (!timeUp && !await ask(finishQuestion())) return;', ''],
  'the end of the time asks too': ['if (!timeUp && !await', 'if (!await'],
  'a question left open when the time is up': ['  stopExam();\n  closeAsk();', '  stopExam();'],
  'an exam finished twice': ["  if (!running()) return;       // the time ran out while the question was open\n", ''],
  'an unfinished exam deleted without a question': ['if (p && !await ask({', 'if (false && !await ask({'],
  'an attempt deleted without a question': ["if (!await ask({ title: 'წაიშალოს ეს გამოცდა", "if (false && !await ask({ title: 'წაიშალოს ეს გამოცდა"],
  'the statistics cleared without a question': ["if (!await ask({ title: 'გასუფთავდეს", "if (false && !await ask({ title: 'გასუფთავდეს"],
  'an unfinished exam replaced silently': ['if (!practice && !await mayReplace(key)) return;', ''],
  'a question about an empty exam': ['if (!p || !filled(p)) return true;', 'if (!p) return true;'],
  'any button means yes': ["box.returnValue === 'yes'", 'true'],
  'the wrong attempt deleted': ['s => s.id !== id', 's => s.id === id'],
  'the unfinished exam cleared with the statistics': ['store.drop(STORAGE_KEY);', 'store.drop(STORAGE_KEY); store.drop(PROGRESS_KEY);'],
  'a browser without storage loses the result': ['unsaved[key] = text;', ''],
  'the missing answers not named': ['!isDone(q, answers)).map', 'isDone(q, answers)).map'],
  'back leaves an exam silently': ["    history.pushState(null, '', '#exam');\n    return exitExam();", '    saveProgress();\n    stopExam();'],
  'a refresh loses the exam': ["if (page === 'exam') return resumeExam();", ''],
  'back leads into the finished exam': ["go('result-' + recordSession(key, answers), true)", "go('result-' + recordSession(key, answers))"],
  'every tab a step in the history': ["tab && '-' + tab}', true)", "tab && '-' + tab}')"],
  'an address of nothing breaks the page': ['isPaper(what) && !EXAMS', 'EXAMS[what] && !EXAMS'],
  'an archived paper offered again': ['isPaper(what) && !EXAMS[what].hidden', 'isPaper(what)'],
  'an unknown part of the statistics breaks the page': ["typeof STAT_TABS[tab] !== 'string'", '!(tab in STAT_TABS)'],
  'the chosen exam forgotten after a result': ["if (tab !== statTab) statYear = '';", "statYear = '';"],
  'the chosen exam stays for ever': ["if (tab !== statTab) statYear = '';", ''],
  'grading not reached from the list': ['p.review ? `go(', 'false ? `go('],
  'an open question called a topic': ['open.length === 1 && open[0].score > 2', 'open.length === 1'],
  'the end of the time not said': ['outOfTime = timeUp;', ''],
  'another limit for red': ["[55, 'weak', 'სუსტი']", "[60, 'weak', 'სუსტი']"],
  'another limit for green': ["[80, 'good', 'კარგი']", "[81, 'good', 'კარგი']"],
  'ungraded exams in the averages': ['full = mine.filter(a => a.complete)', 'full = mine'],
  'ungraded exams in the total': ['done = list.filter(a => a.complete);\n  const row', 'done = list;\n  const row'],
  'a paper that is gone breaks the statistics': ['.filter(s => EXAMS[s.examKey])\n', '\n'],
  'the oldest first': ['a.exam.year === statYear).reverse()', 'a.exam.year === statYear)'],
  'old papers not marked': ["exam.hidden ? ' (ძველი)' : ''", "''"],
  'one question counted once a paper': ['met[q.bank] || (met[q.bank] =', 'met[exam.variant + q.id] || (met[exam.variant + q.id] ='],
  'a typed answer runs as code': ["escHtml(typed[q.id] || '')", "(typed[q.id] || '')"],
  'a grade cannot be taken back': ['if (s.openGrades[question] === right) delete', 'if (false) delete'],
  'right answers among the mistakes': ["if (onlyWrong && ['ok', 'out'].includes(states[i])) return '';", ''],
  'the same exam imported twice': ['isSession(s) && !have.has(s.id)', 'isSession(s)'],
  'a damaged file imported': ['isSession(s) && !have.has(s.id)', '!have.has(s && s.id)'],
  'the practice left out of the import': ['stats.practice[bank] = r;', ';'],
  'the AI file without the right answers': ['mcqIsCorrect(picked[q.id], q.answer) ? \'სწორი\'', 'true ? \'სწორი\''],
};

// an error in a function nobody waits for is an error of the check too
let lost = null;
process.on('unhandledRejection', e => { lost = e; });
async function run(check, plant) {
  let timer;
  lost = null;
  await Promise.race([check(plant), new Promise((done, fail) => { timer = setTimeout(() => fail(new Error('waits for ever')), 5000); })]);
  clearTimeout(timer);
  await new Promise(done => setImmediate(done));
  if (lost) throw lost;
}

(async () => {
  for (const check of Object.values(CHECKS)) await run(check);       // the code itself must pass, or every break would look noticed
  console.log(`${Object.keys(CHECKS).length} checks passed: ${Object.keys(CHECKS).map(n => n.slice(5)).join(', ')}`);
  const at = process.argv.indexOf('--plant');
  if (at < 0) return;
  const [part, parts] = (process.argv[at + 1] || '1/1').split('/').map(Number);
  const mine = Object.entries(PLANTS).filter((_, i) => i % parts === part - 1);
  let missed = 0;
  for (const [name, plant] of mine) {
    if (SOURCE.split(plant[0]).length !== 2) {
      console.log('plant applies', SOURCE.split(plant[0]).length - 1, 'times:', name);
      missed++;
      continue;
    }
    let caught = '';
    for (const [check, f] of Object.entries(CHECKS)) {
      try {
        await run(f, plant);
      } catch {
        caught = check.slice(5);
        break;
      }
    }
    console.log(caught ? `caught by ${caught}:` : 'MISSED:', name);
    if (!caught) missed++;
  }
  console.log(`${mine.length} plants, ${missed} missed`);
  process.exitCode = missed ? 1 : 0;
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
