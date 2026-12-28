// ============================================================
// analytics.js  —  Saved results, the statistics and the result of one exam
// Depends on: data.js (EXAMS), ui.js, app.js, practice.js
// ============================================================

const STORAGE_KEY = 'biopsych_exam_stats_v1';   // own key: the national-exam app lives on the same origin

/* ── Storage ────────────────────────────────────────────────────────────── */

// A running practice test (practice.js): { stats: its own session, before: practice results saved earlier }.
// Its session is never saved; only which questions were answered right or wrong is (stats.practice).
let practice = null;

function loadStats() { return practice ? practice.stats : readStats(); }

function readStats() {
  try {
    return JSON.parse(store.get(STORAGE_KEY)) || { sessions: [] };
  } catch {
    return { sessions: [] };
  }
}

function saveStats(stats) {
  if (practice) {
    practice.stats = stats;
    stats = { ...readStats(), practice: { ...practice.before, ...practiceResults(stats.sessions[0]) } };
  }
  store.set(STORAGE_KEY, JSON.stringify(stats));
}

/* ── A finished exam ────────────────────────────────────────────────────── */

// A session keeps a copy of its questions and right answers, so a later change of the site is noticed
const testCopies = (exam, picked) => exam.questions.filter(q => q.type === 'mcq').map(q => ({
  qId: q.id, num: q.num, text: q.text.slice(0, 120),
  selected: picked[q.id] ?? null,
  correct:  q.answer ?? null,
  isRight:  q.answer ? mcqIsCorrect(picked[q.id], q.answer) : null,
}));
const openCopies = (exam, typed) => exam.questions.filter(q => q.type === 'open').map(q => ({
  qId: q.id, num: q.num, text: q.text.slice(0, 120),
  typed: typed[q.id] || '',
  modelAnswer: q.single_answer ?? null,
  items: [],
}));

let justFinished = null;   // its result says „დასრულდა“ and opens the answers that wait for a grade

function recordSession(examKey, answers) {
  const exam  = EXAMS[examKey];
  const typed = Object.fromEntries(exam.questions.map(q => [q.id, answers['open_' + q.id]]));
  const session = {
    id: Date.now(),
    examKey,
    year: exam.year,
    variant: exam.variant,
    label: `${exam.year} · ${exam.variantLabel}`,
    date: new Date().toISOString(),
    mcqResults: testCopies(exam, answers),
    openResults: openCopies(exam, typed),
    openGrades: {},          // { question id: true | false }, given by the student
  };
  const stats = loadStats();
  stats.sessions.push(session);
  saveStats(stats);
  justFinished = session.id;
  return session.id;
}

const pickedIn = s => Object.fromEntries((s.mcqResults || []).map(r => [r.qId, r.selected]));
const typedIn  = s => Object.fromEntries((s.openResults || []).map(r => [r.qId, String(r.typed || '')]));

// The points of a session by today's paper. An open answer that was typed but not graded yet keeps the result
// incomplete; an empty one counts as wrong; a question without a known answer never counts.
function computeReviewTotals(s, exam) {
  const picked = pickedIn(s), typed = typedIn(s), grades = s.openGrades || {};
  const t = { correct: 0, wrong: 0, skipped: 0, openUnits: 0, openCorrect: 0, ungradedTyped: 0, totalRight: 0, totalQ: 0 };
  exam.questions.forEach(q => {
    if (q.type === 'mcq') {
      if (!q.answer) return;
      const right = mcqIsCorrect(picked[q.id], q.answer);
      t.totalQ += q.score;
      if (right) t.totalRight += q.score;
      t[right ? 'correct' : picked[q.id] ? 'wrong' : 'skipped']++;
    } else {
      t.totalQ += q.score;
      t.openUnits++;
      if (grades[q.id]) { t.openCorrect++; t.totalRight += q.score; }
      else if (grades[q.id] === undefined && (typed[q.id] || '').trim()) t.ungradedTyped++;
    }
  });
  t.totalWrong = t.totalQ - t.totalRight;
  t.finalPct   = t.totalQ ? Math.round(t.totalRight / t.totalQ * 100) : null;
  t.complete   = t.ungradedTyped === 0;
  return t;
}

// Every finished exam with its points, the oldest first
function attempts() {
  return loadStats().sessions
    .filter(s => EXAMS[s.examKey])
    .map(s => ({ s, exam: EXAMS[s.examKey], ...computeReviewTotals(s, EXAMS[s.examKey]) }));
}
const sumOf = (list, key) => list.reduce((n, a) => n + a[key], 0);

/* ── A question or a key changed on the site ────────────────────────────── */

function isOutdated(session) {
  const exam = EXAMS[session.examKey];
  if (!exam) return false;
  const copy = [...session.mcqResults.map(r => [r.qId, r.text, r.correct]), ...(session.openResults || []).map(r => [r.qId, r.text, r.modelAnswer])];
  const now  = ['mcq', 'open'].flatMap(type => exam.questions.filter(q => q.type === type)
    .map(q => [q.id, q.text.slice(0, 120), type === 'mcq' ? q.answer : q.single_answer]));
  return JSON.stringify(copy) !== JSON.stringify(now);
}

async function recheckAllSessions() {
  const stats = loadStats(), outdated = stats.sessions.filter(isOutdated);
  const right = tests => tests.filter(r => r.isRight).length, known = tests => tests.filter(r => r.correct !== null).length;
  let changed = 0;
  outdated.forEach(session => {
    const exam = EXAMS[session.examKey], before = session.mcqResults, typed = typedIn(session);
    session.mcqResults  = testCopies(exam, pickedIn(session));
    session.openResults = openCopies(exam, typed);
    const shift = [right(session.mcqResults) - right(before), known(session.mcqResults) - known(before)];
    if (!shift[0] && !shift[1]) return;
    changed++;
    session.shift = (session.shift || [0, 0]).map((n, i) => n + shift[i]);   // the history shows the former points
  });
  saveStats(stats);
  showStats(true);
  await tell('შედეგები განახლდა', changed ? `${changed} გამოცდის ქულა შეიცვალა. ძველი ქულა ისტორიაში წერია.` : 'ქულები არ შეცვლილა.');
}

/* ════════════════════════════════════════════════════════════
   STATISTICS
═══════════════════════════════════════════════════════════════ */
const STAT_TABS = {   // address: name (<i>: left out on a phone)
  '':        'მიმოხილვა',
  topics:    '<i>სუსტი </i>თემები',
  history:   'ისტორია',
  mistakes:  '<i>ხშირი </i>შეცდომები',
};
let statTab  = '';
let statYear = '';   // the history and the mistakes of one exam, '' means all of them

function openStats(tab) {
  if (typeof STAT_TABS[tab] !== 'string') tab = '';
  if (tab !== statTab) statYear = '';      // the back button keeps the chosen exam
  statTab = tab;
  showStats();
}

function showStats(stay = false) {
  showPage(statsPage(), 'სტატისტიკა', stay);
}

function showYear(year) {
  statYear = year;
  showStats(true);
}

function statsPage() {
  const list = attempts();
  if (!list.length) {
    return `<div class="pg"><main class="pg-card">
      ${pageHead('სტატისტიკა', 'თქვენი შედეგები', [HOME])}
      <div class="sx-list">
        <h2>ჯერ ცარიელია</h2>
        <p class="sx-lead">გაიარეთ ერთი ვარიანტი და აქ თქვენი შედეგები გამოჩნდება. სხვა მოწყობილობაზე შენახული შედეგებიც შეგიძლიათ ჩატვირთოთ.</p>
        <button class="btn btn-main" onclick="go('')">ვარიანტის არჩევა</button>
        <button class="btn" onclick="pickStatsFile()">${icon('down')}იმპორტი</button>
      </div>
    </main></div>`;
  }
  const amount = { topics: weakFirst(topicResults(knowledge())).length, history: list.length, mistakes: frequentMistakes().length };
  const part   = { '': statsOverview, topics: statsTopics, history: statsHistory, mistakes: statsMistakes }[statTab];
  return `<div class="pg"><main class="pg-card">
    ${pageHead('სტატისტიკა', `${list.length} გავლილი გამოცდა`, [HOME])}
    ${statTab ? '' : careOf(list)}
    <div class="pg-tabs" role="group" aria-label="სტატისტიკის ნაწილი">${Object.entries(STAT_TABS).map(([tab, name]) =>
      `<button aria-pressed="${tab === statTab}" onclick="go('stats${tab && '-' + tab}', true)">${name}${amount[tab] ? `<small>${amount[tab]}</small>` : ''}</button>`).join('')}</div>
    ${part(list)}
  </main></div>`;
}

// What waits for the student: open answers without a grade, results that a change of the site has made old
function careOf(list) {
  const strip = (text, action, name) => `<div class="pg-care"><p>${text}</p><button class="btn btn-main" onclick="${action}">${name}</button></div>`;
  const todo  = list.filter(a => !a.complete), last = todo[todo.length - 1];
  const old   = list.filter(a => isOutdated(a.s)).length;
  return (last ? strip(`<strong>${last.exam.year}, ${paperName(last.exam)}:</strong> ${last.ungradedTyped} ღია პასუხი შესაფასებელია. შედეგი სტატისტიკაში მხოლოდ შეფასების შემდეგ ჩაითვლება.${todo.length > 1 ? ` კიდევ ${todo.length - 1} ასეთი გამოცდა ისტორიაშია.` : ''}`,
      `go('result-${last.s.id}')`, 'შეფასება') : '')
    + (old ? strip(`საიტზე შეიცვალა ${old} გავლილი გამოცდის კითხვა ან პასუხი.`, 'recheckAllSessions()', 'შედეგების განახლება') : '');
}

/* ── Overview: the same three columns as on the start page ──────────────── */
function statsOverview(list) {
  const known = knowledge(), done = list.filter(a => a.complete);
  const row = (action, name, text, note = '', off = false) => `<button class="row" onclick="${action}"${off ? ' disabled' : ''}>${icon(name)}<span>${text}</span>${note && `<small>${note}</small>`}</button>`;

  const bar = a => `<button onclick="go('result-${a.s.id}')" aria-label="${paperName(a.exam)}, ${dayOf(a.s.date)}: ${a.finalPct}%" title="${paperName(a.exam)}, ${dayOf(a.s.date)}: ${a.totalRight} / ${a.totalQ}">
      <b>${a.finalPct}%</b><i class="${level(a.finalPct)}" style="--p:${a.finalPct}"></i><span>${a.exam.hidden ? 'ძვ.' : a.exam.variant}</span></button>`;
  const column = ({ year }) => {
    const mine   = list.filter(a => a.exam.year === year), full = mine.filter(a => a.complete);
    const missed = mistakesOf(known, year).length;
    const points = sumOf(full, 'totalRight'), all = sumOf(full, 'totalQ'), open = sumOf(full, 'openUnits');
    const pct    = all ? Math.round(points / all * 100) : null;
    const last   = full.slice(-7);        // as many bars as a phone can show
    return `<section class="sx-exam">
      <h2>${year}</h2>
      ${pct === null ? `<p class="sx-note sx-none">${mine.length ? 'შედეგი ღია პასუხების შეფასების შემდეგ გამოჩნდება.' : 'ჯერ არ გაგივლიათ.'}</p>`
        : `<div class="sx-sum"><strong class="${level(pct)}">${pct}%</strong>
             <p class="sx-note">${full.length === 1 ? `ერთი გამოცდა, ${dayOf(full[0].s.date)}` : `საშუალო შედეგი, ${full.length} გამოცდა`}<br>${points} ქულა ${all}-დან${open ? `, ღია: ${sumOf(full, 'openCorrect')} / ${open}` : ''}</p></div>
           <div class="sx-bars" role="group" aria-label="${year}: ბოლო შედეგები">${last.map(bar).join('')}</div>`}
      ${mine.length ? row(`startMistakes('${year}')`, 'redo', 'შეცდომების ტესტი', missed ? `${missed} კითხვა` : 'შეცდომა არ გაქვთ', !missed)
        : row(`go('start-${firstPaper(year)}')`, 'right', 'ვარიანტის არჩევა')}
    </section>`;
  };

  const weak  = weakFirst(topicResults(known));
  const topic = t => `<article>
      <h3>${t.title}</h3>
      ${meter(t.pct)}
      <p class="sx-note">${t.n} კითხვიდან ${t.n - t.bad} სწორი (${t.pct}%)</p>
      ${row(`startTopic(${t.i})`, 'target', 'ვარჯიში ამ თემაზე')}
    </article>`;
  const points = sumOf(done, 'totalRight'), all = sumOf(done, 'totalQ');
  const scale  = [...LEVELS].reverse().map(([from, name, word], i, up) => `<span><i class="lv-${name}"></i>${word}: ${from}–${up[i + 1] ? up[i + 1][0] - 1 : 100}%</span>`).join('');

  return `<div class="sx-cols">${examGroups().map(column).join('')}</div>
    <p class="sx-scale">${scale}</p>
    <p class="sx-scale">შეცდომების ტესტში ის კითხვებია, რომლებსაც ბოლო ცდაზე არასწორად უპასუხეთ ან გამოტოვეთ.${examGroups().some(({ year }) => tooMany(mistakesOf(known, year))) ? ` ერთ ტესტში მაქსიმუმ ${MAX_TESTS} ტესტური და ${MAX_OPEN} ღია კითხვაა, დანარჩენი შემდეგ ტესტში მოვა.` : ''}</p>
    ${weak.length ? `<section class="sx-weak">
      <header><h2>ყველაზე სუსტი თემები</h2><button class="link" onclick="go('stats-topics', true)">რა წაიკითხოთ</button></header>
      <div>${weak.slice(0, 3).map(topic).join('')}</div>
    </section>` : ''}
    <dl class="sx-total">
      <div><dt>სულ ქულა</dt><dd>${points} / ${all}${all ? ` (${Math.round(points / all * 100)}%)` : ''}</dd></div>
      <div><dt>დაკარგული ქულა</dt><dd>${sumOf(done, 'totalWrong')}</dd></div>
      <div><dt>გამოტოვებული ტესტი</dt><dd>${sumOf(done, 'skipped')}</dd></div>
      <div><dt>სწორი ღია პასუხი</dt><dd>${sumOf(done, 'openCorrect')} / ${sumOf(done, 'openUnits')}</dd></div>
    </dl>
    <div class="sx-tools">
      <button onclick="exportForAI()">${icon('page')}AI ანალიზისთვის</button>
      <button onclick="exportStats()">${icon('save')}ექსპორტი</button>
      <button onclick="pickStatsFile()">${icon('down')}იმპორტი</button>
      <button class="del" onclick="confirmReset()">${icon('trash')}გასუფთავება</button>
    </div>`;
}

/* ── Weak topics and what to read ───────────────────────────────────────── */
function statsTopics() {
  const topics = topicResults(knowledge()), weak = weakFirst(topics);
  const line = (label, list) => list.length ? `<p class="sx-line"><strong>${label}</strong> ${list.map(t => t.title).join(', ')}.</p>` : '';
  const card = (t, i) => `<details class="fold"${i ? '' : ' open'}>
      <summary><span class="fold-name">${t.title}<small>${t.n} კითხვიდან ${t.n - t.bad} სწორი</small></span>${meter(t.pct)}<b>${t.pct}%</b>${icon('more')}</summary>
      <div class="fold-in">
        <p class="sub">რა წაიკითხოთ</p>
        <ul>${t.read.map(r => `<li>${r.html}</li>`).join('')}</ul>
        <button class="btn" onclick="startTopic(${t.i})">${icon('target')}ვარჯიში ამ თემაზე</button>
      </div>
    </details>`;
  return `<div class="sx-list">
    <p class="sx-lead">${weak.length ? 'ყველაზე სუსტი თემა პირველია. დააჭირეთ თემას და ნახავთ, რა წაიკითხოთ. სწორად ნაპასუხები კითხვა სიიდან ამოდის; ვარჯიში გამოცდების შედეგებს არ ცვლის.' : 'შეცდომა არცერთ თემაში არ გაქვთ.'}</p>
    <div class="sx-two">${weak.map(card).join('')}</div>
    ${line('შეცდომა არ გაქვთ:', topics.filter(t => t.n && !t.bad))}
    ${line('ჯერ არ შეგხვედრიათ:', topics.filter(t => !t.n))}
  </div>`;
}

/* ── History ────────────────────────────────────────────────────────────── */
// The exams as a filter; yearsOf: for every entry of the list the exams it belongs to
function yearFilter(yearsOf) {
  const amount = year => yearsOf.filter(years => years.has(year)).length;
  const chip   = (year, name, n) => `<button aria-pressed="${statYear === year}" onclick="showYear('${year}')">${name}<small>${n}</small></button>`;
  return `<div class="chips" role="group" aria-label="გამოცდა">${chip('', 'ყველა', yearsOf.length)}${examGroups()
    .filter(g => amount(g.year)).map(g => chip(g.year, g.year, amount(g.year))).join('')}</div>`;
}

function statsHistory(list) {
  const row = a => {
    const [right, all] = a.s.shift || [0, 0];   // what a corrected answer key changed in this result
    return `<li>
      <button class="hs-go" onclick="go('result-${a.s.id}')">
        <span class="hs-name">${a.exam.year}<small>${paperName(a.exam)}</small></span>
        <span class="hs-date">${dayOf(a.s.date)}, ${timeOf(a.s.date)}</span>
        ${a.complete ? `<span class="hs-res">${meter(a.finalPct)}<b class="${level(a.finalPct)}">${a.finalPct}%</b></span>` : '<span class="hs-mark">შესაფასებელი</span>'}
        <span class="hs-pts">${a.totalRight} / ${a.totalQ}${right || all ? `<small>ადრე: ${a.totalRight - right} / ${a.totalQ - all}</small>` : ''}${isOutdated(a.s) ? '<small class="hs-old">საიტზე შეიცვალა</small>' : ''}</span>
        <span class="hs-open">${a.openUnits ? `${a.openCorrect} / ${a.openUnits}` : ''}</span>
        ${icon('right')}
      </button>
      <button class="hs-del" onclick="deleteAttempt(${a.s.id})" title="წაშლა" aria-label="წაშლა: ${a.exam.year}, ${paperName(a.exam)}, ${dayOf(a.s.date)}">${icon('trash')}</button>
    </li>`;
  };
  return `<div class="sx-list">
    ${yearFilter(list.map(a => new Set([a.exam.year])))}
    <div class="hs-head" aria-hidden="true"><span>გამოცდა</span><span>თარიღი</span><span>შედეგი</span><span>ქულა</span><span>ღია პასუხები</span></div>
    <ul class="hs">${list.filter(a => !statYear || a.exam.year === statYear).reverse().map(row).join('')}</ul>
  </div>`;
}

async function deleteAttempt(id) {
  const a = attempts().find(x => x.s.id === id);
  if (!await ask({ title: 'წაიშალოს ეს გამოცდა ისტორიიდან?', text: `${a.exam.year}, ${paperName(a.exam)}, ${dayOf(a.s.date)}: ${a.totalRight} / ${a.totalQ}. წაშლილს ვეღარ დააბრუნებთ.`, yes: 'წაშლა' })) return;
  const stats = loadStats();
  stats.sessions = stats.sessions.filter(s => s.id !== id);
  saveStats(stats);
  showStats(true);
}

/* ── Frequent mistakes ──────────────────────────────────────────────────── */
// Counted by the question itself (its id in the bank): one question may stand in several papers
function frequentMistakes() {
  const met = {};
  attempts().forEach(({ s, exam }) => {
    const picked = pickedIn(s);
    exam.questions.forEach(q => {
      const test = q.type === 'mcq';
      const ok   = test ? (q.answer ? mcqIsCorrect(picked[q.id], q.answer) : undefined) : (s.openGrades || {})[q.id];
      if (ok === undefined) return;
      const m = met[q.bank] || (met[q.bank] = { q, met: 0, wrong: 0, picks: {}, years: new Set() });
      m.met++;
      if (ok) return;
      m.wrong++;
      m.years.add(exam.year);
      if (test) m.picks[picked[q.id] || ''] = (m.picks[picked[q.id] || ''] || 0) + 1;
    });
  });
  return Object.values(met).filter(m => m.wrong).sort((a, b) => b.wrong - a.wrong || b.wrong / b.met - a.wrong / a.met);
}

// The options of a test with the right one and the wrong choices marked; picks: { letter: times, '': times left blank }
function markedOptions(q, picks) {
  const option = c => {
    const [letter, text] = splitChoice(c), right = mcqIsCorrect(letter, q.answer), n = picks[letter];
    const mine = n ? `თქვენი პასუხი${n > 1 ? `, ${n}-ჯერ` : ''}` : '';
    return `<div class="op${right ? ' op-ok' : n && q.answer ? ' op-bad' : ''}"><b>${letter}</b><span>${text}</span><em>${right ? 'სწორი' : mine}</em></div>`;
  };
  return q.choices.map(option).join('') + (picks[''] ? `<p class="sx-note">პასუხი გამოტოვებულია${picks[''] > 1 ? ` ${picks['']}-ჯერ` : ''}.</p>` : '');
}
const explained = q => q.explain ? `<div class="q-explain">${q.explain}</div>` : '';

function statsMistakes() {
  const all   = frequentMistakes(), shown = all.filter(m => !statYear || m.years.has(statYear));
  const often = shown.filter(m => m.wrong > 1), once = shown.filter(m => m.wrong === 1);
  const card  = m => `<details class="fold ms">
      <summary><b>${m.wrong}×</b><span class="fold-name">${m.q.text}<small>${[...m.years].join(', ')}: ${m.met} ცდიდან ${m.met - m.wrong} სწორი</small></span>${icon('more')}</summary>
      <div class="fold-in">
        ${m.q.type === 'mcq' ? markedOptions(m.q, m.picks) : `<p class="sub">სამოდელო პასუხი</p><div class="answer model">${m.q.single_answer}</div>`}
        ${explained(m.q)}
      </div>
    </details>`;
  const cards = list => `<div class="sx-two">${list.map(card).join('')}</div>`;
  return `<div class="sx-list">
    ${yearFilter(all.map(m => m.years))}
    ${shown.length ? '' : '<p class="sx-lead">შეცდომა არ გაქვთ.</p>'}
    ${often.length ? `<h2>რამდენჯერმე შეგეშალათ</h2>${cards(often)}` : ''}
    ${once.length ? `<details class="more"${often.length ? '' : ' open'}><summary>ერთხელ შეგეშალათ <small>${once.length} კითხვა</small>${icon('more')}</summary>${cards(once)}</details>` : ''}
  </div>`;
}

/* ════════════════════════════════════════════════════════════
   THE RESULT OF ONE EXAM
═══════════════════════════════════════════════════════════════ */
let onlyWrong = false;

function openResult(id) {
  onlyWrong = false;
  showResult(id);
}

const RESULT_WORDS = { ok: 'სწორი', bad: 'არასწორი', none: 'გამოტოვებული', mark: 'შესაფასებელი', out: 'არ ითვლება' };

// kept: the cards that stay open when the page is drawn again after a grade
function resultPage(s, kept) {
  const exam   = EXAMS[s.examKey], t = computeReviewTotals(s, exam);
  const picked = pickedIn(s), typed = typedIn(s), grades = s.openGrades || {};
  const fresh  = s.id === justFinished;
  const stateOf = q => {
    if (q.type === 'mcq') return !q.answer ? 'out' : mcqIsCorrect(picked[q.id], q.answer) ? 'ok' : picked[q.id] ? 'bad' : 'none';
    if (q.id in grades) return grades[q.id] ? 'ok' : 'bad';
    return (typed[q.id] || '').trim() ? 'mark' : 'none';
  };
  const states = exam.questions.map(stateOf);
  const count  = (...which) => states.filter(x => which.includes(x)).length;

  const graded = (q, value, name, cls) => `<button class="btn ${cls}" aria-pressed="${grades[q.id] === value}" onclick="gradeOpenResult(${s.id}, '${q.id}', ${value})">${name}</button>`;
  const inside = q => q.type === 'mcq' ? markedOptions(q, { [picked[q.id] || '']: 1 }) : `
    <div class="rv-two">
      <section><p class="sub">თქვენი პასუხი</p><div class="answer">${escHtml(typed[q.id] || '') || 'არ შეგიყვანიათ'}</div></section>
      <section><p class="sub">სამოდელო პასუხი</p><div class="answer model">${q.single_answer}</div></section>
    </div>
    <div class="rv-grade">თქვენი შეფასება: ${graded(q, true, 'სწორია', 'ok')}${graded(q, false, 'არასწორია', 'bad')}</div>`;
  const card = (q, i) => {
    if (onlyWrong && ['ok', 'out'].includes(states[i])) return '';
    const open = kept ? kept.includes(`q-${q.num}`) : onlyWrong || (fresh && states[i] === 'mark');
    return `<details class="rv-q" id="q-${q.num}"${open ? ' open' : ''}>
      <summary><b>${q.num}</b><span>${q.text}</span><em class="rv-${states[i]}">${RESULT_WORDS[states[i]]}</em>${icon('more')}</summary>
      <div class="rv-in">${q.note ? `<p class="note">${q.note}</p>` : ''}${inside(q)}${explained(q)}</div>
    </details>`;
  };
  const tally = ['ok', 'bad', 'none', 'mark'].filter(x => count(x)).map(x => `<li><b>${count(x)}</b> ${RESULT_WORDS[x]}</li>`).join('');

  return `<div class="pg"><main class="pg-card">
    ${pageHead(exam.practice ? `${exam.title}: ${exam.variantLabel}` : `${exam.year}, ${paperName(exam)}`,
      `${!fresh ? 'გავლილია' : outOfTime ? 'დრო ამოიწურა' : `${exam.practice ? 'ვარჯიში' : 'გამოცდა'} დასრულდა`}: ${dayOf(s.date)}, ${timeOf(s.date)}`,
      [['stats' + (statTab && !fresh ? '-' + statTab : ''), 'chart', 'სტატისტიკა'], HOME])}
    <div class="rv">
      <div class="rv-side"><div>
        ${t.complete ? `<p class="rv-score"><strong class="${level(t.finalPct ?? 0)}">${t.finalPct ?? 0}%</strong><span>${t.totalRight} ქულა ${t.totalQ}-დან</span></p>${meter(t.finalPct ?? 0)}`
          : `<p class="rv-wait">${t.totalRight} ქულა ${t.totalQ}-დან. საბოლოო შედეგი ${t.ungradedTyped} ღია პასუხის შეფასების შემდეგ გამოჩნდება.</p>`}
        <ul class="rv-counts">${tally}</ul>
        <p class="nb-name">კითხვები</p>
        <div class="nb-grid">${exam.questions.map((q, i) => `<button class="rv-nb rv-${states[i]}" onclick="showQuestion(${q.num})" aria-label="კითხვა ${q.num}: ${RESULT_WORDS[states[i]]}">${q.num}</button>`).join('')}</div>
      </div></div>
      <div class="rv-list">
        <div class="chips" role="group" aria-label="რომელი კითხვები">
          <button aria-pressed="${!onlyWrong}" onclick="showOnlyWrong(false)">ყველა<small>${states.length}</small></button>
          <button aria-pressed="${onlyWrong}" onclick="showOnlyWrong(true)">მხოლოდ შეცდომები<small>${count('bad', 'none', 'mark')}</small></button>
        </div>
        ${exam.questions.map(card).join('')}
      </div>
    </div>
  </main></div>`;
}

let shownResult = null;

function showResult(id, stay = false, kept = null) {
  shownResult = id;
  const s = loadStats().sessions.find(x => x.id === id), exam = EXAMS[s.examKey];
  showPage(resultPage(s, kept), exam.practice ? exam.title : `შედეგი: ${exam.year}, ${paperName(exam)}`, stay);
}

function showOnlyWrong(on) {
  onlyWrong = on;
  showResult(shownResult, true);
}

function showQuestion(num) {
  if (onlyWrong) showOnlyWrong(false);
  const card = document.getElementById(`q-${num}`);
  card.open = true;
  card.scrollIntoView({ block: 'start', behavior: scrollCalmly() });
}

// The student grades an open answer; the same grade pressed again is taken back
function gradeOpenResult(id, question, right) {
  const stats = loadStats(), s = stats.sessions.find(x => x.id === id);
  s.openGrades = s.openGrades || {};
  if (s.openGrades[question] === right) delete s.openGrades[question];
  else s.openGrades[question] = right;
  saveStats(stats);
  showResult(id, true, [...document.querySelectorAll('.rv-q[open]')].map(card => card.id));
}

/* ════════════════════════════════════════════════════════════
   EXPORT, IMPORT, CLEARING
═══════════════════════════════════════════════════════════════ */
function saveFile(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a   = document.createElement('a');
  a.href = url;
  a.download = `${name}_${new Date().toISOString().slice(0, 10)}.${type === 'application/json' ? 'json' : 'md'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportStats() {
  saveFile('biology_stats', 'application/json', JSON.stringify(loadStats(), null, 2));
}

// The HTML of the bank as plain readable text
function htmlToPlain(s) {
  return String(s ?? '')
    .replace(/<sup>(.*?)<\/sup>/gi, '^$1').replace(/<sub>(.*?)<\/sub>/gi, '_$1')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Every question that was answered, in full, for an AI to look for weak topics and patterns
function exportForAI() {
  const list = attempts(), done = list.filter(a => a.complete), out = [];
  const share = of => {
    const right = sumOf(of, 'totalRight'), all = sumOf(of, 'totalQ');
    return `${right} / ${all} (${all ? Math.round(right / all * 100) : 0}%)`;
  };
  out.push('# ბიოლოგიური ფსიქოლოგია: გამოცდების შედეგები', '',
    `თარიღი: ${dayOf(new Date().toISOString())}`, `გავლილი გამოცდები: ${list.length}`, '',
    '> ფაილში სტუდენტის ყველა ნაპასუხები კითხვაა სრული ტექსტით, არჩეულ და სწორ პასუხთან ერთად. გადაეცით AI-ს ანალიზისთვის (სუსტი თემები, შეცდომების ნიმუშები, რჩევები).', '',
    '## საერთო შედეგი (მხოლოდ სრულად შეფასებული გამოცდები)', `- ქულა: ${share(done)}`, `- სწორი ღია პასუხი: ${sumOf(done, 'openCorrect')} / ${sumOf(done, 'openUnits')}`);
  if (done.length < list.length) out.push(`- შესაფასებელი გამოცდა (არ ითვლება): ${list.length - done.length}`);
  out.push('', '## გამოცდების მიხედვით');
  examGroups().forEach(({ year }) => {
    const of = done.filter(a => a.exam.year === year);
    if (of.length) out.push(`- ${year}: ${share(of)}, ${of.length} გამოცდა`);
  });
  out.push('', '## ყველაზე ხშირი შეცდომები',
    ...frequentMistakes().slice(0, 20).map((m, i) => `${i + 1}. [${m.q.type === 'open' ? 'ღია' : 'ტესტური'}] ${m.wrong} შეცდომა ${m.met} ცდიდან: ${htmlToPlain(m.q.text)}`),
    '', '## კითხვა-პასუხი');
  list.forEach(({ s, exam }) => {
    const picked = pickedIn(s), typed = typedIn(s), grades = s.openGrades || {};
    out.push('', `### ${exam.year}, ${paperName(exam)}, ${dayOf(s.date)}`);
    exam.questions.forEach(q => {
      if (q.type === 'mcq') {
        const text = letter => {
          const c = q.choices.map(splitChoice).find(([l]) => l === letter);
          return c ? `${letter}) ${htmlToPlain(c[1])}` : 'გამოტოვებული';
        };
        const mark = !q.answer ? 'პასუხი უცნობია' : mcqIsCorrect(picked[q.id], q.answer) ? 'სწორი' : picked[q.id] ? 'არასწორი' : 'გამოტოვებული';
        out.push(`**${q.num} [${mark}]** ${htmlToPlain(q.text)}`, `  - არჩეული: ${text(picked[q.id])}`);
        if (q.answer) out.push(`  - სწორი: ${q.answer.split('|').map(text).join(' / ')}`);
      } else {
        out.push(`**${q.num} [ღია]** ${htmlToPlain(q.text)}`, `  - პასუხი: ${(typed[q.id] || '').trim() || 'არ უპასუხია'}`, `  - სამოდელო პასუხი: ${htmlToPlain(q.single_answer)}`);
        if (q.id in grades) out.push(`  - შეფასება: ${grades[q.id] ? 'სწორი' : 'არასწორი'}`);
      }
    });
  });
  saveFile('biology_stats_AI', 'text/markdown', out.join('\n'));
}

function pickStatsFile() {
  document.getElementById('stats-file').click();
}

// Adds the sessions of a saved file to those of this browser. The file comes from outside: what is not a session is left out.
const areResults = list => Array.isArray(list) && list.every(r => r && typeof r.qId === 'string');
const isSession  = s => !!s && Number.isFinite(s.id) && isPaper(s.examKey) && !Number.isNaN(Date.parse(s.date))
  && areResults(s.mcqResults) && areResults(s.openResults || []) && typeof (s.openGrades || {}) === 'object' && Array.isArray(s.shift || []);

async function importStats(input) {
  const file = input.files[0];
  input.value = '';                    // the same file can be chosen again
  if (!file) return;
  let imported;
  try {
    imported = JSON.parse(await file.text());
  } catch { /* told below */ }
  if (!imported || !Array.isArray(imported.sessions)) {
    return tell('იმპორტი ვერ მოხერხდა', 'ეს ფაილი ამ საიტის სტატისტიკა არ არის.');
  }
  const stats = loadStats(), have = new Set(stats.sessions.map(s => s.id));
  const added = imported.sessions.filter(s => isSession(s) && !have.has(s.id));
  stats.sessions = [...stats.sessions, ...added].sort((a, b) => a.id - b.id);
  Object.entries(imported.practice || {}).forEach(([bank, r]) => {
    stats.practice = stats.practice || {};
    if (Array.isArray(r) && (!stats.practice[bank] || stats.practice[bank][0] < r[0])) stats.practice[bank] = r;
  });
  saveStats(stats);
  showStats(true);
  tell('იმპორტი დასრულდა', added.length ? `დაემატა ${added.length} გამოცდა.` : 'ამ ფაილის ყველა გამოცდა აქ უკვე გაქვთ.');
}

async function confirmReset() {
  const n = loadStats().sessions.length;
  if (!await ask({ title: 'გასუფთავდეს მთელი სტატისტიკა?', text: `წაიშლება ${n} გამოცდის შედეგი და შეცდომების სია. ვეღარ დააბრუნებთ; თუ გჭირდებათ, ჯერ ექსპორტი გააკეთეთ.`, yes: 'გასუფთავება' })) return;
  store.drop(STORAGE_KEY);
  showStats();
}
