// ============================================================
// practice.js  —  Weak topics with reading advice, and tests made of one's own mistakes
// Depends on: data.js (EXAMS), topics.js (TOPICS, TOPIC_OF), analytics.js, app.js
// ============================================================

const PRACTICE   = 'practice';   // key of the running practice test in EXAMS
const MAX_TESTS  = 30;           // questions in one practice test; the others wait for the next one
const MAX_OPEN   = 10;
const WEAK_SHOWN = 5;            // weak topics shown at once, the others are folded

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
    const picked = {};
    (s.mcqResults || []).forEach(r => { picked[r.qId] = r.selected; });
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

/* ── Running a practice test ────────────────────────────────────────────── */
// The engine runs it like an exam, but loadStats()/saveStats() then work on practice.stats (analytics.js):
// the percentages, the history and a saved unfinished exam stay as they are.
function startPractice(list, title, label) {
  // not practised yet first, then the longest ago; among equals the most often missed
  const byNeed = (a, b) => (a.drilled || 0) - (b.drilled || 0) || b.missed - a.missed;
  const pick   = (type, max) => list.filter(k => k.q.type === type).sort(byNeed).slice(0, max);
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

function leavePractice() {
  const s = practice.stats.sessions[0];
  const ungraded = s ? computeReviewTotals(s, EXAMS[PRACTICE]).ungradedTyped : 0;
  if (ungraded && !confirm(`${ungraded} ღია პასუხი არ შეგიფასებიათ და შეცდომების სიაში დარჩება. გახვიდეთ?`)) return;
  practice = null;
  currentExamKey = null;
  delete EXAMS[PRACTICE];
  closeReview();   // back to the statistics, with the mistakes counted anew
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

/* ── The panel on the statistics page ───────────────────────────────────── */
function practicePanel() {
  const known = knowledge();
  const met   = new Set(known.flatMap(k => [...k.metIn]));
  let tooMany = false;
  const exams = examGroups().map(({ year }) => {
    const list = mistakesOf(known, year);
    const open = list.filter(k => k.q.type === 'open').length;
    if (open > MAX_OPEN || list.length - open > MAX_TESTS) tooMany = true;
    const sub = list.length ? `${list.length} კითხვა` : met.has(year) ? 'შეცდომა არ გაქვთ' : 'ჯერ არ გაგივლიათ';
    return `<button class="pr-exam" onclick="startMistakes('${year}')"${list.length ? '' : ' disabled'}><strong>${year}</strong><span>${sub}</span></button>`;
  }).join('');

  const topics = topicResults(known);
  const weak = weakFirst(topics).map(topicCard);
  const line = (label, list) => list.length ? `<p class="pr-line"><strong>${label}</strong> ${list.map(t => t.title).join(' · ')}</p>` : '';

  return `
<div class="an-section-title" style="margin-top:28px">📝 შეცდომების ტესტი</div>
<p class="pr-lead">აირჩიეთ, რომელი გამოცდის შეცდომებზე გსურთ ვარჯიში. ტესტში ის კითხვებია, რომლებსაც ბოლო ცდაზე არასწორად უპასუხეთ ან გამოტოვეთ.</p>
<div class="pr-exams">${exams}</div>
<p class="pr-line">სწორად ნაპასუხები კითხვა ამ სიიდან ამოდის. ვარჯიში გამოცდების შედეგებს არ ცვლის, სუსტ თემებში კი აისახება.${tooMany ? ` ერთ ტესტში მაქსიმუმ ${MAX_TESTS} ტესტური და ${MAX_OPEN} ღია კითხვაა, დანარჩენი შემდეგ ტესტში მოვა.` : ''}</p>

<div class="an-section-title" id="weak-topics" style="margin-top:28px">🎯 სუსტი თემები: სად გიჭირთ და რა იმეცადინოთ</div>
${weak.slice(0, WEAK_SHOWN).join('')}
${weak.length > WEAK_SHOWN ? `<details class="pr-more"><summary>კიდევ ${weak.length - WEAK_SHOWN} თემა შეცდომებით</summary>${weak.slice(WEAK_SHOWN).join('')}</details>` : ''}
${line('შეცდომა არ გაქვთ:', topics.filter(t => t.n && !t.bad))}
${line('ჯერ არ შეგხვედრიათ:', topics.filter(t => !t.n))}`;
}

function topicCard(t) {
  const color = pctColor(t.pct);
  return `
<div class="pr-topic">
  <div class="pr-head"><span class="pr-name">${t.title}</span><span class="pr-pct" style="color:${color}">${t.pct}%</span></div>
  ${pctBar(t.pct, color)}
  <div class="pr-meta">${t.n} კითხვიდან ${t.n - t.bad} სწორი</div>
  <div class="pr-read"><strong>📖 რა წაიკითხოთ</strong><ul>${t.read.map(r => `<li>${r.html}</li>`).join('')}</ul></div>
  <button class="pr-go" onclick="startTopic(${t.i})">ვარჯიში ამ თემაზე</button>
</div>`;
}
