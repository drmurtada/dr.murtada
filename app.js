// Register Service Worker for PWA & PWABuilder
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("SW registration failed:", err);
    });
  });
}

const STORAGE_KEY = "fm_qbank_progress_v1";

const FOUNDATIONS_TOPICS = new Set([
  "Preventive Medicine, Epidemiology & Foundations",
  "Psychiatry & Behavioral Health",
  "General Family Medicine"
]);

let state = {
  verified: [],
  unkeyed: [],
  all: [],
  progress: loadProgress(),
  currentTab: "home",
  session: null, // { title, mode: 'study'|'exam'|'review', questions: [], index: 0, answers: {}, guessed: {}, timerSec: 0, timerId: null, submitted: false }
  searchQuery: ""
};

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return {
    answered: {}, // id -> { selected, correct: bool, attempts, intervalDays, nextDue, guessed: bool }
    sessionOffsets: {} // key -> index
  };
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch (e) {}
  updateDueBadge();
}

function updateDueBadge() {
  const now = Date.now();
  const due = getDueReviewQuestions().length;
  const el = document.getElementById("due-badge");
  if (el) el.textContent = due;
}

function getDueReviewQuestions() {
  const now = Date.now();
  return state.verified.filter((q) => {
    const p = state.progress.answered[q.id];
    if (!p) return false;
    return !p.correct || p.guessed || (p.nextDue && p.nextDue <= now);
  });
}

async function initApp() {
  try {
    const [vRes, uRes] = await Promise.all([
      fetch("./data/qbank_verified.json"),
      fetch("./data/qbank_unkeyed.json")
    ]);
    state.verified = await vRes.json();
    state.unkeyed = await uRes.json();
    state.all = [...state.verified, ...state.unkeyed];
    const badge = document.getElementById("total-count-badge");
    if (badge) {
      badge.textContent = `${state.all.length.toLocaleString()} سؤال (${state.verified.length.toLocaleString()} بشرح كامل)`;
    }
    updateDueBadge();
    render();
  } catch (err) {
    document.getElementById("main-view").innerHTML = `
      <div class="card">
        <h3>تعذّر تحميل قاعدة الأسئلة</h3>
        <p style="margin-top:8px;color:var(--text-muted)">تأكد من تشغيل التطبيق عبر خادم محلي أو استضافة HTTPS (مثل GitHub Pages أو Netlify).</p>
      </div>
    `;
  }
}

function navigate(tab) {
  if (state.session && state.session.timerId) {
    clearInterval(state.session.timerId);
    state.session.timerId = null;
  }
  state.currentTab = tab;
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  render();
}

function render() {
  const main = document.getElementById("main-view");
  if (!state.all.length) return;

  if (state.currentTab === "quiz" && state.session) {
    renderQuiz(main);
    return;
  }
  if (state.currentTab === "home") renderHome(main);
  else if (state.currentTab === "chapters") renderChapters(main);
  else if (state.currentTab === "books") renderBooks(main);
  else if (state.currentTab === "exam") renderExamMenu(main);
  else if (state.currentTab === "review") renderReviewMenu(main);
  else if (state.currentTab === "stats") renderStats(main);
}

function renderHome(main) {
  const dueCount = getDueReviewQuestions().length;
  const solvedCount = Object.keys(state.progress.answered).length;
  main.innerHTML = `
    <div class="hero-grid">
      <div class="card entry-card" onclick="navigate('chapters')">
        <div class="entry-icon">📚</div>
        <div class="entry-title">ادرس حسب الفصل أو الموضوع</div>
        <div class="entry-desc">تجميع أسئلة كل موضوع طبي (القلب، السكري، الأطفال، النسائية...) من جميع المراجع في جلسة واحدة.</div>
        <div class="entry-meta">16 فصلاً طبياً • ${state.verified.length.toLocaleString()} سؤالاً مشروحاً ←</div>
      </div>

      <div class="card entry-card" onclick="navigate('books')">
        <div class="entry-icon">📖</div>
        <div class="entry-title">ادرس حسب الكتاب أو المرجع</div>
        <div class="entry-desc">افتح أي مرجع مباشرة (Swanson's, Bratton, PreTest 2019, ABFM ITE 2015–2021) وتدرّب على أسئلته.</div>
        <div class="entry-meta">9 مراجع معتمدة • ${state.all.length.toLocaleString()} سؤال ←</div>
      </div>

      <div class="card entry-card" onclick="navigate('exam')">
        <div class="entry-icon">📝</div>
        <div class="entry-title">محاكاة الامتحان التنافسي</div>
        <div class="entry-desc">اختبار تجريبي من 100 سؤال: محاكاة التنافسي العراقي (50 سريري + 50 أسس طب الأسرة) أو محاكاة البورد العربي.</div>
        <div class="entry-meta">الدرجة والشروحات بعد التسليم ←</div>
      </div>

      <div class="card entry-card" onclick="navigate('review')">
        <div class="entry-icon">🔁</div>
        <div class="entry-title">مراجعة اليوم (التكرار المتباعد)</div>
        <div class="entry-desc">يرجّع لك الأسئلة التي أخطأت بها أو علّمتها كـ «أجبت بالتخمين» لتثبيت المعلومة.</div>
        <div class="entry-meta">${dueCount} سؤال مستحق للمراجعة اليوم • تم حل ${solvedCount} سؤالاً ←</div>
      </div>
    </div>
  `;
}

function renderChapters(main) {
  const map = {};
  state.verified.forEach((q) => {
    if (!map[q.chapter]) map[q.chapter] = [];
    map[q.chapter].push(q);
  });
  const chapters = Object.entries(map).sort((a, b) => b[1].length - a[1].length);
  const filtered = chapters.filter(([name]) =>
    name.toLowerCase().includes(state.searchQuery.toLowerCase())
  );

  main.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">الدراسة حسب الفصل / الموضوع (من كل المراجع)</h2>
      <button class="btn btn-primary" onclick="openSessionModal('كل الفصول المجمّعة', 'all_verified', state.verified)">تدريب شامل (${state.verified.length})</button>
    </div>
    <input class="search-input" type="search" placeholder="ابحث عن موضوع (مثال: Cardiology, Diabetes, Pediatrics)..." value="${escapeHtml(state.searchQuery)}" oninput="state.searchQuery=this.value; renderChapters(document.getElementById('main-view'))" />
    <div class="list-grid">
      ${filtered.map(([name, qs]) => {
        const solved = qs.filter((q) => state.progress.answered[q.id]).length;
        const pct = Math.round((solved / qs.length) * 100);
        return `
          <div class="topic-card" onclick="openChapterModal('${escapeJs(name)}')">
            <div class="topic-name">${escapeHtml(name)}</div>
            <div class="topic-stats">
              <span>${qs.length} سؤال</span>
              <span>المحلول: ${solved} (${pct}%)</span>
            </div>
            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderBooks(main) {
  const map = {};
  state.all.forEach((q) => {
    if (!map[q.book]) map[q.book] = [];
    map[q.book].push(q);
  });
  const books = Object.entries(map);
  main.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">الدراسة حسب الكتاب / المرجع (${books.length} مراجع)</h2>
    </div>
    <div class="list-grid">
      ${books.map(([book, qs]) => {
        const solved = qs.filter((q) => state.progress.answered[q.id]).length;
        const pct = Math.round((solved / qs.length) * 100);
        const hasKey = qs[0].answer !== null;
        return `
          <div class="topic-card" onclick="openBookModal('${escapeJs(book)}')">
            <div class="topic-name">${escapeHtml(book)}</div>
            <div class="topic-stats">
              <span>${qs.length} سؤال ${hasKey ? "• بشرح كامل" : "• أسئلة امتحان فقط"}</span>
              <span>${pct}%</span>
            </div>
            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderExamMenu(main) {
  main.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">محاكاة الامتحان التنافسي</h2>
    </div>
    <div class="hero-grid">
      <div class="card entry-card" onclick="startIraqiExam()">
        <div class="entry-icon">🇮🇶</div>
        <div class="entry-title">محاكاة الامتحان التنافسي العراقي (100 سؤال)</div>
        <div class="entry-desc">
          موزّع حسب المخطط: <strong>50 سؤالاً سريرياً</strong> (باطنية، أطفال، نسائية، جراحة/عظام/جلدية) + <strong>50 سؤالاً في أسس طب الأسرة والصحة العامة</strong>. تظهر النتيجة والشروحات بعد تسليم الامتحان.
        </div>
        <div class="entry-meta">ابدأ الامتحان (120 دقيقة) ←</div>
      </div>

      <div class="card entry-card" onclick="startArabBoardExam()">
        <div class="entry-icon">🩺</div>
        <div class="entry-title">محاكاة تدريبية للبورد العربي (100 سؤال)</div>
        <div class="entry-desc">
          100 سؤال تدريبي عشوائي من المواضيع السريرية والوقائية المشتركة بدون تكرار، مع حساب الدرجة والشروحات التفصيلية بعد التسليم.
        </div>
        <div class="entry-meta">ابدأ المحاكاة (120 دقيقة) ←</div>
      </div>
    </div>
  `;
}

function renderReviewMenu(main) {
  const due = getDueReviewQuestions();
  main.innerHTML = `
    <div class="card">
      <h2 class="section-title">مراجعة اليوم (Spaced Repetition)</h2>
      <p style="margin:10px 0;color:var(--text-muted)">
        يوجد حالياً <strong>${due.length}</strong> سؤالاً مستحقاً للمراجعة (الأسئلة التي أخطأت بها أو علّمتها بـ «أجبت بالتخمين»).
      </p>
      ${due.length > 0
        ? `<button class="btn btn-primary" onclick="startStudySession('مراجعة اليوم', 'review_today', getDueReviewQuestions(), false)">ابدأ جلسة المراجعة (${due.length} سؤال)</button>`
        : `<p style="color:var(--success);font-weight:600">ممتاز! لا توجد أسئلة متأخرة للمراجعة حالياً.</p>`
      }
    </div>
  `;
}

function renderStats(main) {
  const totalSolved = Object.keys(state.progress.answered).length;
  const correctCount = Object.values(state.progress.answered).filter((a) => a.correct).length;
  const accuracy = totalSolved ? Math.round((correctCount / totalSolved) * 100) : 0;
  const coveragePct = Math.round((totalSolved / state.all.length) * 100);

  main.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">لوحة التقدّم والتغطية</h2>
    </div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-val">${state.all.length.toLocaleString()}</div><div class="stat-lbl">إجمالي الأسئلة</div></div>
      <div class="stat-card"><div class="stat-val">${totalSolved.toLocaleString()}</div><div class="stat-lbl">الأسئلة المحلولة</div></div>
      <div class="stat-card"><div class="stat-val">${accuracy}%</div><div class="stat-lbl">نسبة الإجابات الصحيحة</div></div>
      <div class="stat-card"><div class="stat-val">${coveragePct}%</div><div class="stat-lbl">نسبة التغطية الكلية</div></div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <h3 style="margin-bottom:8px">مزامنة التقدّم بين الموبايل والكمبيوتر</h3>
      <p style="font-size:0.86rem;color:var(--text-muted);margin-bottom:12px">يمكنك تصدير ملف التقدّم (JSON) واستيراده على جهاز آخر.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary" onclick="exportProgress()">⬇️ تصدير التقدّم</button>
        <label class="btn" style="cursor:pointer">
          ⬆️ استيراد التقدّم
          <input type="file" accept=".json" style="display:none" onchange="importProgress(event)" />
        </label>
        <button class="btn btn-danger" onclick="resetProgress()">🗑️ تصفير التقدّم</button>
      </div>
    </div>
  `;
}

function openChapterModal(chapterName) {
  const qs = state.verified.filter((q) => q.chapter === chapterName);
  openSessionModal(chapterName, `chap_${chapterName}`, qs);
}

function openBookModal(bookName) {
  const qs = state.all.filter((q) => q.book === bookName);
  openSessionModal(bookName, `book_${bookName}`, qs);
}

function openSessionModal(title, key, qs) {
  const randCount = Math.min(100, qs.length);
  const savedIdx = state.progress.sessionOffsets[key] || 0;
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = `
    <p style="margin-bottom:12px;color:var(--text-muted)">إجمالي الأسئلة المتوفرة: <strong>${qs.length}</strong> سؤال</p>
    <div class="modal-options">
      <button class="btn btn-primary" onclick="hideModal(); startStudySession('${escapeJs(title)}', '${escapeJs(key)}', window.__modalQs, false)">
        📖 حل جميع الأسئلة (${qs.length}) ${savedIdx > 0 ? `— إكمال من سؤال ${savedIdx + 1}` : ""}
      </button>
      <button class="btn" onclick="hideModal(); startStudySession('${escapeJs(title)} (${randCount} عشوائي)', '${escapeJs(key)}_rand', window.__modalQs, true, ${randCount})">
        🎲 تدريب ${randCount} سؤال عشوائي (بدون تكرار)
      </button>
    </div>
  `;
  window.__modalQs = qs;
  document.getElementById("modal-backdrop").classList.remove("hidden");
}

function hideModal() {
  document.getElementById("modal-backdrop").classList.add("hidden");
}
function closeModal(e) {
  if (e.target.id === "modal-backdrop") hideModal();
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function startStudySession(title, key, sourceQs, isRandom, limit = 100) {
  let qs = [...sourceQs];
  let startIdx = 0;
  if (isRandom) {
    qs = shuffleArray(qs).slice(0, limit);
  } else {
    startIdx = Math.min(state.progress.sessionOffsets[key] || 0, Math.max(0, qs.length - 1));
  }
  state.session = {
    title,
    key,
    mode: "study",
    questions: qs,
    index: startIdx,
    answers: {},
    guessed: {},
    submitted: false
  };
  state.currentTab = "quiz";
  render();
}

function startIraqiExam() {
  const foundations = shuffleArray(state.verified.filter((q) => FOUNDATIONS_TOPICS.has(q.chapter)));
  const clinical = shuffleArray(state.verified.filter((q) => !FOUNDATIONS_TOPICS.has(q.chapter)));
  const picked = shuffleArray([
    ...clinical.slice(0, 50),
    ...foundations.slice(0, 50)
  ]);
  startExamSession("محاكاة الامتحان التنافسي العراقي (100 سؤال)", picked);
}

function startArabBoardExam() {
  const picked = shuffleArray(state.verified).slice(0, 100);
  startExamSession("محاكاة تدريبية للبورد العربي (100 سؤال)", picked);
}

function startExamSession(title, qs) {
  state.session = {
    title,
    key: "exam",
    mode: "exam",
    questions: qs,
    index: 0,
    answers: {},
    guessed: {},
    timerSec: 120 * 60,
    submitted: false,
    timerId: setInterval(() => {
      if (!state.session || state.session.submitted) return;
      state.session.timerSec--;
      const tEl = document.getElementById("exam-timer");
      if (tEl) tEl.textContent = formatTime(state.session.timerSec);
      if (state.session.timerSec <= 0) submitExam();
    }, 1000)
  };
  state.currentTab = "quiz";
  render();
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function selectOption(letter) {
  const s = state.session;
  if (!s) return;
  const q = s.questions[s.index];
  if (s.mode === "study" && s.answers[q.id]) return; // already answered in study mode
  if (s.mode === "exam" && s.submitted) return;

  s.answers[q.id] = letter;

  if (q.answer !== null) {
    const isCorrect = letter === q.answer;
    const prev = state.progress.answered[q.id] || { attempts: 0, intervalDays: 1 };
    const attempts = prev.attempts + 1;
    const intervalDays = isCorrect ? Math.min(30, prev.intervalDays * 2) : 1;
    state.progress.answered[q.id] = {
      selected: letter,
      correct: isCorrect,
      attempts,
      intervalDays,
      nextDue: Date.now() + intervalDays * 86400000,
      guessed: !!s.guessed[q.id]
    };
    if (!s.key.endsWith("_rand") && s.mode === "study") {
      state.progress.sessionOffsets[s.key] = s.index;
    }
    saveProgress();
  }
  render();
}

function toggleGuessed(qid) {
  const s = state.session;
  if (!s) return;
  s.guessed[qid] = !s.guessed[qid];
  if (state.progress.answered[qid]) {
    state.progress.answered[qid].guessed = !!s.guessed[qid];
    saveProgress();
  }
  render();
}

function moveQuestion(delta) {
  const s = state.session;
  if (!s) return;
  const next = s.index + delta;
  if (next >= 0 && next < s.questions.length) {
    s.index = next;
    if (!s.key.endsWith("_rand") && s.mode === "study") {
      state.progress.sessionOffsets[s.key] = s.index;
      saveProgress();
    }
    render();
  }
}

function submitExam() {
  const s = state.session;
  if (!s) return;
  s.submitted = true;
  if (s.timerId) {
    clearInterval(s.timerId);
    s.timerId = null;
  }
  s.index = 0;
  render();
}

function renderQuiz(main) {
  const s = state.session;
  const q = s.questions[s.index];
  const chosen = s.answers[q.id];
  const showFeedback = (s.mode === "study" && chosen) || (s.mode === "exam" && s.submitted);

  let examBanner = "";
  if (s.mode === "exam" && s.submitted) {
    const total = s.questions.length;
    const score = s.questions.filter((item) => s.answers[item.id] === item.answer).length;
    const clinQs = s.questions.filter((item) => !FOUNDATIONS_TOPICS.has(item.chapter));
    const foundQs = s.questions.filter((item) => FOUNDATIONS_TOPICS.has(item.chapter));
    const clinScore = clinQs.filter((item) => s.answers[item.id] === item.answer).length;
    const foundScore = foundQs.filter((item) => s.answers[item.id] === item.answer).length;
    examBanner = `
      <div class="card" style="margin-bottom:14px;border-color:var(--primary);background:#f0fdfa">
        <h3>نتيجة الامتحان: ${score} / ${total} (${Math.round((score/total)*100)}%)</h3>
        <p style="font-size:0.9rem;color:var(--text-muted);margin-top:4px">
          الأسئلة السريرية: ${clinScore} / ${clinQs.length} • أسس طب الأسرة والصحة العامة: ${foundScore} / ${foundQs.length}
        </p>
      </div>
    `;
  }

  main.innerHTML = `
    ${examBanner}
    <div class="quiz-header">
      <button class="btn" onclick="navigate('home')">← خروج</button>
      <span class="quiz-badge">${escapeHtml(s.title)} • ${s.index + 1} / ${s.questions.length}</span>
      ${s.mode === "exam" && !s.submitted
        ? `<span id="exam-timer" class="timer-badge">⏱ ${formatTime(s.timerSec)}</span>`
        : `<button class="btn ${s.guessed[q.id] ? "btn-warn" : ""}" onclick="toggleGuessed('${q.id}')">${s.guessed[q.id] ? "✓ مُعلّم للتخمين" : "🏷️ أجبت بالتخمين"}</button>`
      }
    </div>

    <div class="question-box">
      <div class="question-source">
        <span><strong>المرجع:</strong> ${escapeHtml(q.book)} (صفحة ${q.page})</span>
        <span><strong>الموضوع:</strong> ${escapeHtml(q.chapter)}</span>
      </div>

      <div class="question-stem">${escapeHtml(q.question)}</div>

      <div class="options-list">
        ${Object.entries(q.options).map(([letter, text]) => {
          let cls = "option-btn";
          if (showFeedback && q.answer) {
            if (letter === q.answer) cls += " correct";
            else if (letter === chosen) cls += " wrong";
          } else if (letter === chosen) {
            cls += " selected";
          }
          return `
            <button class="${cls}" onclick="selectOption('${letter}')" ${showFeedback && s.mode === "study" ? "disabled" : ""}>
              <span class="option-key">${letter}</span>
              <span>${escapeHtml(text)}</span>
            </button>
          `;
        }).join("")}
      </div>

      ${showFeedback ? renderExplanation(q, chosen) : ""}
    </div>

    <div class="quiz-controls">
      <button class="btn" onclick="moveQuestion(-1)" ${s.index === 0 ? "disabled" : ""}>السابق</button>
      ${s.mode === "exam" && !s.submitted
        ? `<button class="btn btn-primary" onclick="submitExam()">تسليم الامتحان (${Object.keys(s.answers).length}/${s.questions.length})</button>`
        : ""
      }
      <button class="btn btn-primary" onclick="moveQuestion(1)" ${s.index >= s.questions.length - 1 ? "disabled" : ""}>التالي</button>
    </div>
  `;
}

function renderExplanation(q, chosen) {
  if (q.answer === null) {
    return `
      <div class="explanation-box">
        <div class="exp-status">ℹ️ سؤال امتحان ABFM ITE (بدون مفتاح إجابة في الملف المرفق)</div>
        <div class="exp-text">${escapeHtml(q.explanation)}</div>
        <div class="exp-ref">المصدر: ${escapeHtml(q.book)} — صفحة ${q.page}</div>
      </div>
    `;
  }
  const isCorrect = chosen === q.answer;
  const chosenText = chosen ? `${chosen}) ${q.options[chosen] || ""}` : "لم يتم الاختيار";
  const rightText = `${q.answer}) ${q.options[q.answer] || ""}`;

  return `
    <div class="explanation-box ${isCorrect ? "is-correct" : "is-wrong"}">
      <div class="exp-status">
        ${isCorrect
          ? `✅ إجابة صحيحة! (${escapeHtml(q.answer)})`
          : `❌ اخترت (${escapeHtml(chosen || "-")})، بينما الجواب الصحيح هو (${escapeHtml(q.answer)})`
        }
      </div>
      ${!isCorrect ? `<p style="font-size:0.86rem;margin-bottom:8px;direction:ltr;text-align:left"><strong>Your choice:</strong> ${escapeHtml(chosenText)}<br/><strong>Correct answer:</strong> ${escapeHtml(rightText)}</p>` : ""}
      <div class="exp-text">${escapeHtml(q.explanation)}</div>
      <div class="exp-ref">📖 <strong>المرجع:</strong> ${escapeHtml(q.book)} • <strong>الصفحة:</strong> ${q.page} • <strong>الفصل:</strong> ${escapeHtml(q.chapter)}</div>
    </div>
  `;
}

function exportProgress() {
  const blob = new Blob([JSON.stringify(state.progress, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "fm-qbank-progress.json";
  a.click();
}

function importProgress(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data && data.answered) {
        state.progress = data;
        saveProgress();
        render();
        alert("تم استيراد التقدّم بنجاح!");
      }
    } catch {
      alert("ملف غير صالح.");
    }
  };
  reader.readAsText(file);
}

function resetProgress() {
  if (!confirm("هل أنت متأكد من تصفير جميع إجاباتك وتقدّمك؟")) return;
  state.progress = { answered: {}, sessionOffsets: {} };
  saveProgress();
  render();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeJs(str) {
  return String(str).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

initApp();
