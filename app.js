
// =====================================================
// APT PASS — V1.4
// =====================================================

// =====================================================
// 0) CONFIG
// =====================================================

const SHEET_API = "https://script.google.com/macros/s/AKfycbw_AfAAhUooWjVX0Jyne0B9M9_PdUHvg8UeKMNR05M1-A_J2SjHa9zwKrwpSdGsTR3tlw/execURL";

const ENABLE_CACHE_BUST = true;
const SORT_LABELS = true;

const LOAD_TIMEOUT = 15000;
const NOTICE_DURATION = 500;

// =====================================================
// 1) DOM
// =====================================================

const el = {
  chat: document.getElementById("chat"),
  input: document.getElementById("input"),
  send: document.getElementById("send"),
  datePill: document.getElementById("datePill"),

  connectionStatus:
    document.getElementById("connectionStatus"),

  connectionText:
    document.getElementById("connectionText"),
};

// =====================================================
// 2) STATE + DATA
// =====================================================

const state = {
  selectedGu: null,
  selectedDong: null,

  isLoaded: false,
  isLoading: false,
  isComposing: false,

  connection: "loading",

  requestId: 0,
  flowId: 0,
};

let ROWS = [];
let APT_INDEX = new Map();
let GROUPS = new Map();

let loadPromise = null;
let activeController = null;

// =====================================================
// 3) UTILS
// =====================================================

function formatKoreanDate(d = new Date()) {
  return (
    `${d.getFullYear()}년 ` +
    `${d.getMonth() + 1}월 ` +
    `${d.getDate()}일`
  );
}

function normalize(s) {
  return (s ?? "")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function clean(s) {
  return (s ?? "").toString().trim();
}

function uniq(arr) {
  return [...new Set(arr)];
}

function sortIfNeeded(arr) {
  return SORT_LABELS
    ? [...arr].sort((a, b) => a.localeCompare(b, "ko"))
    : arr;
}

function scrollToBottom() {
  el.chat.scrollTop = el.chat.scrollHeight;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function clearChat() {
  el.chat.replaceChildren();
}

// =====================================================
// 4) CONNECTION UI
// =====================================================

function setConnectionStatus(status) {
  state.connection = status;

  el.connectionStatus.dataset.state = status;

  const labels = {
    loading: "연결 중",
    success: "연결 성공",
    error: "연결 실패",
  };

  el.connectionText.textContent = labels[status];
}

function setInputEnabled(enabled) {
  el.input.disabled = !enabled;

  el.send.disabled =
    !enabled || !el.input.value.trim();

  if (enabled) {
    el.input.placeholder =
      "아파트 이름 또는 호수를 입력해 주세요.";
  } else if (state.connection === "error") {
    el.input.placeholder =
      "데이터 연결에 실패했습니다.";
  } else {
    el.input.placeholder =
      "데이터 연결을 기다려 주세요.";
  }
}

function removeLoadNotice() {
  el.chat
    .querySelectorAll(".load-notice")
    .forEach(node => node.remove());
}

function renderLoadNotice(type) {
  removeLoadNotice();

  const notice = document.createElement("div");

  notice.className =
    `load-notice load-notice--${type}`;

  if (type === "loading") {
    const spinner = document.createElement("span");

    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");

    notice.appendChild(spinner);

    notice.appendChild(
      document.createTextNode("데이터 로드 중...")
    );
  }

  if (type === "success") {
    notice.textContent = "데이터 로드 완료 ✓";
  }

  if (type === "error") {
    notice.textContent = "데이터 로드 실패 ✕";
  }

  el.chat.appendChild(notice);

  return notice;
}

function renderRetryButton() {
  const old = el.chat.querySelector(".retry-btn");

  if (old) old.remove();

  const btn = document.createElement("button");

  btn.type = "button";
  btn.className = "retry-btn";
  btn.textContent = "↻ 다시 시도하기";

  btn.addEventListener("click", () => {
    if (state.isLoading) return;

    btn.disabled = true;

    startDataLoad();
  });

  el.chat.appendChild(btn);
}

// =====================================================
// 5) CHAT UI
// =====================================================

function createBubble(text, who = "sys") {
  const bubble = document.createElement("article");

  bubble.className =
    `bubble ${who === "me" ? "bubble--me" : "bubble--sys"}`;

  if (who === "sys") {
    const label = document.createElement("div");

    label.className = "system-label";
    label.textContent = "시스템";

    bubble.appendChild(label);
  }

  const content = document.createElement("div");

  content.className = "bubble-text";
  content.textContent = text;

  bubble.appendChild(content);

  return bubble;
}

function invalidateQuickButtons() {
  state.flowId += 1;

  el.chat
    .querySelectorAll(".qbtn")
    .forEach(btn => {
      btn.disabled = true;
    });
}

function createQuickButtons(labels, onClick) {
  const wrap = document.createElement("div");

  wrap.className = "quick";

  const flowId = state.flowId;

  labels.forEach((label, index) => {
    const btn = document.createElement("button");

    btn.className = "qbtn";
    btn.type = "button";
    btn.textContent = label;

    btn.addEventListener("click", () => {
      if (!state.isLoaded) return;
      if (flowId !== state.flowId) return;
      if (btn.disabled) return;

      invalidateQuickButtons();

      onClick(label, index);
    });

    wrap.appendChild(btn);
  });

  return wrap;
}

function addSys(text, buttons = null) {
  const bubble = createBubble(text, "sys");

  if (buttons) {
    bubble.appendChild(buttons);
  }

  el.chat.appendChild(bubble);

  scrollToBottom();
}

function addMe(text) {
  el.chat.appendChild(createBubble(text, "me"));

  scrollToBottom();
}

// =====================================================
// 6) GOOGLE SHEETS DATA LOAD
// =====================================================

function loadSheetDataOnce() {
  if (state.isLoaded) {
    return Promise.resolve(true);
  }

  if (loadPromise) {
    return loadPromise;
  }

  const requestId = state.requestId;

  const controller = new AbortController();

  activeController = controller;

  const timeout = setTimeout(() => {
    controller.abort();
  }, LOAD_TIMEOUT);

  loadPromise = (async () => {
    try {
      const url = new URL(SHEET_API);

      if (ENABLE_CACHE_BUST) {
        url.searchParams.set("t", Date.now());
      }

      const response = await fetch(url.toString(), {
        cache: "no-store",
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const json = await response.json();

      const rows = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
          ? json.data
          : null;

      if (!rows) {
        throw new Error("INVALID_DATA_FORMAT");
      }

      if (rows.length === 0) {
        throw new Error("EMPTY_DATA");
      }

      const validRows = rows.every(row =>
        row &&
        typeof row === "object" &&
        !Array.isArray(row) &&
        Object.prototype.hasOwnProperty.call(row, "apt")
      );

      if (!validRows) {
        throw new Error("INVALID_ROW_FORMAT");
      }

      if (requestId !== state.requestId) {
        return false;
      }

      const indexes = buildIndexes(rows);

      if (indexes.aptIndex.size === 0) {
        throw new Error("EMPTY_SEARCH_INDEX");
      }

      // 데이터와 인덱스가 완성된 이후에만 반영

      ROWS = rows;
      APT_INDEX = indexes.aptIndex;
      GROUPS = indexes.groups;

      return true;

    } finally {
      clearTimeout(timeout);

      if (activeController === controller) {
        activeController = null;
      }

      if (requestId === state.requestId) {
        loadPromise = null;
      }
    }
  })();

  return loadPromise;
}

// =====================================================
// 7) SEARCH INDEX
// =====================================================

function buildIndexes(rows) {
  const aptIndex = new Map();
  const groups = new Map();

  rows.forEach(row => {
    const apt = clean(row.apt);
    const aliases = clean(row.aliases);

    const names = [
      apt,

      ...aliases
        .split(",")
        .map(s => s.trim())
        .filter(Boolean),
    ];

    names.forEach(name => {
      const key = normalize(name);

      if (!key) return;

      if (!aptIndex.has(key)) {
        aptIndex.set(key, []);
      }

      const matches = aptIndex.get(key);

      if (!matches.includes(row)) {
        matches.push(row);
      }
    });

    const gu = clean(row.gu);
    const dong = clean(row.dong);

    if (!gu || !dong || !apt) return;

    if (!groups.has(gu)) {
      groups.set(gu, new Map());
    }

    const dongMap = groups.get(gu);

    if (!dongMap.has(dong)) {
      dongMap.set(dong, []);
    }

    dongMap.get(dong).push(apt);
  });

  for (const dongMap of groups.values()) {
    for (const [dong, apts] of dongMap.entries()) {
      dongMap.set(dong, uniq(apts));
    }
  }

  return {
    aptIndex,
    groups,
  };
}

// =====================================================
// 8) DATA LOAD UX
// =====================================================

async function startDataLoad() {
  if (state.isLoading) return;

  const requestId = ++state.requestId;

  state.isLoading = true;
  state.isLoaded = false;

  state.selectedGu = null;
  state.selectedDong = null;

  invalidateQuickButtons();

  if (activeController) {
    activeController.abort();
    activeController = null;
  }

  loadPromise = null;

  ROWS = [];
  APT_INDEX = new Map();
  GROUPS = new Map();

  clearChat();

  el.input.value = "";

  setConnectionStatus("loading");
  setInputEnabled(false);

  renderLoadNotice("loading");

  try {
    const loaded = await loadSheetDataOnce();

    if (requestId !== state.requestId) return;

    if (!loaded) {
      throw new Error("LOAD_NOT_COMPLETED");
    }

    setConnectionStatus("success");

    const notice = renderLoadNotice("success");

    await delay(NOTICE_DURATION);

    if (requestId !== state.requestId) return;

    notice.remove();

    state.isLoaded = true;
    state.isLoading = false;

    renderHome();

    setInputEnabled(true);

  } catch (error) {
    if (requestId !== state.requestId) return;

    state.isLoaded = false;

    ROWS = [];
    APT_INDEX = new Map();
    GROUPS = new Map();

    clearChat();

    setConnectionStatus("error");
    setInputEnabled(false);

    const notice = renderLoadNotice("error");

    await delay(NOTICE_DURATION);

    if (requestId !== state.requestId) return;

    notice.remove();

    state.isLoading = false;

    renderRetryButton();
  }
}

// =====================================================
// 9) APARTMENT INFO OUTPUT
// =====================================================

function showApartmentInfo(row, fuzzy = false) {
  if (!row) {
    addSys("정보를 찾지 못했어요.");
    renderSearchAgain();
    return;
  }

  const info = (row.info ?? row.txt ?? "").toString();

  const title =
    `[${row.apt}]${fuzzy ? " (유사 매칭)" : ""}`;

  addSys(
    `${title}\n\n` +
    `${info || "(등록된 내용이 없어요)"}`
  );

  renderSearchAgain();
}

// =====================================================
// 10) APARTMENT NAME / ALIAS SEARCH
// =====================================================

function findByName(input) {
  const key = normalize(input);

  if (!key) {
    return { type: "none" };
  }

  // 정확히 일치하는 아파트명 또는 별칭

  const exact = APT_INDEX.get(key) || [];

  if (exact.length === 1) {
    return {
      type: "hit",
      row: exact[0],
    };
  }

  if (exact.length > 1) {
    return {
      type: "candidates",
      candidates: exact,
    };
  }

  // 기존 부분 일치 검색 방식 유지

  const candidates = new Set();

  for (const [k, rows] of APT_INDEX.entries()) {
    if (k.includes(key) || key.includes(k)) {
      rows.forEach(row => candidates.add(row));
    }
  }

  const matches = [...candidates].slice(0, 5);

  if (matches.length === 1) {
    return {
      type: "hit",
      row: matches[0],
      fuzzy: true,
    };
  }

  if (matches.length > 1) {
    return {
      type: "candidates",
      candidates: matches,
    };
  }

  return { type: "none" };
}

function renderCandidates(candidates) {
  const labels = candidates.map(row => {
    const location = [
      clean(row.gu),
      clean(row.dong),
    ].filter(Boolean).join(" ");

    return location
      ? `${row.apt} (${location})`
      : clean(row.apt);
  });

  addSys(
    "비슷한 항목이 여러 개 있어요.\n" +
    "조회할 아파트를 선택해 주세요.",

    createQuickButtons(labels, (label, index) => {
      const row = candidates[index];

      addMe(label);

      showApartmentInfo(row);
    })
  );
}

// =====================================================
// 11) UNIT SEARCH
// 기존 aliases 호수 범위 검색 유지
// =====================================================

function findAptByUnit(unitInput) {
  const unit = parseInt(
    String(unitInput).replace(/[^\d]/g, ""),
    10
  );

  if (!Number.isFinite(unit)) {
    return null;
  }

  for (const row of ROWS) {
    if (!row.aliases) continue;

    const ranges = String(row.aliases)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    for (const range of ranges) {
      const match = range.match(
        /^(\d+)\s*-\s*(\d+)$/
      );

      if (!match) continue;

      const start = parseInt(match[1], 10);
      const end = parseInt(match[2], 10);

      if (unit >= start && unit <= end) {
        return row.apt;
      }
    }
  }

  return null;
}

// =====================================================
// 12) INPUT SEARCH
// =====================================================

function handleSend() {
  if (!state.isLoaded) return;
  if (state.isLoading) return;
  if (state.isComposing) return;

  const msg = el.input.value.trim();

  if (!msg) return;

  invalidateQuickButtons();

  state.selectedGu = null;
  state.selectedDong = null;

  addMe(msg);

  el.input.value = "";
  el.send.disabled = true;

  // 숫자 또는 숫자+호 입력만 호수 검색

  if (/^\d+\s*호?$/.test(msg)) {
    const apt = findAptByUnit(msg);

    if (apt) {
      addSys(`[${apt}] 입니다`);
    } else {
      addSys("해당 호수를 찾지 못했어요.");
    }

    renderSearchAgain();

    return;
  }

  // 나머지 입력은 아파트명 / 별칭 검색

  const result = findByName(msg);

  if (result.type === "hit") {
    showApartmentInfo(
      result.row,
      result.fuzzy === true
    );

    return;
  }

  if (result.type === "candidates") {
    renderCandidates(result.candidates);

    return;
  }

  addSys(
    "일치하는 항목을 찾지 못했어요.\n" +
    "아파트명 또는 별칭을 확인해 주세요."
  );

  renderSearchAgain();
}

// =====================================================
// 13) GUIDED SEARCH
// 구 → 동 → 아파트 → info
// =====================================================

function startGuided() {
  if (!state.isLoaded) return;

  state.selectedGu = null;
  state.selectedDong = null;

  addMe("선택해서 찾기");

  const gus = sortIfNeeded([...GROUPS.keys()]);

  if (!gus.length) {
    addSys("구 목록이 비어 있어요.");
    renderSearchAgain();
    return;
  }

  addSys(
    "구를 선택하세요.",
    createQuickButtons(gus, pickGu)
  );
}

function pickGu(gu) {
  state.selectedGu = gu;
  state.selectedDong = null;

  addMe(gu);

  const dongMap = GROUPS.get(gu);

  const dongs = dongMap
    ? sortIfNeeded([...dongMap.keys()])
    : [];

  if (!dongs.length) {
    addSys("동 목록이 비어 있어요.");
    renderSearchAgain();
    return;
  }

  addSys(
    "동을 선택하세요.",
    createQuickButtons(dongs, pickDong)
  );
}

function pickDong(dong) {
  state.selectedDong = dong;

  addMe(dong);

  const dongMap = GROUPS.get(state.selectedGu);

  const apts = dongMap?.get(dong) || [];

  if (!apts.length) {
    addSys("아파트 목록이 비어 있어요.");
    renderSearchAgain();
    return;
  }

  addSys(
    "아파트를 선택하세요.",

    createQuickButtons(
      sortIfNeeded(apts),
      pickApt
    )
  );
}

function pickApt(apt) {
  addMe(apt);

  const row = ROWS.find(r =>
    clean(r.gu) === state.selectedGu &&
    clean(r.dong) === state.selectedDong &&
    clean(r.apt) === apt
  );

  // 최종 아파트 선택 즉시 info 출력
  // 호수 검색 함수 호출 금지

  showApartmentInfo(row);
}

// =====================================================
// 14) HOME / NEXT SEARCH
// =====================================================

function renderHome() {
  addSys(
    "원하는 방식으로 조회하세요.\n\n" +

    "• 선택해서 찾기: 구 → 동 → 아파트\n" +

    "• 입력창에 아파트명(또는 별칭) 입력\n" +

    "• 하이투모로 호수만 입력 Ex) 705호 → 705",

    createQuickButtons(
      ["선택해서 찾기"],
      startGuided
    )
  );
}

function renderSearchAgain() {
  state.selectedGu = null;
  state.selectedDong = null;

  addSys(
    "다시 조회할까요?",

    createQuickButtons(
      ["선택해서 찾기"],
      startGuided
    )
  );
}

// =====================================================
// 15) EVENTS
// =====================================================

function bindEvents() {
  el.send.addEventListener("click", handleSend);

  el.input.addEventListener("input", () => {
    el.send.disabled =
      !state.isLoaded ||
      state.isLoading ||
      !el.input.value.trim();
  });

  el.input.addEventListener("compositionstart", () => {
    state.isComposing = true;
  });

  el.input.addEventListener("compositionend", () => {
    state.isComposing = false;
  });

  el.input.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;

    if (
      event.isComposing ||
      state.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }

    event.preventDefault();

    handleSend();
  });
}

// =====================================================
// 16) BOOT
// =====================================================

window.addEventListener("DOMContentLoaded", () => {
  el.datePill.textContent = formatKoreanDate();

  bindEvents();

  startDataLoad();
});