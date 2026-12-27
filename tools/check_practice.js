// Self-check of js/practice.js: weak topics, reading advice and the mistakes test, on made-up sessions.
// usage: node tools/check_practice.js [--plant]     --plant breaks the code in several ways; every break must be noticed
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const JS = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

function app(breakIt = s => s) {
  const store = {};
  const element = () => new Proxy(function () {}, {
    get: (t, k) => k === 'classList' ? { contains: () => false, add() {}, remove() {}, toggle() {} } : k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : element(),
    set: () => true, apply: () => element(),
  });
  const c = {
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { getElementById: element, querySelector: element, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, createElement: element, body: element() },
    alert() {}, confirm: () => true, console, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, CSS: { escape: s => s }, scrollTo() {}, addEventListener() {}, scrollY: 0,
  };
  c.window = c;
  vm.createContext(c);
  const src = ['data.js', 'topics.js', 'analytics.js', 'app.js'].map(JS).join('\n') + '\n' + breakIt(JS('practice.js'));
  vm.runInContext(src + '\n;Object.assign(window, { EXAMS, TOPICS, TOPIC_OF, setAnswers: a => { answers = a; }, running: () => practice });', c);
  return { c, store };
}

function check(breakIt) {
  const { c, store } = app(breakIt);
  const { EXAMS, TOPICS, TOPIC_OF } = c;
  const STATS = 'biopsych_exam_stats_v1', PROGRESS = 'biopsych_exam_progress_v1';
  const banks = list => Array.from(list, k => k.q.bank).sort();

  // a finished exam: everything right, except `wrong` (another letter), `blank`, and the open answers graded in `grades`
  const session = (key, date, { wrong = [], blank = [], grades = {} }) => {
    const mcqResults = EXAMS[key].questions.filter(q => q.type === 'mcq').map(q => {
      const other = ['ა', 'ბ', 'გ', 'დ'].find(l => !(q.answer || '').includes(l));
      const selected = blank.includes(q.bank) ? null : wrong.includes(q.bank) ? other : (q.answer || 'ა').split('|')[0];
      return { qId: q.id, num: q.num, text: '', selected, correct: q.answer, isRight: q.answer ? !wrong.includes(q.bank) && !blank.includes(q.bank) : null };
    });
    const open = EXAMS[key].questions.filter(q => q.type === 'open');
    return { id: +new Date(date), examKey: key, year: EXAMS[key].year, label: key, date, mcqResults, rechecked: true,
      openResults: open.map(q => ({ qId: q.id, num: q.num, text: '', typed: 'x', items: [] })),
      openGrades: Object.fromEntries(open.filter(q => q.bank in grades).map(q => [q.id, grades[q.bank]])) };
  };
  const has = (key, bank) => assert(EXAMS[key].questions.some(q => q.bank === bank), `${key} no longer holds ${bank}: update this check`);
  ['m45', 'm31', 'm17', 'o01', 'o02'].forEach(b => has('mt1v-1', b));
  ['m31', 'n20', 'b1q5'].forEach(b => has('finv-1', b));
  has('finv-2', 'n05');

  const sessions = [
    session('mt1v-1', '2026-11-01T10:00:00Z', { wrong: ['m45', 'm31'], blank: ['m17'], grades: { o01: false, o02: true } }),
    session('finv-1', '2026-12-20T10:00:00Z', { wrong: ['n20'], grades: { b1q5: false } }),       // m31 is right this time
    session('finv-2', '2026-12-21T10:00:00Z', {}),                                               // n05 has no known answer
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
  saved.sessions.push(session('mt1v-1', '2099-01-01T10:00:00Z', { wrong: ['m45'], grades: {} }));
  store[STATS] = JSON.stringify(saved);
  assert.deepStrictEqual(banks(c.mistakesOf(c.knowledge(), 'შუალედური 1')), ['m45']);

  // topic practice: only that topic, the missed question first
  c.startTopic(TOPIC_OF.n20[0]);
  assert(EXAMS.practice.questions.every(x => TOPIC_OF[x.bank][0] === TOPIC_OF.n20[0]) && EXAMS.practice.questions[0].bank === 'n20');
  c.exitExam();
  assert(!('practice' in EXAMS));
}

if (!process.argv.includes('--plant')) {
  check();
  console.log('practice.js: all checks passed');
} else {
  const breaks = {
    'right answers taken for mistakes': s => s.replace('k => !k.ok && (k.missedIn', 'k => k.ok && (k.missedIn'),
    'blank tests forgotten': s => s.replace('q.id in picked ?', 'picked[q.id] ?'),
    'practice results ignored': s => s.replace('if (k && at > k.at)', 'if (false)'),
    'practice outweighs a later exam': s => s.replace('if (k && at > k.at)', 'if (k)'),
    'other exams mixed in': s => s.replace('.has(group))', '.size > 0)'),
    'advice for every section': s => s.replace('.filter(r => r.hits)', ''),
    'practice not closed': s => s.replace('  practice = null;\n', ''),
  };
  check();          // the code itself must pass, or every break would look noticed
  let missed = 0;
  for (const [name, f] of Object.entries(breaks)) {
    if (f(JS('practice.js')) === JS('practice.js')) { console.log('plant does not apply:', name); missed++; continue; }
    let caught = false;
    try { check(f); } catch { caught = true; }
    console.log(caught ? 'caught ' : 'MISSED ', name);
    if (!caught) missed++;
  }
  process.exit(missed ? 1 : 0);
}
