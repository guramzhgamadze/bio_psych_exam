// ============================================================
// welcome.js  —  The start page: every exam with the student's results, its mistakes test and its two PDFs
// Depends on: data.js, topics.js, ui.js, app.js, analytics.js, practice.js
// ============================================================

// pdf/<name>.pdf: all questions of an exam with their answers, made by tools/make_pdf.py;  pdf/<name>-nabijebi.pdf: the step-by-step study file
const ANSWER_PDF = { 'შუალედური 1': 'shualeduri-1', 'შუალედური 2': 'shualeduri-2', 'ფინალური': 'finaluri' };

let openYear = null;   // the exam a narrow screen shows; a wide one shows them all

const isVariant = paper => paper.exam.variantLabel === `ვარიანტი ${paper.exam.variant}`;   // the other papers are extra practice
const unbroken  = text => text.replace(/ /g, '&nbsp;');

// The best finished attempt, or that the open answers still wait for the student's own marks
function bestResult(sessions) {
  const tries = sessions.map(s => ({ id: s.id, ...computeReviewTotals(s, EXAMS[s.examKey]) }));
  const done  = tries.filter(t => t.complete).map(t => t.finalPct);
  if (!done.length) return { state: 'mark', text: 'შეაფასეთ', review: tries[tries.length - 1].id };
  const pct = Math.max(...done);
  return { state: pct >= 80 ? 'good' : pct >= 55 ? 'mid' : 'low', text: `${pct}%` };
}

// What the button of a paper says: unfinished, its result, or not taken yet (not „ახალი“: students take that for a
// newly added test).
function paperState(key, sessions, saved) {
  if (saved && saved.examKey === key) return { state: 'run', text: 'დაწყებული' };
  const tries = sessions.filter(s => s.examKey === key);
  return tries.length ? bestResult(tries) : { state: 'new', text: 'გაუვლელი' };
}

function openPaper(key) {
  const paper = paperState(key, loadStats().sessions, savedExam());
  if (paper.state === 'run') return resumeExam();
  go(paper.review ? `result-${paper.review}` : `start-${key}`);
}

/* ── The page ───────────────────────────────────────────────────────────── */
function unfinished(saved) {
  const exam = EXAMS[saved.examKey];
  return `<div class="wlc-unfinished">
    <p><strong>${exam.year}, ${isVariant({ exam }) ? `${exam.variant} ვარიანტი` : exam.variantLabel}</strong>
      <span>დაუსრულებელია: ${exam.questions.length} კითხვიდან ${filled(saved)} შევსებულია</span></p>
    <button class="wlc-resume" onclick="resumeExam()">გაგრძელება</button>
    <button class="wlc-discard" onclick="discardProgress()">წაშლა</button>
  </div>`;
}

function examColumn({ year, papers, archived }, missed) {
  const variants = papers.filter(isVariant), extras = papers.filter(p => !isVariant(p));
  const first  = variants[0].exam;
  const count  = type => first.questions.filter(q => q.type === type).length;
  const open   = count('open') === 1 ? '1 თემა' : `${count('open')} ღია კითხვა`;   // the one open question of midterm 2 is an essay topic
  const button = (p, cls, name, text) => `<button class="${cls} is-${p.state}" onclick="openPaper('${p.key}')" aria-label="${year}, ${p.exam.variantLabel}: ${text}"><b>${name}</b><span>${text}</span></button>`;
  const pdf    = (file, name) => `<a class="wlc-act" href="pdf/${file}.pdf" download="ბიოლოგიური ფსიქოლოგია – ${year} – ${name}.pdf">${icon('down')}<span>${name}</span><small>PDF</small></a>`;
  const more = extras.map(p => button(p, 'wlc-extra', p.exam.variantLabel, p.state === 'new' ? `${p.exam.questions.length} კითხვა` : p.text));
  if (archived.length) {
    const best = bestResult(archived), text = `${new Set(archived.map(s => s.examKey)).size} გავლილი, ${best.text}`;
    more.push(`<button class="wlc-extra wlc-old is-${best.state}" onclick="go('stats-history')" aria-label="${year}, ძველი ბუკლეტები: ${text}"><b>ძველი ბუკლეტები</b><span>${text}</span></button>`);
  }
  return `<section class="wlc-exam${year === openYear ? ' is-open' : ''}" data-year="${year}">
    <h2>${year}</h2>
    <p class="wlc-format">${variants.length} ვარიანტი, თითოში ${count('mcq')} ტესტი და ${unbroken(open)}. დრო: ${unbroken(first.duration)}</p>
    <div class="wlc-tiles">${variants.map(p => button(p, 'wlc-tile', p.exam.variant, p.text) + (p.exam.about ? `<p class="wlc-about">${p.exam.about[0]}</p>` : '')).join('')}</div>
    ${more.length ? `<div class="wlc-extras">${more.join('')}</div>` : ''}
    <div class="wlc-acts">
      ${missed ? `<button class="wlc-act" onclick="startMistakes('${year}')">${icon('redo')}<span>შეცდომების ტესტი</span><small>${missed} კითხვა</small></button>` : ''}
      ${pdf(ANSWER_PDF[year], 'ყველა კითხვა პასუხებით')}
      ${pdf(`${ANSWER_PDF[year]}-nabijebi`, 'კონსპექტი ნაბიჯ-ნაბიჯ')}
    </div>
  </section>`;
}

function welcomeHtml() {
  const { sessions } = loadStats();
  const saved = savedExam();
  const known = knowledge();
  const exams = examGroups().map(g => ({
    year: g.year, papers: g.variants.map(v => ({ ...v, ...paperState(v.key, sessions, saved) })),
    archived: sessions.filter(s => s.year === g.year && EXAMS[s.examKey] && EXAMS[s.examKey].hidden),   // taken before the papers were rearranged
  }));

  // a narrow screen opens on the exam the student worked on last, for a new student on the last one
  const isExam = year => exams.some(e => e.year === year);
  if (!isExam(openYear)) {
    const last = saved ? EXAMS[saved.examKey].year : sessions.length ? sessions[sessions.length - 1].year : null;
    openYear = isExam(last) ? last : exams[exams.length - 1].year;
  }

  const weak = weakFirst(topicResults(known))[0];
  const tool = (name, title, sub) => `${icon(name)}<span><strong>${title}</strong><small>${sub}</small></span>`;
  return `${saved ? unfinished(saved) : ''}
    <div class="wlc-tabs" role="group" aria-label="გამოცდის არჩევა">${exams.map(e =>
      `<button data-year="${e.year}" aria-pressed="${e.year === openYear}" onclick="openExam('${e.year}')">${e.year}</button>`).join('')}</div>
    <div class="wlc-cols">${exams.map(e => examColumn(e, mistakesOf(known, e.year).length)).join('')}</div>
    <div class="wlc-tools">
      <button class="wlc-tool" onclick="go('stats-topics')"${sessions.length ? '' : ' disabled'}>${tool('target', 'სუსტი თემები',
        !sessions.length ? 'გამოჩნდება პირველი ვარიანტის შემდეგ' : weak ? weak.title : 'შეცდომა არ გაქვთ')}</button>
      <button class="wlc-tool" onclick="go('stats')">${tool('chart', 'სტატისტიკა',
        sessions.length ? `${sessions.length} გავლილი გამოცდა` : 'ჯერ ცარიელია')}</button>
      <a class="wlc-tool" href="wyaro/">${tool('book', 'წყაროები', 'იოსელიანის წიგნი და სლაიდები')}</a>
    </div>`;
}

function renderWelcome() {
  document.getElementById('wlc-body').innerHTML = welcomeHtml();
}

// Another exam on a narrow screen
function openExam(year) {
  openYear = year;
  document.querySelectorAll('.wlc-exam').forEach(s => s.classList.toggle('is-open', s.dataset.year === year));
  document.querySelectorAll('.wlc-tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.year === year));
}
