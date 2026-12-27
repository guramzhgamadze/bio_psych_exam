// Self-check on made-up sessions: js/practice.js (weak topics, reading advice, the mistakes test), the start page
// (js/welcome.js), the refresh of results after a change of the site (js/analytics.js) and the label of composed tests.
// usage: node tools/check_practice.js [--plant]     --plant breaks the code in several ways; every break must be noticed
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const SOURCE = ['data.js', 'topics.js', 'analytics.js', 'app.js', 'practice.js', 'welcome.js']
  .map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
const STATS = 'biopsych_exam_stats_v1', PROGRESS = 'biopsych_exam_progress_v1';

function app([from, to] = ['', '']) {
  const store = {}, listeners = {}, statistics = { innerHTML: '', classList: { contains: () => false, add() {}, remove() {} } };
  const listen = (name, f) => { (listeners[name] = listeners[name] || []).push(f); };
  const element = () => new Proxy(function () {}, {
    get: (t, k) => k === 'classList' ? { contains: () => false, add() {}, remove() {}, toggle() {} } : k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : element(),
    set: () => true, apply: () => element(),
  });
  const c = {
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: id => id === 'analytics-pane' ? statistics : element(), querySelector: element, querySelectorAll: () => [], addEventListener: listen, removeEventListener() {}, createElement: element, body: element() },
    alert() {}, confirm: () => true, console, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, CSS: { escape: s => s }, scrollTo() {}, addEventListener: listen, scrollY: 0,
  };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(SOURCE.replace(from, () => to) + '\n;Object.assign(window, { EXAMS, TOPICS, TOPIC_OF, ANSWER_PDF, setAnswers: a => { answers = a; }, running: () => practice });', c);
  return { c, store, statistics, fire: name => listeners[name].forEach(f => f()) };
}

// a finished exam: everything right, except `wrong` (another letter), `blank`, and the open answers graded in `grades`
function session(EXAMS, key, date, { wrong = [], blank = [], grades = {} }) {
  const mcqResults = EXAMS[key].questions.filter(q => q.type === 'mcq').map(q => {
    const other = ['ა', 'ბ', 'გ', 'დ'].find(l => !(q.answer || '').includes(l));
    const selected = blank.includes(q.bank) ? null : wrong.includes(q.bank) ? other : (q.answer || 'ა').split('|')[0];
    return { qId: q.id, num: q.num, text: '', selected, correct: q.answer, isRight: q.answer ? !wrong.includes(q.bank) && !blank.includes(q.bank) : null };
  });
  const open = EXAMS[key].questions.filter(q => q.type === 'open');
  return { id: +new Date(date), examKey: key, year: EXAMS[key].year, label: key, date, mcqResults, rechecked: true,
    openResults: open.map(q => ({ qId: q.id, num: q.num, text: '', typed: 'x', items: [] })),
    openGrades: Object.fromEntries(open.filter(q => q.bank in grades).map(q => [q.id, grades[q.bank]])) };
}

function checkPractice(plant) {
  const { c, store } = app(plant);
  const { EXAMS, TOPICS, TOPIC_OF } = c;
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

  // the panel: the weak topics come with the section of the book that teaches the missed question
  const html = c.practicePanel();
  const topic = TOPICS[TOPIC_OF.n20[0]];
  const advice = topic.read[TOPIC_OF.n20[1][0]];
  assert(html.includes(topic.title) && html.includes(`<li>${advice}</li>`), 'reading advice for n20');
  assert.strictEqual((html.match(/<li>/g) || []).length, new Set(c.knowledge().filter(k => !k.ok).flatMap(k => TOPIC_OF[k.q.bank][1].map(n => TOPIC_OF[k.q.bank][0] + '-' + n))).size,
    'only what the missed questions need');
  assert(/startMistakes\('შუალედური 1'\)"><strong>[^<]+<\/strong><span>3 კითხვა/.test(html), 'three mistakes to practise in midterm 1');
  assert(/startMistakes\('შუალედური 2'\)" disabled/.test(html), 'nothing to practise in midterm 2');

  // the mistakes test of midterm 1: exactly its three questions, one right, one wrong, the open one corrected
  c.startMistakes('შუალედური 1');
  const qs = EXAMS.practice.questions;
  assert.deepStrictEqual(Array.from(qs, q => q.bank).sort(), ['m17', 'm45', 'o01']);
  assert.deepStrictEqual(Array.from(qs, q => q.type), ['mcq', 'mcq', 'open'], 'tests first');
  const q = b => qs.find(x => x.bank === b);
  c.setAnswers({ [q('m45').id]: q('m45').answer, [q('m17').id]: ['ა', 'ბ', 'გ', 'დ'].find(l => l !== q('m17').answer), ['open_' + q('o01').id]: 'x' });
  c.submitExam(true);
  c.gradeOpenResult(c.running().stats.sessions[0].id, q('o01').id, true);
  c.backToSelection();

  const saved = JSON.parse(store[STATS]);
  assert.deepStrictEqual(saved.sessions, JSON.parse(JSON.stringify(sessions)), 'practice must not touch the exam sessions');
  assert.strictEqual(store[PROGRESS], '{"examKey":"finv-3"}', 'the unfinished exam is still there');
  assert(!('practice' in EXAMS) && c.running() === null, 'the practice test is gone');
  known = c.knowledge();
  assert.deepStrictEqual(banks(c.mistakesOf(known, 'შუალედური 1')), ['m17'], 'corrected questions leave the list, the missed one stays');

  // a later exam outweighs practice; a practised mistake waits behind the ones not practised yet
  saved.sessions.push(session(EXAMS, 'mt1v-1', '2099-01-01T10:00:00Z', { wrong: ['m45'], grades: {} }));
  store[STATS] = JSON.stringify(saved);
  assert.deepStrictEqual(banks(c.mistakesOf(c.knowledge(), 'შუალედური 1')), ['m45']);

  // topic practice: only that topic, the missed question first
  c.startTopic(TOPIC_OF.n20[0]);
  assert(EXAMS.practice.questions.every(x => TOPIC_OF[x.bank][0] === TOPIC_OF.n20[0]) && EXAMS.practice.questions[0].bank === 'n20');
  c.exitExam();
  assert(!('practice' in EXAMS));
}

function checkStartPage(plant) {
  const { c, store, fire } = app(plant);
  const { EXAMS } = c;
  const says   = paper => (c.welcomeHtml().match(new RegExp(`aria-label="${paper}: ([^"]*)"`)) || [])[1];
  const opened = () => c.welcomeHtml().match(/wlc-exam is-open" data-year="([^"]*)"/)[1];
  const tests  = key => EXAMS[key].questions.filter(q => q.type === 'mcq').map(q => q.bank);
  const marks  = (key, value) => Object.fromEntries(EXAMS[key].questions.filter(q => q.type === 'open').map(q => [q.bank, value]));

  // a new student: every variant is „გაუვლელი“, nothing to continue or to correct, two PDFs for every exam
  let html = c.welcomeHtml();
  assert.strictEqual((html.match(/<span>გაუვლელი<\/span>/g) || []).length, 18, 'eighteen variants, none taken');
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
  const sessions = [
    session(EXAMS, 'finv-1', '2026-12-20T10:00:00Z', { wrong: tests('finv-1').slice(0, 1), grades: marks('finv-1', true) }),    // 39 of 40
    session(EXAMS, 'finv-1', '2026-12-21T10:00:00Z', { wrong: tests('finv-1').slice(0, 4), grades: marks('finv-1', true) }),    // 36 of 40
    session(EXAMS, 'finv-1', '2026-12-22T10:00:00Z', {}),
    session(EXAMS, 'finv-4', '2026-12-22T11:00:00Z', {}),
    session(EXAMS, 'mt2v-1', '2026-12-10T10:00:00Z', { wrong: tests('mt2v-1').slice(0, 4), grades: marks('mt2v-1', true) }),    // 16 of 20
    session(EXAMS, 'mt2v-2', '2026-12-11T10:00:00Z', { wrong: tests('mt2v-2').slice(0, 5), grades: marks('mt2v-2', true) }),    // 15 of 20
    session(EXAMS, 'mt2v-3', '2026-12-12T10:00:00Z', { wrong: tests('mt2v-3').slice(0, 5), grades: marks('mt2v-3', false) }),   // 10 of 20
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
    session(EXAMS, 'mt1-1', '2026-10-25T10:00:00Z', { wrong: tests('mt1-1').slice(0, 3), grades: marks('mt1-1', true) }),       // 27 of 30
    session(EXAMS, 'mt1-1', '2026-10-26T10:00:00Z', { wrong: tests('mt1-1').slice(0, 6), grades: marks('mt1-1', true) }),
    session(EXAMS, 'mt1-3', '2026-10-27T10:00:00Z', {})] });
  assert.strictEqual(says('შუალედური 1, ვარიანტი I'), 'გაუვლელი');
  assert.strictEqual(says('შუალედური 1, ძველი ბუკლეტები'), '2 გავლილი, 90%', 'two old booklets of midterm 1, the best result');
  assert(!says('შუალედური 2, ძველი ბუკლეტები') && !says('ფინალური, ძველი ბუკლეტები'));
  store[STATS] = JSON.stringify({ sessions });

  // a paper archived while a student was in the middle of it: no tile, but it can still be finished
  store[PROGRESS] = JSON.stringify({ examKey: 'fin-4', answers: {}, qIndex: 3 });
  assert(EXAMS['fin-4'].hidden && !says('ფინალური, მოკლე კითხვები'));
  assert(c.welcomeHtml().includes('ფინალური, მოკლე კითხვები</strong>'), 'an unfinished archived paper is lost');
  c.discardProgress();

  // an unfinished exam: saved while it runs and when it is left; deleted, it stays deleted whatever the browser does next
  c.startExam('mt1v-2');
  const [test, open] = ['mcq', 'open'].map(type => EXAMS['mt1v-2'].questions.filter(q => q.type === type));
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
  c.exitExam();
  assert.strictEqual(says('შუალედური 1, ვარიანტი II'), 'დაწყებული');
  assert(c.welcomeHtml().includes('შუალედური 1, II ვარიანტი') && c.welcomeHtml().includes('20 კითხვიდან 2 შევსებულია'));
  assert.strictEqual(opened(), 'შუალედური 1', 'a narrow screen opens on the exam started last');
  c.discardProgress();
  c.document.visibilityState = 'hidden';
  fire('visibilitychange');
  fire('beforeunload');
  assert(!store[PROGRESS], 'the deleted exam came back');
  assert.strictEqual(says('შუალედური 1, ვარიანტი II'), 'გაუვლელი');
}

function checkRefresh(plant) {
  const { c, store, statistics } = app(plant);
  const { EXAMS } = c;
  const saved    = () => JSON.parse(store[STATS]).sessions;
  const outdated = () => saved().filter(s => c.isOutdated(s)).map(s => s.examKey);
  const button   = () => { c.renderAnalytics(); return statistics.innerHTML.includes('recheckAllSessions()'); };

  // every paper taken just now, by the code of the site itself: nothing to refresh
  const keys = Object.keys(EXAMS).filter(k => !EXAMS[k].hidden);
  keys.forEach(key => {
    c.startExam(key);
    c.setAnswers(Object.fromEntries(EXAMS[key].questions.map(q => q.type === 'mcq' ? [q.id, 'ა'] : ['open_' + q.id, 'პასუხი'])));
    c.submitExam(true);
  });
  assert.strictEqual(saved().length, keys.length);
  assert.deepStrictEqual(outdated(), [], 'a test taken just now has nothing to refresh');
  assert(!button(), 'the refresh button after a new test');
  assert(!statistics.innerHTML.includes('an-needs-recheck') && !statistics.innerHTML.includes('an-recheck-badge'));

  // the key of one question changes on the site: only the test that holds it is marked and refreshed
  const stats = JSON.parse(store[STATS]);
  stats.sessions.find(s => s.examKey === 'finv-4').openGrades = Object.fromEntries(EXAMS['finv-4'].questions.filter(q => q.type === 'open').map(q => [q.id, true]));
  store[STATS] = JSON.stringify(stats);
  const before = saved(), points = c.computeReviewTotals(before.find(s => s.examKey === 'finv-4'), EXAMS['finv-4']).totalRight;
  EXAMS['finv-4'].questions.find(q => q.answer === 'ა').answer = 'ბ';
  assert.deepStrictEqual(outdated(), ['finv-4']);
  assert(button() && statistics.innerHTML.includes('საიტზე შეიცვალა 1 გავლილი გამოცდის'));
  assert.strictEqual((statistics.innerHTML.match(/an-needs-recheck/g) || []).length, 1);
  c.recheckAllSessions();
  assert.deepStrictEqual(outdated(), []);
  assert(!button(), 'the button goes once the result is refreshed');
  assert(statistics.innerHTML.includes(`>${points - 1} / 40</span>`) && statistics.innerHTML.includes(`(ადრე: ${points} / 40)`), 'the points before and after');
  assert.deepStrictEqual(saved().filter(s => s.examKey !== 'finv-4'), before.filter(s => s.examKey !== 'finv-4'), 'the other results stay as they are');

  // the next change is noticed too: a model answer, then a question
  EXAMS['finv-4'].questions.find(q => q.type === 'open').single_answer += ' დამატება';
  assert.deepStrictEqual(outdated(), ['finv-4']);
  c.recheckAllSessions();
  EXAMS['mt2v-1'].questions[0].text = 'შეცვლილი კითხვა';
  assert.deepStrictEqual(outdated(), ['mt2v-1']);
  c.recheckAllSessions();
  assert(!button() && statistics.innerHTML.includes(`(ადრე: ${points} / 40)`), 'the former points are not forgotten');
}

// Wrong answers we made up ourselves are never passed off as those of an old exam
function checkComposed(plant) {
  const { EXAMS } = app(plant).c;
  const labelled = q => /დაგენერირებულ/.test(q.explain);
  const tests = keep => Object.keys(EXAMS).filter(keep).flatMap(k => EXAMS[k].questions.filter(q => q.type === 'mcq'));
  assert(EXAMS['finv-7'].date.includes('სავარაუდო პასუხები დაგენერირებულია'), 'the cover of variant VII says so');
  assert(app(plant).c.welcomeHtml().includes(`<p class="wlc-about">${EXAMS['finv-7'].about[0]}</p>`), 'and its button says why it differs');
  assert(tests(k => k === 'finv-7').every(labelled) && !tests(k => k !== 'finv-7').some(labelled), 'so does every test of it, and no other');
}

const CHECKS = [checkPractice, checkStartPage, checkRefresh, checkComposed];
if (!process.argv.includes('--plant')) {
  CHECKS.forEach(check => check());
  console.log('practice, start page, refresh of results, composed tests: all checks passed');
} else {
  const plants = {
    'right answers taken for mistakes': ['k => !k.ok && (k.missedIn', 'k => k.ok && (k.missedIn'],
    'blank tests forgotten': ['q.id in picked ?', 'picked[q.id] ?'],
    'practice results ignored': ['if (k && at > k.at)', 'if (false)'],
    'practice outweighs a later exam': ['if (k && at > k.at)', 'if (k)'],
    'other exams mixed in': ['.has(group))', '.size > 0)'],
    'advice for every section': ['.filter(r => r.hits)', ''],
    'practice not closed': ['\n  practice = null;\n', '\n'],
    'the worst result shown': ['Math.max(...done)', 'Math.min(...done)'],
    'an ungraded attempt counted': ['tries.filter(t => t.complete)', 'tries'],
    'the unfinished exam not marked': ['saved.examKey === key) return', 'false) return'],
    'typed open answers not counted': ["(answers['open_' + q.id] || '').trim()", 'false'],
    'mistakes of all exams on every button': ['mistakesOf(known, e.year).length', 'known.filter(k => !k.ok).length'],
    'a narrow screen opens on another exam': ['if (!practice) openYear = exam.year;', ''],
    'a deleted exam comes back': ['  currentExamKey = null;   // nothing runs now', '  // nothing runs now'],
    'a background tab brings a deleted exam back': ['if (document.hidden && !localStorage.getItem(PROGRESS_KEY)) return;', ''],
    'a new test asks for a refresh': ['sessions.filter(isOutdated).length', 'sessions.filter(s => !s.rechecked).length'],
    'a changed key goes unnoticed': ['[r.qId, r.text, r.correct]', '[r.qId, r.text, (exam.questions.find(q => q.id === r.qId) || {}).answer]'],
    'a changed model answer goes unnoticed': ['[r.qId, r.text, r.modelAnswer]', '[r.qId, r.text, (exam.questions.find(q => q.id === r.qId) || {}).single_answer]'],
    'unchanged results refreshed as well': ['const outdated = stats.sessions.filter(isOutdated);', 'const outdated = stats.sessions;'],
    'the former points forgotten': ['session.shift = [r + right, a + all];', ''],
    'the old booklets forgotten': ['EXAMS[s.examKey] && EXAMS[s.examKey].hidden)', 'false)'],
    'an unfinished archived paper lost': ['EXAMS[progress.examKey] ? progress : null', 'EXAMS[progress.examKey] && !EXAMS[progress.examKey].hidden ? progress : null'],
    'the note beside variant VII lost': ['p.exam.about ? `<p', 'false ? `<p'],
    'a composed test without its label': ['თვითონ ეს სამი პასუხი წიგნის მიხედვითაა დაგენერირებული.', ''],
    'the study file under another name': ['-nabijebi`, ', '-konspekti`, '],
    'the study button lost': ["      ${pdf(`${ANSWER_PDF[year]}-nabijebi`, 'კონსპექტი ნაბიჯ-ნაბიჯ')}\n", ''],
    'a PDF button lost': ["'შუალედური 2': 'shualeduri-2'", "'შუალედური 2': 'shualeduri'"],
  };
  CHECKS.forEach(check => check());          // the code itself must pass, or every break would look noticed
  let missed = 0;
  for (const [name, plant] of Object.entries(plants)) {
    if (SOURCE.split(plant[0]).length !== 2) { console.log('plant does not apply once:', name); missed++; continue; }
    const caught = CHECKS.some(check => { try { check(plant); return false; } catch { return true; } });
    console.log(caught ? 'caught ' : 'MISSED ', name);
    if (!caught) missed++;
  }
  process.exit(missed ? 1 : 0);
}
