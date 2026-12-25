// DSE 文言文雙篇章互動學習網站主程式（《六國論》＋《逍遙遊（節錄）》）

(function () {
  const DIFFICULTIES = {
    easy: {
      id: "easy",
      name: "初級：基礎鞏固",
      badge: "基礎",
      timeLimit: 0,
      maxHints: Infinity,
      streakBonus: false,
      energyMode: false,
      desc: "不設時限、無限次使用「錦囊提示」、即時詳解，適合課前預習與基礎溫習。"
    },
    medium: {
      id: "medium",
      name: "中級：進階研析",
      badge: "進階",
      timeLimit: 30,
      maxHints: 2,
      streakBonus: true,
      energyMode: false,
      desc: "每題限時 30 秒、最多使用 2 次錦囊、連對觸發連擊分數加成（+20% / +40%）。"
    },
    hard: {
      id: "hard",
      name: "高級：綜合鑑賞",
      badge: "鑑賞",
      timeLimit: 20,
      maxHints: 1,
      streakBonus: true,
      energyMode: true,
      initialHearts: 5,
      desc: "每題限時 20 秒、限用 1 次錦囊、採用「文心能量制」（初始 5 顆心，答錯扣 1 顆，3 連擊回復 1 顆，歸零提前結算）。"
    }
  };

  const state = {
    activeView: "game",        // game | study | teacher
    activeProse: "xiaoyaoyou",  // liuguolun | xiaoyaoyou
    selectedDifficulty: "easy",
    // Study room state
    studyTab: "text",          // text | structure | techniques | dse
    activeGlossaryWord: null,
    glossarySearch: "",
    // Quiz session state
    session: null,
    timerId: null,
    // Teacher state
    teacherUnlocked: false,
    teacherFailCount: 0,
    teacherSubTab: "students", // students | records | analytics | export | settings
    allRecords: [],
    selectedRecordIds: new Set(),
    filters: {
      prose: "xiaoyaoyou",
      year: "all",
      difficulty: "all",
      className: "all",
      status: "all",
      keyword: ""
    },
    exportOptions: {
      prose: "xiaoyaoyou",
      scope: "completed"
    },
    apiStatus: { connected: false, mode: "local", url: "" }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg, type = "info") {
    const container = $("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.classList.add("toast-hide");
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  // ========= 初始化 =========
  async function init() {
    bindGlobalEvents();
    prefillStudentProfile();
    renderProseSwitcher();
    renderHeroAndCards();
    renderStudyRoom();
    state.apiStatus = await StorageEngine.checkApiHealth();
    updateApiBadge();
    state.allRecords = await StorageEngine.loadAllRecords();
  }

  function prefillStudentProfile() {
    // 年份保持空白，由學生自行輸入（例如：2026）
    if ($("stu-year")) $("stu-year").value = "";
    const saved = StorageEngine.getStudentProfile();
    if (!saved) return;
    if ($("stu-class")) $("stu-class").value = saved.className || "";
    if ($("stu-no")) $("stu-no").value = saved.studentNo || "";
  }

  function updateApiBadge() {
    const el = $("api-status-pill");
    if (!el) return;
    if (state.apiStatus.connected) {
      if (state.apiStatus.mode === "google-sheets") el.textContent = "已連線 Google 試算表雲端";
      else if (state.apiStatus.mode === "remote-api") el.textContent = "已連線雲端 API";
      else el.textContent = "已連線本機伺服器";
      el.className = "status-pill status-online";
    } else {
      el.textContent = "本機瀏覽器儲存模式";
      el.className = "status-pill status-local";
    }
  }

  function bindGlobalEvents() {
    // Main nav tabs
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-nav");
        if (state.session && !state.session.finished && target !== "game") {
          if (!confirm("你正在進行作答，切換頁面將會結束目前進度。確定要離開嗎？")) return;
          stopTimer();
          state.session = null;
          showGameScreen("setup");
        }
        switchView(target);
      });
    });

    // Difficulty cards
    document.querySelectorAll("[data-diff]").forEach((card) => {
      card.addEventListener("click", () => {
        state.selectedDifficulty = card.getAttribute("data-diff");
        renderHeroAndCards();
      });
    });

    // Start game
    const startForm = $("start-game-form");
    if (startForm) {
      startForm.addEventListener("submit", (e) => {
        e.preventDefault();
        startQuiz();
      });
    }

    // Quiz controls
    $("btn-hint")?.addEventListener("click", useHint);
    $("btn-next-q")?.addEventListener("click", nextQuestion);
    $("btn-quit-quiz")?.addEventListener("click", () => {
      if (confirm("確定要提早結束並結算目前成績嗎？")) {
        finishQuiz(false, "學生主動提前結算");
      }
    });
    $("btn-play-again")?.addEventListener("click", () => {
      state.session = null;
      showGameScreen("setup");
      renderHeroAndCards();
    });
    $("btn-go-study-after")?.addEventListener("click", () => {
      state.session = null;
      showGameScreen("setup");
      switchView("study");
    });

    // Study room tabs
    document.querySelectorAll("[data-study-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.studyTab = btn.getAttribute("data-study-tab");
        renderStudyRoom();
      });
    });
    $("glossary-search")?.addEventListener("input", (e) => {
      state.glossarySearch = e.target.value.trim();
      renderStudyGlossaryList();
    });

    // Teacher unlock form
    $("teacher-login-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      tryUnlockTeacher();
    });

    // Teacher lock button
    $("btn-teacher-lock")?.addEventListener("click", () => {
      state.teacherUnlocked = false;
      renderTeacherView();
    });

    // Teacher sub-tabs
    document.querySelectorAll("[data-teacher-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.teacherSubTab = btn.getAttribute("data-teacher-tab");
        renderTeacherDashboard();
      });
    });

    // Teacher refresh button
    $("btn-refresh-records")?.addEventListener("click", async () => {
      state.apiStatus = await StorageEngine.checkApiHealth();
      updateApiBadge();
      state.allRecords = await StorageEngine.loadAllRecords();
      renderTeacherDashboard();
      showToast("已重新整理學生數據", "success");
    });

    // Teacher filters
    ["filter-year", "filter-difficulty", "filter-class", "filter-status"].forEach((id) => {
      $(id)?.addEventListener("change", () => {
        if ($("filter-year")) state.filters.year = $("filter-year").value;
        state.filters.difficulty = $("filter-difficulty").value;
        state.filters.className = $("filter-class").value;
        state.filters.status = $("filter-status").value;
        renderTeacherDashboard();
      });
    });
    $("filter-keyword")?.addEventListener("input", (e) => {
      state.filters.keyword = e.target.value.trim().toLowerCase();
      renderTeacherDashboard();
    });

    // Bulk selection buttons
    $("btn-select-visible")?.addEventListener("click", () => {
      getFilteredRecords().forEach((r) => state.selectedRecordIds.add(r.id));
      renderTeacherDashboard();
    });
    $("btn-select-lgl")?.addEventListener("click", () => {
      state.selectedRecordIds.clear();
      state.allRecords.filter((r) => r.proseId === "liuguolun").forEach((r) => state.selectedRecordIds.add(r.id));
      state.exportOptions.prose = "liuguolun";
      state.exportOptions.scope = "selected";
      renderTeacherDashboard();
      showToast(`已勾選全部《六國論》紀錄（${state.selectedRecordIds.size} 筆）`, "info");
    });
    $("btn-select-xyy")?.addEventListener("click", () => {
      state.selectedRecordIds.clear();
      state.allRecords.filter((r) => r.proseId === "xiaoyaoyou").forEach((r) => state.selectedRecordIds.add(r.id));
      state.exportOptions.prose = "xiaoyaoyou";
      state.exportOptions.scope = "selected";
      renderTeacherDashboard();
      showToast(`已勾選全部《逍遙遊（節錄）》紀錄（${state.selectedRecordIds.size} 筆）`, "info");
    });
    $("btn-select-completed")?.addEventListener("click", () => {
      state.selectedRecordIds.clear();
      getFilteredRecords().filter((r) => r.completed).forEach((r) => state.selectedRecordIds.add(r.id));
      state.exportOptions.scope = "selected";
      renderTeacherDashboard();
      showToast(`已勾選全部已完成同學紀錄（${state.selectedRecordIds.size} 筆）`, "info");
    });
    $("btn-clear-selection")?.addEventListener("click", () => {
      state.selectedRecordIds.clear();
      renderTeacherDashboard();
    });

    // Export hub controls
    $("export-prose-select")?.addEventListener("change", (e) => {
      state.exportOptions.prose = e.target.value;
      renderExportPreview();
    });
    $("export-scope-select")?.addEventListener("change", (e) => {
      state.exportOptions.scope = e.target.value;
      renderExportPreview();
    });

    $("btn-export-xlsx")?.addEventListener("click", () => runExport("xlsx"));
    $("btn-export-gradebook")?.addEventListener("click", () => runExport("gradebook"));
    $("btn-export-student-best")?.addEventListener("click", () => runExport("studentBest"));
    $("btn-export-category")?.addEventListener("click", () => runExport("category"));
    $("btn-export-questions")?.addEventListener("click", () => runExport("questions"));
    $("btn-export-json")?.addEventListener("click", () => runExport("json"));

    // Import JSON
    $("import-json-input")?.addEventListener("change", handleImportJson);

    // Demo data & clear records
    $("btn-load-demo-top")?.addEventListener("click", loadDemoRecords);
    $("btn-load-demo-settings")?.addEventListener("click", loadDemoRecords);
    $("btn-clear-all-records")?.addEventListener("click", async () => {
      if (!confirm("確定要永久清除所有學生作答紀錄嗎？建議先匯出 JSON 備份。")) return;
      state.allRecords = await StorageEngine.clearAllRecords();
      state.selectedRecordIds.clear();
      renderTeacherDashboard();
      showToast("已清除所有紀錄", "info");
    });

    // Settings form
    $("teacher-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const apiBaseUrl = ($("setting-api-url")?.value || "").trim();
      const webhookUrl = ($("setting-webhook-url")?.value || "").trim();
      const newPin = ($("setting-new-pin")?.value || "").trim();
      const patch = { apiBaseUrl, webhookUrl };
      if (newPin) {
        if (newPin.length < 4) {
          showToast("新密碼最少需要 4 個字元", "error");
          return;
        }
        patch.teacherPin = newPin;
      }
      StorageEngine.saveSettings(patch);
      if ($("setting-new-pin")) $("setting-new-pin").value = "";
      state.apiStatus = await StorageEngine.checkApiHealth();
      updateApiBadge();
      state.allRecords = await StorageEngine.loadAllRecords();
      renderTeacherDashboard();
      showToast("系統設定已儲存並重新同步", "success");
    });

    $("btn-test-api")?.addEventListener("click", async () => {
      const apiBaseUrl = ($("setting-api-url")?.value || "").trim();
      StorageEngine.saveSettings({ apiBaseUrl });
      state.apiStatus = await StorageEngine.checkApiHealth();
      updateApiBadge();
      showToast(
        state.apiStatus.connected
          ? `API 連線成功：${state.apiStatus.url}`
          : "未能連線至 API，目前將自動回退至本機瀏覽器儲存",
        state.apiStatus.connected ? "success" : "error"
      );
    });

    // Modal close
    $("modal-close-btn")?.addEventListener("click", closeDetailModal);
    $("detail-modal")?.addEventListener("click", (e) => {
      if (e.target === $("detail-modal")) closeDetailModal();
    });
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-nav") === viewName);
    });
    ["game", "study", "teacher"].forEach((v) => {
      const sec = $(`view-${v}`);
      if (sec) sec.classList.toggle("hidden", v !== viewName);
    });
    if (viewName === "study") {
      renderStudyRoom();
    } else if (viewName === "teacher") {
      renderTeacherView();
    }
  }

  // ========= 篇章切換與首頁 =========
  function renderProseSwitcher() {
    const proseList = Object.values(window.PROSE_META || {});
    document.querySelectorAll("[data-prose-wrap]").forEach((wrap) => {
      wrap.classList.toggle("hidden", proseList.length <= 1);
    });
    document.querySelectorAll("[data-prose-switch]").forEach((container) => {
      container.innerHTML = proseList.map((meta) => {
        const active = meta.id === state.activeProse;
        const count = Object.values(window.QUESTION_BANK[meta.id] || {}).reduce((s, arr) => s + arr.length, 0);
        return `
          <button type="button" class="prose-pill ${active ? "active" : ""}" data-select-prose="${meta.id}">
            <span class="prose-pill-title">《${escapeHtml(meta.title)}》</span>
            <span class="prose-pill-meta">${escapeHtml(meta.author)} · ${count} 題</span>
          </button>
        `;
      }).join("");

      container.querySelectorAll("[data-select-prose]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeProse = btn.getAttribute("data-select-prose");
          state.activeGlossaryWord = null;
          state.glossarySearch = "";
          if ($("glossary-search")) $("glossary-search").value = "";
          renderProseSwitcher();
          renderHeroAndCards();
          renderStudyRoom();
        });
      });
    });
  }

  function renderHeroAndCards() {
    const meta = window.PROSE_META[state.activeProse];
    if (!meta) return;
    if ($("hero-tag")) $("hero-tag").textContent = meta.tag;
    if ($("hero-title")) $("hero-title").textContent = `${meta.fullTitle}：${meta.heroTitle}`;
    if ($("hero-desc")) $("hero-desc").textContent = meta.heroDesc;
    if ($("hero-quote")) $("hero-quote").textContent = meta.heroQuote;
    if ($("hero-quote-author")) $("hero-quote-author").textContent = meta.heroQuoteAuthor;
    if ($("diff-section-title")) $("diff-section-title").textContent = `步驟二：選擇《${meta.title}》挑戰難度`;
    if ($("btn-start-quiz")) $("btn-start-quiz").textContent = `開始《${meta.title}》挑戰`;

    document.querySelectorAll("[data-diff]").forEach((card) => {
      const id = card.getAttribute("data-diff");
      const count = (window.QUESTION_BANK[state.activeProse]?.[id] || []).length;
      card.classList.toggle("selected", id === state.selectedDifficulty);
      const countEl = card.querySelector("[data-diff-count]");
      if (countEl) countEl.textContent = `${count} 題`;
    });
  }

  function showGameScreen(screen) {
    ["setup", "play", "result"].forEach((s) => {
      const el = $(`game-screen-${s}`);
      if (el) el.classList.toggle("hidden", s !== screen);
    });
  }

  // ========= 遊戲主邏輯 =========
  function startQuiz() {
    const year = ($("stu-year")?.value || "").trim();
    const className = ($("stu-class")?.value || "").trim().toUpperCase();
    const studentNo = ($("stu-no")?.value || "").trim();
    if (!year || !className || !studentNo) {
      showToast("請完整填寫年份、班別及學號再開始挑戰", "error");
      return;
    }
    if (!/^\d{4}$/.test(year)) {
      showToast("請輸入 4 位數字年份（例如：2025、2026）", "error");
      return;
    }
    StorageEngine.saveStudentProfile({ year, className, studentNo });

    const diffCfg = DIFFICULTIES[state.selectedDifficulty];
    const bank = window.QUESTION_BANK[state.activeProse]?.[state.selectedDifficulty] || [];
    if (!bank.length) {
      showToast("此難度暫無題目", "error");
      return;
    }

    // 依類別均衡洗牌，但保持選項順序乾淨
    const questions = [...bank].sort(() => Math.random() - 0.5);

    state.session = {
      proseId: state.activeProse,
      proseTitle: window.PROSE_META[state.activeProse].title,
      difficulty: state.selectedDifficulty,
      diffCfg,
      student: { year, className, studentNo },
      questions,
      currentIndex: 0,
      score: 0,
      streak: 0,
      maxStreak: 0,
      hearts: diffCfg.energyMode ? diffCfg.initialHearts : null,
      hintsLeft: diffCfg.maxHints,
      hintsUsed: 0,
      hintUsedOnCurrent: false,
      answeredCurrent: false,
      questionStartMs: Date.now(),
      timeLeft: diffCfg.timeLimit,
      answers: [],
      finished: false
    };

    showGameScreen("play");
    renderCurrentQuestion();
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function renderCurrentQuestion() {
    stopTimer();
    const sess = state.session;
    if (!sess) return;
    const q = sess.questions[sess.currentIndex];
    sess.answeredCurrent = false;
    sess.hintUsedOnCurrent = false;
    sess.questionStartMs = Date.now();
    sess.timeLeft = sess.diffCfg.timeLimit;

    // HUD
    $("hud-prose-diff").textContent = `《${sess.proseTitle}》· ${sess.diffCfg.name}`;
    $("hud-student").textContent = `${sess.student.year} · ${sess.student.className}（${sess.student.studentNo}號）`;
    $("hud-progress").textContent = `第 ${sess.currentIndex + 1} / ${sess.questions.length} 題`;
    $("hud-progress-bar").style.width = `${((sess.currentIndex) / sess.questions.length) * 100}%`;
    $("hud-score").textContent = sess.score;
    $("hud-streak").textContent = `${sess.streak} 連擊`;

    // Hearts HUD
    const heartsWrap = $("hud-hearts-wrap");
    if (sess.diffCfg.energyMode) {
      heartsWrap.classList.remove("hidden");
      $("hud-hearts").textContent = "♥".repeat(sess.hearts) + "♡".repeat(Math.max(0, sess.diffCfg.initialHearts - sess.hearts));
    } else {
      heartsWrap.classList.add("hidden");
    }

    // Timer HUD
    const timerWrap = $("hud-timer-wrap");
    if (sess.diffCfg.timeLimit > 0) {
      timerWrap.classList.remove("hidden");
      updateTimerDisplay();
      state.timerId = setInterval(() => {
        sess.timeLeft -= 1;
        updateTimerDisplay();
        if (sess.timeLeft <= 0) {
          stopTimer();
          submitAnswer(-1); // timeout
        }
      }, 1000);
    } else {
      timerWrap.classList.add("hidden");
    }

    // Hint button
    const btnHint = $("btn-hint");
    const hintText = sess.hintsLeft === Infinity ? "錦囊提示（無限）" : `錦囊提示（餘 ${sess.hintsLeft} 次）`;
    btnHint.textContent = hintText;
    btnHint.disabled = sess.hintsLeft <= 0;
    $("quiz-hint-box").classList.add("hidden");
    $("quiz-hint-box").textContent = "";

    // Question & options
    $("quiz-category-badge").textContent = q.category;
    $("quiz-question-text").textContent = q.question;

    const letters = ["A", "B", "C", "D"];
    const optList = $("quiz-options");
    optList.innerHTML = q.options.map((opt, idx) => `
      <button type="button" class="option-btn" data-opt-idx="${idx}">
        <span class="opt-letter">${letters[idx]}</span>
        <span class="opt-text">${escapeHtml(opt)}</span>
      </button>
    `).join("");

    optList.querySelectorAll("[data-opt-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        submitAnswer(parseInt(btn.getAttribute("data-opt-idx"), 10));
      });
    });

    $("quiz-feedback").classList.add("hidden");
    $("btn-next-q").classList.add("hidden");
  }

  function updateTimerDisplay() {
    const sess = state.session;
    if (!sess) return;
    const el = $("hud-timer");
    el.textContent = `${sess.timeLeft}s`;
    el.classList.toggle("timer-danger", sess.timeLeft <= 7);
  }

  function useHint() {
    const sess = state.session;
    if (!sess || sess.answeredCurrent || sess.hintUsedOnCurrent || sess.hintsLeft <= 0) return;
    const q = sess.questions[sess.currentIndex];
    sess.hintUsedOnCurrent = true;
    sess.hintsUsed += 1;
    if (sess.hintsLeft !== Infinity) sess.hintsLeft -= 1;
    $("btn-hint").disabled = true;
    $("btn-hint").textContent = sess.hintsLeft === Infinity ? "已展開錦囊" : `錦囊提示（餘 ${sess.hintsLeft} 次）`;
    const box = $("quiz-hint-box");
    box.textContent = `錦囊提示：${q.hint}`;
    box.classList.remove("hidden");
  }

  function submitAnswer(selectedIdx) {
    const sess = state.session;
    if (!sess || sess.answeredCurrent) return;
    stopTimer();
    sess.answeredCurrent = true;

    const q = sess.questions[sess.currentIndex];
    const timeSpentSec = Math.max(1, Math.round((Date.now() - sess.questionStartMs) / 1000));
    const isCorrect = selectedIdx === q.answer;
    let gained = 0;
    let bonusLabel = "";
    let heartNotice = "";

    if (isCorrect) {
      sess.streak += 1;
      if (sess.streak > sess.maxStreak) sess.maxStreak = sess.streak;
      let mult = 1;
      if (sess.diffCfg.streakBonus) {
        if (sess.streak >= 3) { mult = 1.4; bonusLabel = "（3+ 連擊 +40%）"; }
        else if (sess.streak === 2) { mult = 1.2; bonusLabel = "（2 連擊 +20%）"; }
      }
      gained = Math.round(100 * mult);
      sess.score += gained;
      if (sess.diffCfg.energyMode && sess.streak > 0 && sess.streak % 3 === 0 && sess.hearts < sess.diffCfg.initialHearts) {
        sess.hearts += 1;
        heartNotice = " 達成 3 連擊，回復 1 顆文心能量！";
      }
    } else {
      sess.streak = 0;
      if (sess.diffCfg.energyMode) {
        sess.hearts = Math.max(0, sess.hearts - 1);
        heartNotice = ` 扣除 1 顆文心能量（餘 ${sess.hearts} 顆）。`;
      }
    }

    sess.answers.push({
      questionId: q.id,
      category: q.category,
      question: q.question,
      selectedIndex: selectedIdx,
      selectedText: selectedIdx >= 0 ? q.options[selectedIdx] : "逾時未答",
      correctIndex: q.answer,
      correctText: q.options[q.answer],
      isCorrect,
      timeSpentSec,
      usedHint: sess.hintUsedOnCurrent
    });

    // Update option styles
    document.querySelectorAll("#quiz-options .option-btn").forEach((btn) => {
      const idx = parseInt(btn.getAttribute("data-opt-idx"), 10);
      btn.disabled = true;
      if (idx === q.answer) btn.classList.add("opt-correct");
      else if (idx === selectedIdx) btn.classList.add("opt-wrong");
    });

    $("hud-score").textContent = sess.score;
    $("hud-streak").textContent = `${sess.streak} 連擊`;
    if (sess.diffCfg.energyMode) {
      $("hud-hearts").textContent = "♥".repeat(sess.hearts) + "♡".repeat(Math.max(0, sess.diffCfg.initialHearts - sess.hearts));
    }

    const fb = $("quiz-feedback");
    fb.className = `feedback-box ${isCorrect ? "fb-correct" : "fb-wrong"}`;
    const statusLine = isCorrect
      ? `答對了！+${gained} 分 ${bonusLabel}${heartNotice}`
      : `${selectedIdx === -1 ? "時間到！" : "答錯了。"}正確答案為「${q.options[q.answer]}」。${heartNotice}`;
    fb.innerHTML = `
      <div class="fb-title">${escapeHtml(statusLine)}</div>
      <div class="fb-exp">${escapeHtml(q.explanation)}</div>
    `;
    fb.classList.remove("hidden");

    const nextBtn = $("btn-next-q");
    const outOfHearts = sess.diffCfg.energyMode && sess.hearts <= 0;
    const isLast = sess.currentIndex >= sess.questions.length - 1;
    nextBtn.textContent = outOfHearts ? "文心耗盡 · 查看結算" : (isLast ? "完成作答 · 查看成績" : "下一題 →");
    nextBtn.classList.remove("hidden");
  }

  function nextQuestion() {
    const sess = state.session;
    if (!sess) return;
    if (sess.diffCfg.energyMode && sess.hearts <= 0) {
      finishQuiz(false, "文心能量歸零（提前結算）");
      return;
    }
    if (sess.currentIndex >= sess.questions.length - 1) {
      finishQuiz(true, "已完成");
      return;
    }
    sess.currentIndex += 1;
    renderCurrentQuestion();
  }

  async function finishQuiz(completed, endReason) {
    stopTimer();
    const sess = state.session;
    if (!sess || sess.finished) return;
    sess.finished = true;

    const totalQuestions = sess.questions.length;
    const correctCount = sess.answers.filter((a) => a.isCorrect).length;
    const accuracy = Math.round((correctCount / totalQuestions) * 1000) / 10;
    const totalTimeSec = sess.answers.reduce((s, a) => s + a.timeSpentSec, 0);

    const categoryStats = {};
    window.CATEGORIES.forEach((c) => (categoryStats[c] = { correct: 0, total: 0 }));
    sess.answers.forEach((a) => {
      if (!categoryStats[a.category]) categoryStats[a.category] = { correct: 0, total: 0 };
      categoryStats[a.category].total += 1;
      if (a.isCorrect) categoryStats[a.category].correct += 1;
    });

    const record = {
      proseId: sess.proseId,
      proseTitle: sess.proseTitle,
      year: sess.student.year,
      className: sess.student.className,
      studentNo: sess.student.studentNo,
      difficulty: sess.difficulty,
      difficultyLabel: sess.diffCfg.name,
      completed,
      endReason,
      score: sess.score,
      maxScore: sess.diffCfg.streakBonus ? Math.round(totalQuestions * 130) : totalQuestions * 100,
      correctCount,
      totalQuestions,
      answeredCount: sess.answers.length,
      accuracy,
      maxStreak: sess.maxStreak,
      hintsUsed: sess.hintsUsed,
      totalTimeSec,
      categoryStats,
      answers: sess.answers,
      timestamp: new Date().toISOString()
    };

    const { record: savedRec, status } = await StorageEngine.saveRecord(record);
    state.allRecords = await StorageEngine.loadAllRecords();

    // Render result screen
    showGameScreen("result");
    $("res-title").textContent = completed ? `恭喜完成《${savedRec.proseTitle}》挑戰！` : `《${savedRec.proseTitle}》提前結算`;
    $("res-subtitle").textContent = `${savedRec.year} · ${savedRec.className}（${savedRec.studentNo}號） · ${savedRec.difficultyLabel} · ${savedRec.endReason}`;
    $("res-score").textContent = savedRec.score;
    $("res-accuracy").textContent = `${savedRec.accuracy}%`;
    $("res-correct").textContent = `${savedRec.correctCount} / ${savedRec.totalQuestions}`;
    $("res-time").textContent = `${savedRec.totalTimeSec} 秒`;

    const syncMsg = status.apiSynced
      ? "成績已自動同步至伺服器後台，老師可直接查閱。"
      : (status.webhookSent ? "成績已傳送至雲端 Webhook 並保存於本機。" : "成績已即時寫入本機後台紀錄，老師可於教師後台查閱及匯出。");
    $("res-sync-status").textContent = syncMsg;

    // Category breakdown
    $("res-categories").innerHTML = window.CATEGORIES.map((cat) => {
      const s = savedRec.categoryStats[cat] || { correct: 0, total: 0 };
      const pct = s.total ? Math.round((s.correct / s.total) * 100) : 0;
      return `
        <div class="cat-bar-row">
          <div class="cat-bar-head">
            <span>${escapeHtml(cat)}</span>
            <strong>${pct}%（${s.correct}/${s.total}）</strong>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("");

    // Answer review list
    $("res-answers-list").innerHTML = savedRec.answers.map((a, i) => `
      <div class="review-item ${a.isCorrect ? "rev-ok" : "rev-bad"}">
        <div class="rev-top">
          <span class="badge">${i + 1}. ${escapeHtml(a.category)}</span>
          <span class="rev-mark">${a.isCorrect ? "✓ 正確" : "✕ 錯誤"} · ${a.timeSpentSec}s</span>
        </div>
        <div class="rev-q">${escapeHtml(a.question)}</div>
        <div class="rev-meta">你的作答：<strong>${escapeHtml(a.selectedText)}</strong>${a.isCorrect ? "" : ` ｜ 正確答案：<strong>${escapeHtml(a.correctText)}</strong>`}</div>
      </div>
    `).join("");
  }

  // ========= 課文研習室 =========
  function renderStudyRoom() {
    const data = window.STUDY_DATA[state.activeProse];
    const meta = window.PROSE_META[state.activeProse];
    if (!data || !meta) return;

    if ($("study-heading")) $("study-heading").textContent = `${meta.fullTitle} 互動研習室`;

    document.querySelectorAll("[data-study-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-study-tab") === state.studyTab);
    });

    ["text", "structure", "techniques", "dse"].forEach((t) => {
      const panel = $(`study-panel-${t}`);
      if (panel) panel.classList.toggle("hidden", t !== state.studyTab);
    });

    // Panel 1: Text + Clickable single-character glossary
    const paraContainer = $("study-paragraphs");
    if (paraContainer) {
      paraContainer.innerHTML = data.paragraphs.map((p) => {
        const interactiveText = escapeHtml(p.text).replace(/\{([^}]+)\}/g, (_, word) => {
          const isSel = state.activeGlossaryWord === word;
          return `<button type="button" class="gloss-token ${isSel ? "active" : ""}" data-gloss-word="${word}">${word}</button>`;
        });
        return `
          <article class="para-card">
            <div class="para-label">${escapeHtml(p.num)}</div>
            <p class="para-classical">${interactiveText}</p>
            <p class="para-trans"><strong>語譯：</strong>${escapeHtml(p.translation)}</p>
          </article>
        `;
      }).join("");

      paraContainer.querySelectorAll("[data-gloss-word]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeGlossaryWord = btn.getAttribute("data-gloss-word");
          renderStudyRoom();
        });
      });
    }
    renderStudyGlossaryList();

    // Panel 2: Structure
    if ($("study-structure-list")) {
      $("study-structure-list").innerHTML = data.structure.map((s) => `
        <div class="info-card">
          <h4>${escapeHtml(s.part)}</h4>
          <p>${escapeHtml(s.points)}</p>
        </div>
      `).join("");
    }

    // Panel 3: Techniques
    if ($("study-techniques-list")) {
      $("study-techniques-list").innerHTML = data.techniques.map((t) => `
        <div class="info-card">
          <h4>${escapeHtml(t.name)}</h4>
          <div class="info-quote">例句：${escapeHtml(t.example)}</div>
          <p><strong>表達效果：</strong>${escapeHtml(t.effect)}</p>
        </div>
      `).join("");
    }

    // Panel 4: DSE Tips
    if ($("study-dse-list")) {
      $("study-dse-list").innerHTML = data.dseTips.map((d) => `
        <div class="info-card">
          <h4>${escapeHtml(d.title)}</h4>
          <p>${escapeHtml(d.detail)}</p>
        </div>
      `).join("");
    }
  }

  function renderStudyGlossaryList() {
    const data = window.STUDY_DATA[state.activeProse];
    if (!data) return;
    const focusBox = $("glossary-focus");
    const listBox = $("glossary-list");

    const selectedEntry = data.glossary.find((g) => g.word === state.activeGlossaryWord);
    if (focusBox) {
      if (selectedEntry) {
        focusBox.innerHTML = `
          <div class="gloss-focus-word">${escapeHtml(selectedEntry.word)}</div>
          <div class="gloss-focus-meaning">${escapeHtml(selectedEntry.meaning)}</div>
        `;
      } else {
        focusBox.innerHTML = `<div class="muted-text">點擊左側課文中有底線標記的<strong>單字</strong>，即可在此即時查看釋義。</div>`;
      }
    }

    if (listBox) {
      const q = state.glossarySearch.toLowerCase();
      const filtered = data.glossary.filter((g) => !q || g.word.includes(q) || g.meaning.toLowerCase().includes(q));
      listBox.innerHTML = filtered.length
        ? filtered.map((g) => `
            <button type="button" class="gloss-item ${g.word === state.activeGlossaryWord ? "active" : ""}" data-gloss-item="${escapeHtml(g.word)}">
              <span class="gloss-char">${escapeHtml(g.word)}</span>
              <span class="gloss-def">${escapeHtml(g.meaning)}</span>
            </button>
          `).join("")
        : `<div class="muted-text" style="padding:12px;">找不到符合「${escapeHtml(state.glossarySearch)}」的單字。</div>`;

      listBox.querySelectorAll("[data-gloss-item]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeGlossaryWord = btn.getAttribute("data-gloss-item");
          renderStudyRoom();
        });
      });
    }
  }

  // ========= 教師後台 =========
  function renderTeacherView() {
    $("teacher-lock-screen")?.classList.toggle("hidden", state.teacherUnlocked);
    $("teacher-dashboard")?.classList.toggle("hidden", !state.teacherUnlocked);
    if (state.teacherUnlocked) {
      renderTeacherDashboard();
    } else {
      setTimeout(() => $("teacher-pin-input")?.focus(), 50);
    }
  }

  async function tryUnlockTeacher() {
    const input = $("teacher-pin-input");
    const errEl = $("teacher-login-error");
    const entered = (input?.value || "").trim();
    const expected = StorageEngine.getSettings().teacherPin || "331800";

    if (entered === expected) {
      state.teacherUnlocked = true;
      state.teacherFailCount = 0;
      if (input) input.value = "";
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }
      state.allRecords = await StorageEngine.loadAllRecords();
      renderTeacherView();
    } else {
      state.teacherFailCount += 1;
      if (errEl) {
        errEl.textContent = state.teacherFailCount > 3
          ? "密碼不正確，請重試。（Hint: Six numbers of my love）"
          : "密碼不正確，請重試。";
        errEl.classList.remove("hidden");
      }
      if (input) {
        input.value = "";
        input.focus();
      }
    }
  }

  function getFilteredRecords() {
    const f = state.filters;
    return state.allRecords.filter((r) => {
      if (f.prose !== "all" && r.proseId !== f.prose) return false;
      if (f.year !== "all" && String(r.year) !== String(f.year)) return false;
      if (f.difficulty !== "all" && r.difficulty !== f.difficulty) return false;
      if (f.className !== "all" && r.className !== f.className) return false;
      if (f.status === "completed" && !r.completed) return false;
      if (f.status === "incomplete" && r.completed) return false;
      if (f.keyword) {
        const hay = `${r.year} ${r.className} ${r.studentNo} ${r.proseTitle}`.toLowerCase();
        if (!hay.includes(f.keyword)) return false;
      }
      return true;
    });
  }

  function renderTeacherDashboard() {
    const records = state.allRecords;
    const filtered = getFilteredRecords();

    // Update sub-tab active states
    document.querySelectorAll("[data-teacher-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-teacher-tab") === state.teacherSubTab);
    });
    ["students", "records", "analytics", "export", "settings"].forEach((t) => {
      $(`teacher-panel-${t}`)?.classList.toggle("hidden", t !== state.teacherSubTab);
    });

    // Empty banner
    $("empty-records-banner")?.classList.toggle("hidden", records.length > 0);

    // Populate year dropdown dynamically
    const yearSel = $("filter-year");
    if (yearSel) {
      const years = Array.from(new Set(records.map((r) => String(r.year || "")).filter(Boolean))).sort().reverse();
      const prevY = state.filters.year;
      yearSel.innerHTML = `<option value="all">全部年份</option>` + years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)} 年</option>`).join("");
      yearSel.value = years.includes(prevY) ? prevY : "all";
    }

    // Populate class dropdown dynamically
    const classSel = $("filter-class");
    if (classSel) {
      const classes = Array.from(new Set(records.map((r) => r.className).filter(Boolean))).sort();
      const prev = state.filters.className;
      classSel.innerHTML = `<option value="all">全部班別</option>` + classes.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
      classSel.value = classes.includes(prev) ? prev : "all";
    }

    // KPI summary (based on filtered)
    const studentsSummary = StorageEngine.summarizeByStudent(filtered);
    const completedRecords = filtered.filter((r) => r.completed);
    const avgScore = filtered.length ? Math.round(filtered.reduce((s, r) => s + r.score, 0) / filtered.length) : 0;
    const avgAcc = filtered.length ? Math.round((filtered.reduce((s, r) => s + r.accuracy, 0) / filtered.length) * 10) / 10 : 0;
    const completionRate = filtered.length ? Math.round((completedRecords.length / filtered.length) * 100) : 0;

    $("kpi-total-students").textContent = studentsSummary.length;
    $("kpi-total-attempts").textContent = `${filtered.length} 次（已完成 ${completedRecords.length}）`;
    $("kpi-avg-score").textContent = avgScore;
    $("kpi-avg-acc").textContent = `${avgAcc}%`;
    $("kpi-completion-rate").textContent = `${completionRate}%`;

    // Selection counter badge
    const selCount = Array.from(state.selectedRecordIds).filter((id) => records.some((r) => r.id === id)).length;
    if ($("selected-count-badge")) $("selected-count-badge").textContent = `已勾選 ${selCount} 筆`;

    renderStudentSummaryTable(studentsSummary);
    renderRecordsTable(filtered);
    renderAnalytics(filtered);
    renderExportPreview();
    renderSettingsForm();
  }

  function renderStudentSummaryTable(students) {
    const tbody = $("student-summary-tbody");
    if (!tbody) return;
    if (!students.length) {
      tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">目前未有符合條件的學生分數紀錄。</td></tr>`;
      return;
    }
    tbody.innerHTML = students.map((s) => {
      const e = s.bestByDiff.easy;
      const m = s.bestByDiff.medium;
      const h = s.bestByDiff.hard;
      const fmt = (item) => item
        ? `<span class="prose-score-chip">${item.score} 分 (${item.accuracy}%)</span>`
        : `<span class="muted-text">未作答</span>`;
      return `
        <tr>
          <td><strong>${escapeHtml(s.year)}</strong></td>
          <td><strong>${escapeHtml(s.className)}</strong></td>
          <td><strong>${escapeHtml(s.studentNo)}</strong></td>
          <td>${s.completedAttempts} / ${s.attempts}</td>
          <td class="score-cell">${s.bestScore}</td>
          <td>${s.avgAccuracy}%</td>
          <td>${fmt(e)}</td>
          <td>${fmt(m)}</td>
          <td>${fmt(h)}</td>
          <td>
            <button type="button" class="btn-sm" data-inspect-student="${escapeHtml(s.year + " " + s.className + " " + s.studentNo)}">查看紀錄</button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-inspect-student]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-inspect-student");
        state.filters.keyword = name.toLowerCase();
        if ($("filter-keyword")) $("filter-keyword").value = name;
        state.teacherSubTab = "records";
        renderTeacherDashboard();
      });
    });
  }

  function renderRecordsTable(filtered) {
    const tbody = $("records-tbody");
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="11" class="empty-cell">暫無符合篩選條件的作答紀錄。</td></tr>`;
      return;
    }
    tbody.innerHTML = filtered.map((r) => {
      const checked = state.selectedRecordIds.has(r.id);
      return `
        <tr class="${checked ? "row-selected" : ""}">
          <td><input type="checkbox" class="rec-checkbox" data-rec-id="${escapeHtml(r.id)}" ${checked ? "checked" : ""} /></td>
          <td><strong>${escapeHtml(r.year)}</strong></td>
          <td>${escapeHtml(r.className)}</td>
          <td><strong>${escapeHtml(r.studentNo)}</strong></td>
          <td><span class="badge prose-badge-${r.proseId}">《${escapeHtml(r.proseTitle)}》</span></td>
          <td>${escapeHtml(r.difficultyLabel)}</td>
          <td><span class="status-tag ${r.completed ? "tag-done" : "tag-early"}">${r.completed ? "已完成" : "提前結算"}</span></td>
          <td class="score-cell">${r.score}</td>
          <td>${r.correctCount}/${r.totalQuestions} (${r.accuracy}%)</td>
          <td class="time-cell">${escapeHtml(StorageEngine.formatDateTime(r.timestamp))}</td>
          <td class="action-cell">
            <button type="button" class="btn-sm" data-view-detail="${escapeHtml(r.id)}">明細</button>
            <button type="button" class="btn-sm btn-danger-ghost" data-del-rec="${escapeHtml(r.id)}">刪除</button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".rec-checkbox").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.getAttribute("data-rec-id");
        if (cb.checked) state.selectedRecordIds.add(id);
        else state.selectedRecordIds.delete(id);
        renderTeacherDashboard();
      });
    });

    tbody.querySelectorAll("[data-view-detail]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = state.allRecords.find((r) => r.id === btn.getAttribute("data-view-detail"));
        if (rec) openDetailModal(rec);
      });
    });

    tbody.querySelectorAll("[data-del-rec]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-rec");
        if (!confirm("確定刪除此筆學生紀錄？")) return;
        state.selectedRecordIds.delete(id);
        state.allRecords = await StorageEngine.deleteRecordById(id);
        renderTeacherDashboard();
        showToast("已刪除紀錄", "info");
      });
    });
  }

  function renderAnalytics(filtered) {
    // 1) Category error rate
    const catBox = $("analytics-categories");
    if (catBox) {
      const totals = {};
      window.CATEGORIES.forEach((c) => (totals[c] = { correct: 0, total: 0 }));
      filtered.forEach((r) => {
        window.CATEGORIES.forEach((c) => {
          const s = r.categoryStats && r.categoryStats[c];
          if (s) {
            totals[c].correct += s.correct || 0;
            totals[c].total += s.total || 0;
          }
        });
      });

      catBox.innerHTML = window.CATEGORIES.map((c) => {
        const { correct, total } = totals[c];
        const errRate = total ? Math.round(((total - correct) / total) * 100) : 0;
        const accRate = total ? 100 - errRate : 0;
        return `
          <div class="cat-bar-row">
            <div class="cat-bar-head">
              <span>${escapeHtml(c)}</span>
              <span>正確率 <strong>${accRate}%</strong> · 錯誤率 <strong class="text-danger">${errRate}%</strong>（共 ${total} 題次）</span>
            </div>
            <div class="bar-track"><div class="bar-fill bar-danger" style="width:${errRate}%"></div></div>
          </div>
        `;
      }).join("");
    }

    // 2) Prose & Difficulty breakdown
    const proseBox = $("analytics-prose-diff");
    if (proseBox) {
      const rows = [];
      Object.values(window.PROSE_META).forEach((m) => {
        ["easy", "medium", "hard"].forEach((d) => {
          const sub = filtered.filter((r) => r.proseId === m.id && r.difficulty === d);
          if (!sub.length) return;
          const avg = Math.round(sub.reduce((s, r) => s + r.score, 0) / sub.length);
          const acc = Math.round((sub.reduce((s, r) => s + r.accuracy, 0) / sub.length) * 10) / 10;
          rows.push(`
            <div class="stat-line">
              <span>《${escapeHtml(m.title)}》· ${escapeHtml(DIFFICULTIES[d].name)}</span>
              <strong>${sub.length} 次｜均分 ${avg}｜正確率 ${acc}%</strong>
            </div>
          `);
        });
      });
      proseBox.innerHTML = rows.length ? rows.join("") : `<div class="muted-text">暫無足夠數據。</div>`;
    }

    // 3) Top 5 wrong questions
    const topBox = $("analytics-top-wrong");
    if (topBox) {
      const qMap = new Map();
      filtered.forEach((r) => {
        (r.answers || []).forEach((a) => {
          const key = a.questionId || a.question;
          if (!qMap.has(key)) {
            qMap.set(key, {
              proseTitle: r.proseTitle,
              category: a.category,
              question: a.question,
              correctText: a.correctText,
              wrong: 0,
              total: 0
            });
          }
          const item = qMap.get(key);
          item.total += 1;
          if (!a.isCorrect) item.wrong += 1;
        });
      });
      const top5 = Array.from(qMap.values())
        .filter((x) => x.wrong > 0)
        .sort((a, b) => (b.wrong / b.total) - (a.wrong / a.total) || b.wrong - a.wrong)
        .slice(0, 5);

      topBox.innerHTML = top5.length
        ? top5.map((q, idx) => {
            const rate = Math.round((q.wrong / q.total) * 100);
            return `
              <div class="wrong-card">
                <div class="wrong-head">
                  <span class="badge">#${idx + 1} 《${escapeHtml(q.proseTitle)}》· ${escapeHtml(q.category)}</span>
                  <strong class="text-danger">錯誤率 ${rate}%（${q.wrong}/${q.total}）</strong>
                </div>
                <div class="wrong-q">${escapeHtml(q.question)}</div>
                <div class="muted-text">正確答案：${escapeHtml(q.correctText)}</div>
              </div>
            `;
          }).join("")
        : `<div class="muted-text">暫無錯題紀錄。</div>`;
    }
  }

  // ========= 擴充 Excel 匯出範圍計算與執行 =========
  function getExportDataset() {
    const proseChoice = state.exportOptions.prose;   // liuguolun | xiaoyaoyou | all
    const scopeChoice = state.exportOptions.scope;   // selected | filtered | completed

    let baseList = [];
    let scopeLabel = "";

    if (scopeChoice === "selected") {
      baseList = state.allRecords.filter((r) => state.selectedRecordIds.has(r.id));
      scopeLabel = "已勾選學生";
    } else if (scopeChoice === "completed") {
      baseList = state.allRecords.filter((r) => r.completed);
      scopeLabel = "全部已完成";
    } else {
      baseList = getFilteredRecords();
      scopeLabel = "目前篩選";
    }

    // 嚴格套用「指定篇章」限定（確保只匯出指定篇章成績）
    const finalRecords = proseChoice === "all"
      ? baseList
      : baseList.filter((r) => r.proseId === proseChoice);

    return { records: finalRecords, proseFilter: proseChoice, scopeLabel };
  }

  function renderExportPreview() {
    if ($("export-prose-select")) $("export-prose-select").value = state.exportOptions.prose;
    if ($("export-scope-select")) $("export-scope-select").value = state.exportOptions.scope;

    const { records, proseFilter, scopeLabel } = getExportDataset();
    const stuCount = StorageEngine.summarizeByStudent(records).length;
    const proseLabel = proseFilter === "all" ? "全部篇章" : `只限《${window.PROSE_META[proseFilter]?.title}》`;

    const box = $("export-preview-summary");
    if (box) {
      box.innerHTML = records.length
        ? `即將匯出：<strong>${escapeHtml(proseLabel)}</strong> ｜ 範圍：<strong>${escapeHtml(scopeLabel)}</strong> ｜ 共 <strong>${records.length}</strong> 筆成績（涵蓋 <strong>${stuCount}</strong> 位同學）`
        : `<span class="text-danger">目前條件（${escapeHtml(proseLabel)} × ${escapeHtml(scopeLabel)}）符合筆數為 0。請先到「全部作答明細」勾選該篇章的學生，或改選「全部已完成／目前篩選」。</span>`;
    }
  }

  function runExport(format) {
    const { records, proseFilter, scopeLabel } = getExportDataset();
    if (!records.length) {
      showToast("沒有符合條件的紀錄可匯出！請檢查篇章與勾選範圍。", "error");
      return;
    }
    let filename = "";
    if (format === "xlsx") filename = StorageEngine.exportMultiSheetExcel(records, proseFilter, scopeLabel);
    else if (format === "gradebook") filename = StorageEngine.exportGradebookCsv(records, proseFilter, scopeLabel);
    else if (format === "studentBest") filename = StorageEngine.exportStudentBestCsv(records, proseFilter, scopeLabel);
    else if (format === "category") filename = StorageEngine.exportCategoryDiagnosisCsv(records, proseFilter, scopeLabel);
    else if (format === "questions") filename = StorageEngine.exportQuestionDetailCsv(records, proseFilter, scopeLabel);
    else if (format === "json") filename = StorageEngine.exportJsonBackup(records, proseFilter, scopeLabel);

    showToast(`已匯出：${filename}`, "success");
  }

  async function handleImportJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.records;
      if (!Array.isArray(arr)) throw new Error("格式不正確");
      state.allRecords = await StorageEngine.importRecords(arr);
      renderTeacherDashboard();
      showToast(`已成功匯入並合併 ${arr.length} 筆學生紀錄`, "success");
    } catch {
      showToast("匯入失敗：請確認為本系統匯出的 JSON 備份檔", "error");
    } finally {
      e.target.value = "";
    }
  }

  async function loadDemoRecords() {
    const demos = StorageEngine.generateDemoRecords();
    state.allRecords = await StorageEngine.importRecords(demos);
    renderTeacherDashboard();
    showToast("已載入 8 筆《逍遙遊（節錄）》示範學生數據（6 位同學）", "success");
  }

  function renderSettingsForm() {
    const s = StorageEngine.getSettings();
    if ($("setting-api-url") && document.activeElement !== $("setting-api-url")) {
      $("setting-api-url").value = s.apiBaseUrl || "";
    }
    if ($("setting-webhook-url") && document.activeElement !== $("setting-webhook-url")) {
      $("setting-webhook-url").value = s.webhookUrl || "";
    }
  }

  function openDetailModal(rec) {
    $("modal-title").textContent = `${rec.year} · ${rec.className}（${rec.studentNo}號） · 《${rec.proseTitle}》`;
    $("modal-meta").textContent = `${rec.difficultyLabel} ｜ ${rec.completed ? "已完成" : rec.endReason} ｜ 得分 ${rec.score} ｜ 正確率 ${rec.accuracy}%（${rec.correctCount}/${rec.totalQuestions}）｜ 總耗時 ${rec.totalTimeSec} 秒 ｜ ${StorageEngine.formatDateTime(rec.timestamp)}`;

    $("modal-cat-summary").innerHTML = window.CATEGORIES.map((c) => {
      const s = rec.categoryStats?.[c] || { correct: 0, total: 0 };
      const pct = s.total ? Math.round((s.correct / s.total) * 100) : 0;
      return `<span class="badge">${escapeHtml(c)}：${pct}% (${s.correct}/${s.total})</span>`;
    }).join("");

    $("modal-answers").innerHTML = (rec.answers || []).map((a, idx) => `
      <div class="review-item ${a.isCorrect ? "rev-ok" : "rev-bad"}">
        <div class="rev-top">
          <span class="badge">${idx + 1}. ${escapeHtml(a.category)}</span>
          <span class="rev-mark">${a.isCorrect ? "✓ 正確" : "✕ 錯誤"} · ${a.timeSpentSec}s${a.usedHint ? " · 用錦囊" : ""}</span>
        </div>
        <div class="rev-q">${escapeHtml(a.question)}</div>
        <div class="rev-meta">學生選項：<strong>${escapeHtml(a.selectedText)}</strong>${a.isCorrect ? "" : ` ｜ 正確答案：<strong>${escapeHtml(a.correctText)}</strong>`}</div>
      </div>
    `).join("");

    $("detail-modal").classList.remove("hidden");
  }

  function closeDetailModal() {
    $("detail-modal")?.classList.add("hidden");
  }

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); } else { init(); }
})();
