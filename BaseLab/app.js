const STORAGE_KEY = "baselab_state_v1";

const defaultState = {
  mastered: [],          // array of item IDs
  lastChapterId: null,
  lastCardIndex: 0,
  streak: 0,
  lastStudyDate: null,   // YYYY-MM-DD
  lastRecallDate: null,  // YYYY-MM-DD
  weakIds: []            // kalimat yang sempat lupa/salah
};

let state = loadState();
let currentChapter = null;
let cardIndex = 0;
let writingLevel = "fill";
let writingIndex = 0;
let builtTokens = [];
let availableTokens = [];

// Recall session state
let recallQueue = [];
let recallPos = 0;
let recallRemembered = 0;

// Elements
const views = {
  dialog: document.getElementById("dialogView"),  
  home: document.getElementById("homeView"),
  study: document.getElementById("studyView"),
  wordBank: document.getElementById("wordBankView"),
  recall: document.getElementById("recallView")
};

const backBtn = document.getElementById("backBtn");
const streakCount = document.getElementById("streakCount");
const chapterList = document.getElementById("chapterList");

function todayStr() {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

function diffDays(a, b) {
  if (!a || !b) return 999;
  const da = new Date(a + "T00:00:00");
  const db = new Date(b + "T00:00:00");
  return Math.round((db - da) / (1000 * 60 * 60 * 24));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...defaultState, ...JSON.parse(raw) } : { ...defaultState };
  } catch {
    return { ...defaultState };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function recordActivity() {
  const today = todayStr();
  if (state.lastStudyDate === today) return;
  const gap = diffDays(state.lastStudyDate, today);
  state.streak = gap === 1 ? state.streak + 1 : 1;
  state.lastStudyDate = today;
  saveState();
  renderHeader();
}

function renderHeader() {
  streakCount.textContent = state.streak;
}

function showView(name) {
  Object.values(views).forEach((v) => v.classList.remove("active"));
  views[name].classList.add("active");
  backBtn.classList.toggle("hidden", name === "home");
  window.scrollTo({ top: 0, behavior: "instant" });
}

// Text-to-Speech (Native-like via Web Speech API)
function speak(text) {
  if (!("speechSynthesis" in window)) {
    alert("Browser ini belum mendukung fitur suara.");
    return;
  }
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  const accent = document.getElementById("voiceAccent").value || "en-US";
  const rate = parseFloat(document.getElementById("voiceRate").value || "0.8");
  utt.lang = accent;
  utt.rate = rate;

  const voices = window.speechSynthesis.getVoices();
  const match = voices.find((v) => v.lang.toLowerCase().startsWith(accent.toLowerCase()));
  if (match) utt.voice = match;
  window.speechSynthesis.speak(utt);
}

// Render Beranda
// Dark Mode toggle (tersimpan di localStorage)
const THEME_KEY = "baselab_theme";
const themeBtn = document.getElementById("themeBtn");

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.classList.toggle("dark", isDark);
  if (themeBtn) themeBtn.textContent = isDark ? "☀️" : "🌙";
}

const savedTheme = localStorage.getItem(THEME_KEY) || "light";
applyTheme(savedTheme);

if (themeBtn) {
  themeBtn.onclick = () => {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  };
}

function animateAndGo(cardEl, callback) {
  if (cardEl) {
    cardEl.classList.remove("card-pop");
    void cardEl.offsetWidth; // reset animasi
    cardEl.classList.add("card-pop");
  }
  setTimeout(callback, 200);
}

function renderHome() {
  renderHeader();

  // Resume card
  const resumeCard = document.getElementById("resumeCard");
  if (state.lastChapterId) {
    const ch = BASELAB_CHAPTERS.find((c) => c.id === state.lastChapterId);
    if (ch) {
      resumeCard.classList.remove("hidden");
      document.getElementById("resumeTitle").textContent = ch.title;
      document.getElementById("resumeMeta").textContent =
        `Kalimat ${Math.min(state.lastCardIndex + 1, ch.items.length)} / ${ch.items.length}`;
      document.getElementById("resumeBtn").onclick = () => {
        animateAndGo(resumeCard, () => openChapter(ch.id, state.lastCardIndex));
      };
    }
  } else {
    resumeCard.classList.add("hidden");
  }

  // Mini recall banner (setiap 3 hari)
  const recallBanner = document.getElementById("recallBanner");
  const needRecall =
    state.mastered.length >= 3 && diffDays(state.lastRecallDate, todayStr()) >= 3;
  recallBanner.classList.toggle("hidden", !needRecall);

  // Chapter list
  chapterList.innerHTML = "";
  BASELAB_CHAPTERS.forEach((ch) => {
    const done = ch.items.filter((i) => state.mastered.includes(i.id)).length;
    const total = ch.items.length;
    let badgeClass = "badge-new";
    let badgeText = "Baru";
    if (done === total) {
      badgeClass = "badge-done";
      badgeText = "Selesai ✓";
    } else if (done > 0) {
      badgeClass = "badge-progress";
      badgeText = `${done}/${total}`;
    }

    const el = document.createElement("div");
    el.className = "chapter-item";
    el.innerHTML = `
      <div>
        <h3 class="handwriting">${ch.title}</h3>
        <p class="muted-small">${ch.pattern}</p>
      </div>
      <span class="badge ${badgeClass}">${badgeText}</span>
    `;
    el.onclick = () => openChapter(ch.id, 0);
    chapterList.appendChild(el);
  });
}

// Buka Bab
function openChapter(chapterId, startIdx = 0) {
  currentChapter = BASELAB_CHAPTERS.find((c) => c.id === chapterId);
  if (!currentChapter) return;
  cardIndex = Math.max(0, Math.min(startIdx, currentChapter.items.length - 1));
  writingIndex = cardIndex;

  state.lastChapterId = currentChapter.id;
  state.lastCardIndex = cardIndex;
  saveState();

  document.getElementById("studyTitle").textContent = currentChapter.title;
  document.getElementById("studyPattern").textContent = currentChapter.pattern;

  switchStudyTab("flashcard");
  renderFlashcard();
  renderChapterWords();
  renderWriting();
  showView("study");
}

function switchStudyTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.getElementById("tabFlashcard").classList.toggle("active", tabName === "flashcard");
  document.getElementById("tabWriting").classList.toggle("active", tabName === "writing");
  document.getElementById("tabWords").classList.toggle("active", tabName === "words");
  document.getElementById("tabSpeaking").classList.toggle("active", tabName === "speaking");
  if (tabName === "speaking") renderSpeaking();
}

function renderFlashcard() {
  const item = currentChapter.items[cardIndex];
  const total = currentChapter.items.length;

  document.getElementById("studyCounter").textContent = `${cardIndex + 1} / ${total}`;
  document.getElementById("cardIndexLabel").textContent = `Kalimat #${cardIndex + 1}`;
  document.getElementById("fcSentence").textContent = item.en;
  document.getElementById("fcRead").textContent = item.read;
  document.getElementById("fcMeaning").textContent = item.idn;
  document.getElementById("fcNote").textContent = item.note || "";

  // Reset blur tiap pindah kartu
  document.getElementById("fcMeaningWrap").classList.add("blurred");

  const mastered = state.mastered.includes(item.id);
  const markBtn = document.getElementById("markMasteredBtn");
  markBtn.classList.toggle("checked", mastered);
  markBtn.textContent = mastered ? "✓ Hafal" : "○ Hafal";

  document.getElementById("prevCardBtn").disabled = cardIndex === 0;
  document.getElementById("nextCardBtn").textContent =
    cardIndex === total - 1 ? "Ulang ke Awal ↺" : "Berikutnya →";

  state.lastCardIndex = cardIndex;
  saveState();
}

function renderChapterWords() {
  const box = document.getElementById("chapterWordList");
  box.innerHTML = "";
  currentChapter.items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "word-card";
    card.innerHTML = `
      <div class="w-en">${item.keyword}</div>
      <div class="w-id">${item.idn}</div>
      <div class="w-ex">🔊 ${item.en}</div>
    `;
    card.onclick = () => {
      speak(item.en);
      recordActivity();
    };
    box.appendChild(card);
  });
}

// Writing 3 Level
function cleanText(s) {
  return s.toLowerCase().replace(/[.,!?]/g, "").replace(/\s+/g, " ").trim();
}

function shuffle(arr) {
  return [...arr].sort(() => Math.random() - 0.5);
}

function renderWriting() {
  const item = currentChapter.items[writingIndex];
  document.getElementById("wrMeaning").textContent = item.idn;
  const fb = document.getElementById("wrFeedback");
  fb.classList.add("hidden");
  fb.className = "feedback hidden";

  document.getElementById("wFillArea").classList.toggle("hidden", writingLevel !== "fill");
  document.getElementById("wBuildArea").classList.toggle("hidden", writingLevel !== "build");
  document.getElementById("wFullArea").classList.toggle("hidden", writingLevel !== "full");

  if (writingLevel === "fill") {
    const regex = new RegExp(`\\b${item.keyword}\\b`, "i");
    const blanked = item.en.replace(regex, "____");
    document.getElementById("wrBlankSentence").textContent = blanked;
    document.getElementById("wrFillInput").value = "";
  } else if (writingLevel === "build") {
    const words = item.en.replace(/[.,!?]/g, "").split(" ");
    availableTokens = shuffle(words.map((w, idx) => ({ id: idx, text: w, used: false })));
    builtTokens = [];
    renderBuildArea();
  } else {
    document.getElementById("wrFullInput").value = "";
  }
}

function renderBuildArea() {
  const slots = document.getElementById("wrBuiltSlots");
  const bank = document.getElementById("wrWordBank");
  slots.innerHTML = "";
  bank.innerHTML = "";

  builtTokens.forEach((tok, idx) => {
    const btn = document.createElement("button");
    btn.className = "word-chip selected";
    btn.textContent = tok.text;
    btn.onclick = () => {
      builtTokens.splice(idx, 1);
      const orig = availableTokens.find((t) => t.id === tok.id);
      if (orig) orig.used = false;
      renderBuildArea();
    };
    slots.appendChild(btn);
  });

  availableTokens.forEach((tok) => {
    const btn = document.createElement("button");
    btn.className = "word-chip" + (tok.used ? " used" : "");
    btn.textContent = tok.text;
    btn.onclick = () => {
      tok.used = true;
      builtTokens.push(tok);
      renderBuildArea();
    };
    bank.appendChild(btn);
  });
}

function checkWriting() {
  const item = currentChapter.items[writingIndex];
  const fb = document.getElementById("wrFeedback");
  let isRight = false;

  if (writingLevel === "fill") {
    const ans = cleanText(document.getElementById("wrFillInput").value);
    isRight = ans === cleanText(item.keyword);
  } else if (writingLevel === "build") {
    const ans = cleanText(builtTokens.map((t) => t.text).join(" "));
    isRight = ans === cleanText(item.en);
  } else {
    const ans = cleanText(document.getElementById("wrFullInput").value);
    isRight = ans === cleanText(item.en);
  }

  fb.classList.remove("hidden", "ok", "err");
  if (isRight) {
    fb.classList.add("ok");
    fb.textContent = `Benar! "${item.en}"`;
    if (!state.mastered.includes(item.id)) state.mastered.push(item.id);
    state.weakIds = state.weakIds.filter((id) => id !== item.id);
    speak(item.en);
  } else {
    fb.classList.add("err");
    fb.textContent = `Belum tepat. Jawaban: "${item.en}"`;
    if (!state.weakIds.includes(item.id)) state.weakIds.push(item.id);
  }
  recordActivity();
  saveState();
}

// Word Bank View
function getAllWordBankItems() {
  const fromChapters = BASELAB_CHAPTERS.flatMap((ch, idx) =>
    ch.items.map((it) => ({
      word: it.keyword,
      cat: `Bab ${idx + 1 <= 10 ? "1–10" : "11–20"}`,
      meaning: it.idn,
      example: it.en
    }))
  );

  // Gabung dengan word bank awal & hindari duplikat kata
  const seen = new Set();
  const merged = [];
  [...BASELAB_WORDBANK, ...fromChapters].forEach((item) => {
    const key = item.word.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  });
  return merged;
}

function renderWordBank(activeCat = "Semua") {
  const allWords = getAllWordBankItems();
  const cats = ["Semua", ...new Set(allWords.map((w) => w.cat))];

  const filters = document.getElementById("wbFilters");
  filters.innerHTML = "";
  cats.forEach((c) => {
    const b = document.createElement("button");
    b.className = "pill-btn" + (c === activeCat ? " active" : "");
    b.textContent = c;
    b.onclick = () => renderWordBank(c);
    filters.appendChild(b);
  });

  const list = document.getElementById("wbList");
  list.innerHTML = "";
  allWords
    .filter((w) => activeCat === "Semua" || w.cat === activeCat)
    .forEach((w) => {
      const card = document.createElement("div");
      card.className = "word-card";
      card.innerHTML = `
        <div class="w-en">${w.word}</div>
        <div class="w-id">${w.meaning}</div>
        <div class="w-ex">🔊 ${w.example}</div>
      `;
      card.onclick = () => {
        speak(w.example);
        recordActivity();
      };
      list.appendChild(card);
    });
}

// Mini Recall
function startRecall() {
  const allItems = BASELAB_CHAPTERS.flatMap((c) => c.items);
  const weakItems = allItems.filter((i) => state.weakIds.includes(i.id));
  const pool = weakItems.length >= 3 ? [...weakItems, ...shuffle(allItems)] : shuffle(allItems);
  const unique = [];
  pool.forEach((it) => {
    if (!unique.some((u) => u.id === it.id)) unique.push(it);
  });
  recallQueue = unique.slice(0, 5);
  recallPos = 0;
  recallRemembered = 0;

  document.getElementById("recallCardArea").classList.remove("hidden");
  document.getElementById("recallDoneArea").classList.add("hidden");
  renderRecallCard();
  showView("recall");
}

function renderRecallCard() {
  const item = recallQueue[recallPos];
  document.getElementById("recallCounter").textContent = `${recallPos + 1} / ${recallQueue.length}`;
  document.getElementById("rcSentence").textContent = item.en;
  document.getElementById("rcMeaning").textContent = item.idn;
  document.getElementById("rcMeaningWrap").classList.add("blurred");
}

function answerRecall(remembered) {
  const item = recallQueue[recallPos];
  if (remembered) {
    recallRemembered++;
    state.weakIds = state.weakIds.filter((id) => id !== item.id);
    if (!state.mastered.includes(item.id)) state.mastered.push(item.id);
  } else if (!state.weakIds.includes(item.id)) {
    state.weakIds.push(item.id);
  }
  recordActivity();

  if (recallPos + 1 < recallQueue.length) {
    recallPos++;
    renderRecallCard();
  } else {
    state.lastRecallDate = todayStr();
    saveState();
    document.getElementById("recallCardArea").classList.add("hidden");
    document.getElementById("recallDoneArea").classList.remove("hidden");
    document.getElementById("recallSummary").textContent =
      `Kamu langsung ingat ${recallRemembered} dari ${recallQueue.length} kalimat.`;
  }
}

// Event Listeners
document.getElementById("backBtn").onclick = () => {
  renderHome();
  showView("home");
};
document.getElementById("brandHome").onclick = () => {
  renderHome();
  showView("home");
};
document.getElementById("openWordBankBtn").onclick = () => {
  renderWordBank();
  showView("wordBank");
};
document.getElementById("startRecallBtn").onclick = () => {
  animateAndGo(document.getElementById("recallBanner"), startRecall);
};
document.getElementById("quickRecallBtn").onclick = startRecall;
document.getElementById("recallHomeBtn").onclick = () => {
  renderHome();
  showView("home");
};

document.querySelectorAll(".tab-btn").forEach((b) => {
  b.onclick = () => switchStudyTab(b.dataset.tab);
});

document.getElementById("fcSpeakBtn").onclick = () => {
  speak(currentChapter.items[cardIndex].en);
  recordActivity();
};
document.getElementById("fcMeaningWrap").onclick = () => {
  document.getElementById("fcMeaningWrap").classList.toggle("blurred");
};
document.getElementById("markMasteredBtn").onclick = () => {
  const id = currentChapter.items[cardIndex].id;
  if (state.mastered.includes(id)) {
    state.mastered = state.mastered.filter((x) => x !== id);
  } else {
    state.mastered.push(id);
  }
  recordActivity();
  saveState();
  renderFlashcard();
};
document.getElementById("prevCardBtn").onclick = () => {
  if (cardIndex > 0) {
    cardIndex--;
    renderFlashcard();
  }
};
document.getElementById("nextCardBtn").onclick = () => {
  cardIndex = (cardIndex + 1) % currentChapter.items.length;
  renderFlashcard();
};

// Writing listeners
document.querySelectorAll("[data-wlevel]").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll("[data-wlevel]").forEach((x) => x.classList.remove("active"));
    btn.classList.add("active");
    writingLevel = btn.dataset.wlevel;
    renderWriting();
  };
});
document.getElementById("wrSpeakBtn").onclick = () => speak(currentChapter.items[writingIndex].en);
document.getElementById("wrResetBuildBtn").onclick = () => renderWriting();
document.getElementById("wrCheckBtn").onclick = checkWriting;
document.getElementById("wrNextBtn").onclick = () => {
  writingIndex = (writingIndex + 1) % currentChapter.items.length;
  renderWriting();
};

// Recall listeners
document.getElementById("rcSpeakBtn").onclick = () => speak(recallQueue[recallPos].en);
document.getElementById("rcMeaningWrap").onclick = () => {
  document.getElementById("rcMeaningWrap").classList.toggle("blurred");
};
document.getElementById("rcForgotBtn").onclick = () => answerRecall(false);
document.getElementById("rcKnowBtn").onclick = () => answerRecall(true);

// Settings & JSON Backup
const modal = document.getElementById("settingsModal");
document.getElementById("settingsBtn").onclick = () => modal.classList.remove("hidden");
document.getElementById("closeSettingsBtn").onclick = () => modal.classList.add("hidden");

document.getElementById("exportJsonBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `baselab-backup-${todayStr()}.json`;
  a.click();
};

document.getElementById("importJsonInput").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state = { ...defaultState, ...JSON.parse(reader.result) };
      saveState();
      renderHome();
      modal.classList.add("hidden");
      alert("Backup berhasil dipulihkan!");
    } catch {
      alert("File backup tidak valid.");
    }
  };
  reader.readAsText(file);
};

document.getElementById("resetProgressBtn").onclick = () => {
  if (confirm("Yakin mau hapus semua progres dan streak?")) {
    state = { ...defaultState };
    saveState();
    renderHome();
    modal.classList.add("hidden");
  }
};

// PWA Install Prompt
let deferredPrompt;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  document.getElementById("installBtn").classList.remove("hidden");
});
document.getElementById("installBtn").onclick = async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  document.getElementById("installBtn").classList.add("hidden");
};

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// Init
// === SPEECH RECOGNITION HELPER ===
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

function calcWordMatch(target, spoken) {
  const tWords = cleanText(target).split(" ").filter(Boolean);
  const sWords = cleanText(spoken).split(" ").filter(Boolean);
  if (!tWords.length) return 0;
  let hit = 0;
  tWords.forEach((w) => {
    if (sWords.includes(w)) hit++;
  });
  return Math.round((hit / tWords.length) * 100);
}

// === TAB 4: SPEAKING ===
let speakingIndex = 0;
let hideSpText = false;

function renderSpeaking() {
  if (!currentChapter) return;
  const item = currentChapter.items[speakingIndex];
  document.getElementById("spIndexLabel").textContent =
    `Speaking #${speakingIndex + 1} / ${currentChapter.items.length}`;
  document.getElementById("spMeaning").textContent = item.idn;
  const spSent = document.getElementById("spSentence");
  spSent.textContent = item.en;
  spSent.classList.toggle("hidden", hideSpText);
  document.getElementById("spToggleHintBtn").textContent =
    hideSpText ? "Tampilkan Teks" : "Sembunyikan Teks";
  document.getElementById("spResultBox").classList.add("hidden");
  document.getElementById("spStatus").textContent =
    "Tekan tombol mic lalu ucapkan kalimatnya.";
}

document.getElementById("spToggleHintBtn").onclick = () => {
  hideSpText = !hideSpText;
  renderSpeaking();
};
document.getElementById("spListenBtn").onclick = () => {
  speak(currentChapter.items[speakingIndex].en);
};
document.getElementById("spPrevBtn").onclick = () => {
  if (speakingIndex > 0) {
    speakingIndex--;
    renderSpeaking();
  }
};
document.getElementById("spNextBtn").onclick = () => {
  speakingIndex = (speakingIndex + 1) % currentChapter.items.length;
  renderSpeaking();
};

document.getElementById("spMicBtn").onclick = () => {
  if (!SpeechRec) {
    alert("Browser ini belum mendukung pengenalan suara. Gunakan Google Chrome atau Edge.");
    return;
  }
  const btn = document.getElementById("spMicBtn");
  const status = document.getElementById("spStatus");
  const item = currentChapter.items[speakingIndex];

  const rec = new SpeechRec();
  rec.lang = document.getElementById("voiceAccent").value || "en-US";
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  btn.classList.add("recording");
  btn.textContent = "⏳ Mendengarkan...";
  status.textContent = "Silakan ucapkan kalimatnya sekarang...";

  rec.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    const score = calcWordMatch(item.en, transcript);
    document.getElementById("spResultBox").classList.remove("hidden");
    document.getElementById("spTranscript").textContent = `"${transcript}"`;
    const fb = document.getElementById("spFeedback");
    fb.className = "feedback " + (score >= 70 ? "ok" : "err");
    fb.textContent = score >= 70
      ? `Mantap! Kecocokan kata ${score}%`
      : `Kecocokan ${score}%. Coba dengarkan contoh lalu ulangi lagi.`;
    if (score >= 70) {
      if (!state.mastered.includes(item.id)) state.mastered.push(item.id);
      recordActivity();
      saveState();
    }
  };

  rec.onerror = () => {
    status.textContent = "Suara kurang terdengar atau izin mic belum aktif. Coba lagi.";
  };

  rec.onend = () => {
    btn.classList.remove("recording");
    btn.textContent = "🎙️ Mulai Bicara";
  };

  rec.start();
};

// === MINI DIALOG ===
let activeDialog = BASELAB_DIALOGS[0];
let dialogStep = 0;

function renderDialogView() {
  const filters = document.getElementById("dialogFilters");
  filters.innerHTML = "";
  BASELAB_DIALOGS.forEach((d) => {
    const b = document.createElement("button");
    b.className = "pill-btn" + (d.id === activeDialog.id ? " active" : "");
    b.textContent = d.title;
    b.onclick = () => {
      activeDialog = d;
      dialogStep = 0;
      renderDialogView();
    };
    filters.appendChild(b);
  });

  const box = document.getElementById("dialogBox");
  box.innerHTML = "";
  const shown = activeDialog.turns.slice(0, dialogStep + 1);
  shown.forEach((t) => {
    const div = document.createElement("div");
    div.className = "bubble " + (t.speaker === "other" ? "bubble-other" : "bubble-me");
    div.innerHTML = `
      <div class="bubble-speaker">${t.name} 🔊</div>
      <div class="bubble-en">${t.en}</div>
      <div class="muted-small">${t.idn}</div>
    `;
    div.onclick = () => speak(t.en);
    box.appendChild(div);
  });

  const currentTurn = activeDialog.turns[dialogStep];
  const nextTurn = activeDialog.turns[dialogStep + 1];
  const hint = document.getElementById("dialogPromptHint");
  const myReply = document.getElementById("dialogMyReply");
  myReply.classList.add("hidden");

  if (!nextTurn) {
    hint.textContent = "Dialog selesai! Kamu bisa tap balon di atas untuk dengar ulang atau ulangi dialog.";
    document.getElementById("dialogNextBtn").textContent = "Ulangi ↺";
    document.getElementById("dialogRevealBtn").classList.add("hidden");
    document.getElementById("dialogSpeakReplyBtn").classList.add("hidden");
  } else if (nextTurn.speaker === "me") {
    hint.textContent = `Giliranmu membalas: "${nextTurn.idn}"`;
    document.getElementById("dialogNextBtn").textContent = "Lanjut →";
    document.getElementById("dialogRevealBtn").classList.remove("hidden");
    document.getElementById("dialogSpeakReplyBtn").classList.remove("hidden");
  } else {
    hint.textContent = "Tekan Lanjut untuk mendengar balasan lawan bicara.";
    document.getElementById("dialogNextBtn").textContent = "Lanjut →";
    document.getElementById("dialogRevealBtn").classList.add("hidden");
    document.getElementById("dialogSpeakReplyBtn").classList.add("hidden");
  }

  if (currentTurn && currentTurn.speaker === "other") {
    speak(currentTurn.en);
  }
}

document.getElementById("openDialogBtn").onclick = () => {
  dialogStep = 0;
  renderDialogView();
  showView("dialog");
};

document.getElementById("dialogRevealBtn").onclick = () => {
  const nextTurn = activeDialog.turns[dialogStep + 1];
  if (!nextTurn) return;
  const el = document.getElementById("dialogMyReply");
  el.textContent = `Contoh jawaban: "${nextTurn.en}"`;
  el.classList.remove("hidden");
  speak(nextTurn.en);
};

document.getElementById("dialogSpeakReplyBtn").onclick = () => {
  if (!SpeechRec) {
    alert("Browser ini belum mendukung pengenalan suara. Gunakan Google Chrome atau Edge.");
    return;
  }
  const nextTurn = activeDialog.turns[dialogStep + 1];
  if (!nextTurn) return;
  const rec = new SpeechRec();
  rec.lang = document.getElementById("voiceAccent").value || "en-US";
  rec.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    const score = calcWordMatch(nextTurn.en, transcript);
    const el = document.getElementById("dialogMyReply");
    el.textContent = `Kamu bilang: "${transcript}" (kecocokan ${score}%)`;
    el.classList.remove("hidden");
    recordActivity();
  };
  rec.start();
};

document.getElementById("dialogNextBtn").onclick = () => {
  if (dialogStep + 1 >= activeDialog.turns.length) {
    dialogStep = 0;
  } else {
    dialogStep++;
  }
  renderDialogView();
};

const aboutModal = document.getElementById("aboutModal");
document.getElementById("aboutBtn").onclick = () => aboutModal.classList.remove("hidden");
document.getElementById("closeAboutBtn").onclick = () => aboutModal.classList.add("hidden");
aboutModal.onclick = (e) => {
  if (e.target === aboutModal) aboutModal.classList.add("hidden");
};

renderHome();