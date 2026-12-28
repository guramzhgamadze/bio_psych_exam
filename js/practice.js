// ============================================================
// practice.js  —  What the student knows now, topic by topic, and tests made of one's own mistakes
// Depends on: data.js (EXAMS), topics.js (TOPICS, TOPIC_OF), ui.js, app.js, analytics.js
// ============================================================

const PRACTICE  = 'practice';   // key of the running practice test in EXAMS
const MAX_TESTS = 30;           // questions in one practice test; the others wait for the next one
const MAX_OPEN  = 10;

/* ── What the student knows now ─────────────────────────────────────────── */
// The latest result of every question met in an exam, by bank id (one question may sit in several papers).
// A blank test counts as missed, as in the statistics; an open answer counts once it is graded; a question
// without a known answer never counts. Practice results (stats.practice) only bring the picture up to date.
function knowledge() {
  const { sessions, practice: drilled = {} } = loadStats();
  const known = {};
  [...sessions].sort((a, b) => new Date(a.date) - new Date(b.date)).forEach(s => {
    const exam = EXAMS[s.examKey];
    if (!exam) return;
    const picked = pickedIn(s);
    exam.questions.forEach(q => {
      let ok = (s.openGrades || {})[q.id];
      if (q.type === 'mcq') ok = q.answer && q.id in picked ? mcqIsCorrect(picked[q.id], q.answer) : undefined;
      if (ok === undefined || !TOPIC_OF[q.bank]) return;
      const k = known[q.bank] || (known[q.bank] = { missed: 0, metIn: new Set(), missedIn: new Set() });
      Object.assign(k, { q, ok, at: +new Date(s.date) });
      k.metIn.add(s.year);
      if (!ok) { k.missed++; k.missedIn.add(s.year); }
    });
  });
  Object.entries(drilled).forEach(([bank, [at, ok]]) => {
    const k = known[bank];
    if (k && at > k.at) Object.assign(k, { ok, drilled: at });
  });
  return Object.values(known);
}

// Mistakes made in one exam group and not corrected since
function mistakesOf(known, group) {
  return known.filter(k => !k.ok && (k.missedIn.size ? k.missedIn : k.metIn).has(group));
}

const ofType  = (list, type) => list.filter(k => k.q.type === type);
const tooMany = list => ofType(list, 'mcq').length > MAX_TESTS || ofType(list, 'open').length > MAX_OPEN;   // for one practice test

/* ── Running a practice test ────────────────────────────────────────────── */
// The engine runs it like an exam, but loadStats()/saveStats() then work on practice.stats (analytics.js):
// the percentages, the history and a saved unfinished exam stay as they are.
function startPractice(list, title, label) {
  // not practised yet first, then the longest ago; among equals the most often missed
  const byNeed = (a, b) => (a.drilled || 0) - (b.drilled || 0) || b.missed - a.missed;
  const pick   = (type, max) => ofType(list, type).sort(byNeed).slice(0, max);
  const questions = [...pick('mcq', MAX_TESTS), ...pick('open', MAX_OPEN)].map((k, i) => ({ ...k.q, num: i + 1, note: null }));
  if (!questions.length) return;
  const points  = type => questions.filter(q => q.type === type).reduce((sum, q) => sum + q.score, 0);
  const minutes = Math.max(10, Math.round((points('mcq') * 1.5 + points('open') * 2) / 5) * 5);   // as in build_data.py
  EXAMS[PRACTICE] = {
    year: 'ვარჯიში', variant: '', variantLabel: label, title, date: `${questions.length} კითხვა`,
    duration: `${Math.floor(minutes / 60)} სთ ${minutes % 60} წთ`, questions, practice: true,
  };
  practice = { stats: { sessions: [] }, before: loadStats().practice || {} };
  startExam(PRACTICE);
}

function startMistakes(group) {
  startPractice(mistakesOf(knowledge(), group), 'შეცდომების ტესტი', group);
}

function startTopic(i) {
  const list = knowledge().filter(k => TOPIC_OF[k.q.bank][0] === i);
  startPractice([...list.filter(k => !k.ok), ...list.filter(k => k.ok)], 'ვარჯიში თემაზე', TOPICS[i].title);
}

// All that a practice test leaves in the saved statistics: { bank id: [time, right?] }
function practiceResults(session) {
  const out = {};
  EXAMS[PRACTICE].questions.forEach(q => {
    const r  = session.mcqResults.find(x => x.qId === q.id);
    const ok = q.type === 'open' ? session.openGrades[q.id] : r.selected ? r.isRight : undefined;
    if (ok !== undefined) out[q.bank] = [session.id, ok];
  });
  return out;
}

// Another page is asked for (route() in app.js). The practice test itself is never saved, so a written answer
// that has no grade yet would be lost.
async function leavePractice() {
  const s    = practice.stats.sessions[0];
  const left = s ? computeReviewTotals(s, EXAMS[PRACTICE]).ungradedTyped : 0;
  if (left && !await ask({ title: 'გსურთ შეფასების გარეშე გასვლა?', text: `${left} ღია პასუხი შეფასებული არ არის. თუ გახვალთ, ეს პასუხები წაიშლება, კითხვები კი შეცდომების სიაში დარჩება.`, yes: 'გასვლა', no: 'დარჩენა' })) {
    return history.pushState(null, '', `#result-${s.id}`);
  }
  practice = null;
  delete EXAMS[PRACTICE];
  route();
}

/* ── The topics ─────────────────────────────────────────────────────────── */
function topicResults(known) {
  return TOPICS.map((t, i) => {
    const all  = known.filter(k => TOPIC_OF[k.q.bank][0] === i);
    const bad  = all.filter(k => !k.ok);
    // what to read: the readings behind the missed questions, the one behind most of them first
    const hits = n => bad.filter(k => TOPIC_OF[k.q.bank][1].includes(n)).length;
    const read = t.read.map((html, n) => ({ html, hits: hits(n) })).filter(r => r.hits).sort((a, b) => b.hits - a.hits);
    return { i, title: t.title, n: all.length, bad: bad.length, read, pct: Math.round((all.length - bad.length) / all.length * 100) };
  });
}

const weakFirst = topics => topics.filter(t => t.bad).sort((a, b) => a.pct - b.pct || b.bad - a.bad);
