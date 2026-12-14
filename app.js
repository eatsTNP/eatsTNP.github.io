
// =====================================================
// APT PASS — V1.5.1
// V1.4.1 데이터 연결 안정화 기반
// 선택 버튼 배열 및 UI 개선 통합 버전
// =====================================================

// =====================================================
// 0. CONFIG
// =====================================================

const SHEET_API = "https://script.google.com/macros/s/AKfycbw_AfAAhUooWjVX0Jyne0B9M9_PdUHvg8UeKMNR05M1-A_J2SjHa9zwKrwpSdGsTR3tlw/exec";

const ENABLE_CACHE_BUST = true;
const SORT_LABELS = true;

const LOAD_TIMEOUT = 30000;
const NOTICE_DURATION = 500;

const MAX_BUTTONS_PER_ROW = 3;

// =====================================================
// 1. DOM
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
// 2. STATE + DATA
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

let activeController = null;
let scrollFrame = null;

// =====================================================
// 3. UTILS
// =====================================================

function formatKoreanDate(d = new Date()) {
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function clean(s) {
  return (s ?? "").toString().trim();
}

function normalize(s) {
  return clean(s)
    .toLowerCase()
    .replace(/\s+/g, "");
}

function uniq(arr) {
  return [...new Set(arr)];
}

function sortIfNeeded(arr) {
  return SORT_LABELS
    ? [...arr].sort((a, b) => a.localeCompare(b, "ko"))
    : arr;
}

// 채팅 자동 스크롤 개선

function scrollToBottom() {
  if (!el.chat) return;

  el.chat.scrollTop = el.chat.scrollHeight;

  if (scrollFrame !== null) {
    cancelAnimationFrame(scrollFrame);
  }

  scrollFrame = requestAnimationFrame(() => {
    el.chat.scrollTop = el.chat.scrollHeight;
    scrollFrame = null;
  });
}

function delay(ms) {
  return new Promise(resolve =>
    setTimeout(resolve, ms)
  );
}

function clearChat() {
  if (scrollFrame !== null) {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
  }

  el.chat.replaceChildren();
}

// =====================================================
// 4. CONNECTION UI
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

    spinner.setAttribute(
      "aria-hidden",
      "true"
    );

    notice.appendChild(spinner);

    notice.appendChild(
      document.createTextNode(
        "데이터 로드 중..."
      )
    );
  }

  if (type === "success") {
    notice.textContent =
      "데이터 로드 완료 ✓";
  }

  if (type === "error") {
    notice.textContent =
      "데이터 로드 실패 ✕";
  }

  el.chat.appendChild(notice);

  return notice;
}

function renderRetryButton() {
  const old =
    el.chat.querySelector(".retry-btn");

  if (old) old.remove();

  const btn =
    document.createElement("button");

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
// 5. CHAT UI
// =====================================================

function createBubble(text, who = "sys") {
  const bubble =
    document.createElement("article");

  bubble.className =
    `bubble ${
      who === "me"
        ? "bubble--me"
        : "bubble--sys"
    }`;

  if (who === "sys") {
    const label =
      document.createElement("div");

    label.className = "system-label";
    label.textContent = "시스템";

    bubble.appendChild(label);
  }

  const content =
    document.createElement("div");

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

// =====================================================
// V1.5.1 — 선택 버튼 배열 개선
//
// - 한 줄 최대 3개
// - 글자 길이에 맞는 개별 버튼
// - 일정한 버튼 간격
// - 공간 부족 시 Flexbox 줄바꿈
// - 기존 클릭 이벤트 및 검색 흐름 유지
// =====================================================

function createQuickButtons(labels, onClick) {
  const wrap =
    document.createElement("div");

  wrap.className = "quick";

  const flowId = state.flowId;

  let row = null;

  labels.forEach((label, index) => {

    // 최대 3개 단위로 새로운 버튼 행 생성

    if (index % MAX_BUTTONS_PER_ROW === 0) {
      row = document.createElement("div");

      row.className = "quick-row";

      wrap.appendChild(row);
    }

    const btn =
      document.createElement("button");

    btn.className = "qbtn";
    btn.type = "button";
    btn.textContent = label;

    btn.addEventListener("click", () => {
      if (!state.isLoaded) return;
      if (state.isLoading) return;
      if (flowId !== state.flowId) return;
      if (btn.disabled) return;

      invalidateQuickButtons();

      onClick(label, index);
    });

    row.appendChild(btn);
  });

  return wrap;
}

function addSys(text, buttons = null) {
  const bubble =
    createBubble(text, "sys");

  if (buttons) {
    bubble.appendChild(buttons);
  }

  el.chat.appendChild(bubble);

  scrollToBottom();
}

function addMe(text) {
  el.chat.appendChild(
    createBubble(text, "me")
  );

  scrollToBottom();
}

// =====================================================
// 6. GOOGLE SHEETS DATA LOAD
// V1.4.1 안정화 로직 유지
// =====================================================

async function loadSheetDataOnce(requestId) {
  const controller =
    new AbortController();

  activeController = controller;

  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;

    controller.abort();

  }, LOAD_TIMEOUT);

  try {
    const separator =
      SHEET_API.includes("?")
        ? "&"
        : "?";

    const url = ENABLE_CACHE_BUST
      ? `${SHEET_API}${separator}t=${Date.now()}`
      : SHEET_API;

    console.info(
      "[APT PASS] 데이터 요청 시작"
    );

    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
    });

    console.info(
      "[APT PASS] HTTP 상태:",
      response.status
    );

    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status}`
      );
    }

    let json;

    try {
      json = await response.json();

    } catch {
      throw new Error(
        "INVALID_JSON_RESPONSE"
      );
    }

    // 기존 응답 구조 유지

    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
        ? json.data
        : null;

    if (!rows) {
      throw new Error(
        "INVALID_DATA_FORMAT"
      );
    }

    if (requestId !== state.requestId) {
      return false;
    }

    // 비정상 행 필터링

    const safeRows = rows.filter(row =>
      row !== null &&
      typeof row === "object" &&
      !Array.isArray(row)
    );

    const indexes =
      buildIndexes(safeRows);

    ROWS = safeRows;
    APT_INDEX = indexes.aptIndex;
    GROUPS = indexes.groups;

    console.info(
      "[APT PASS] 데이터 로드 완료:",
      ROWS.length,
      "개 행"
    );

    if (APT_INDEX.size === 0) {
      console.warn(
        "[APT PASS] 검색 가능한 아파트 데이터가 없습니다."
      );
    }

    return true;

  } catch (error) {

    if (timedOut) {
      throw new Error(
        "LOAD_TIMEOUT_30_SECONDS"
      );
    }

    throw error;

  } finally {

    clearTimeout(timeout);

    if (activeController === controller) {
      activeController = null;
    }
  }
}

// =====================================================
// 7. SEARCH INDEX
// =====================================================

function buildIndexes(rows) {
  const aptIndex = new Map();
  const groups = new Map();

  rows.forEach(row => {
    const apt = clean(row.apt);
    const aliases = clean(row.aliases);

    if (!apt) return;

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

      const matches =
        aptIndex.get(key);

      if (!matches.includes(row)) {
        matches.push(row);
      }
    });

    const gu = clean(row.gu);
    const dong = clean(row.dong);

    if (!gu || !dong) return;

    if (!groups.has(gu)) {
      groups.set(gu, new Map());
    }

    const dongMap =
      groups.get(gu);

    if (!dongMap.has(dong)) {
      dongMap.set(dong, []);
    }

    dongMap.get(dong).push(apt);
  });

  for (const dongMap of groups.values()) {

    for (
      const [dong, apts]
      of dongMap.entries()
    ) {
      dongMap.set(
        dong,
        uniq(apts)
      );
    }
  }

  return {
    aptIndex,
    groups,
  };
}

// =====================================================
// 8. DATA LOAD UX
// =====================================================

async function startDataLoad() {
  if (state.isLoading) return;

  const requestId =
    ++state.requestId;

  state.isLoading = true;
  state.isLoaded = false;

  state.selectedGu = null;
  state.selectedDong = null;

  invalidateQuickButtons();

  if (activeController) {
    activeController.abort();
    activeController = null;
  }

  ROWS = [];
  APT_INDEX = new Map();
  GROUPS = new Map();

  clearChat();

  el.input.value = "";

  setConnectionStatus("loading");
  setInputEnabled(false);

  renderLoadNotice("loading");

  try {
    const loaded =
      await loadSheetDataOnce(requestId);

    if (requestId !== state.requestId) {
      return;
    }

    if (!loaded) {
      throw new Error(
        "LOAD_NOT_COMPLETED"
      );
    }

    setConnectionStatus("success");

    const notice =
      renderLoadNotice("success");

    await delay(NOTICE_DURATION);

    if (requestId !== state.requestId) {
      return;
    }

    notice.remove();

    state.isLoaded = true;
    state.isLoading = false;

    renderHome();

    setInputEnabled(true);

  } catch (error) {

    if (requestId !== state.requestId) {
      return;
    }

    console.error(
      "[APT PASS] LOAD ERROR:",
      error.name,
      error.message
    );

    state.isLoaded = false;

    ROWS = [];
    APT_INDEX = new Map();
    GROUPS = new Map();

    clearChat();

    setConnectionStatus("error");
    setInputEnabled(false);

    const notice =
      renderLoadNotice("error");

    await delay(NOTICE_DURATION);

    if (requestId !== state.requestId) {
      return;
    }

    notice.remove();

    state.isLoading = false;

    renderRetryButton();
  }
}

// =====================================================
// 9. APARTMENT INFO OUTPUT
// =====================================================

function showApartmentInfo(row, fuzzy = false) {
  if (!row) {
    addSys("정보를 찾지 못했어요.");

    renderSearchAgain();

    return;
  }

  const info =
    (row.info ?? row.txt ?? "").toString();

  const title =
    `[${row.apt}]${fuzzy ? " (유사 매칭)" : ""}`;

  addSys(
    `${title}\n\n` +
    `${info || "(등록된 내용이 없어요)"}`
  );

  renderSearchAgain();
}

// =====================================================
// 10. APARTMENT NAME / ALIAS SEARCH
// =====================================================

function findByName(input) {
  const key = normalize(input);

  if (!key) {
    return {
      type: "none",
    };
  }

  const exact =
    APT_INDEX.get(key) || [];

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

  const candidates = new Set();

  for (
    const [k, rows]
    of APT_INDEX.entries()
  ) {

    if (
      k.includes(key) ||
      key.includes(k)
    ) {
      rows.forEach(row =>
        candidates.add(row)
      );
    }
  }

  const matches =
    [...candidates].slice(0, 5);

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

  return {
    type: "none",
  };
}

function renderCandidates(candidates) {
  const labels = candidates.map(row => {

    const location = [
      clean(row.gu),
      clean(row.dong),
    ]
      .filter(Boolean)
      .join(" ");

    return location
      ? `${row.apt} (${location})`
      : clean(row.apt);
  });

  addSys(
    "비슷한 항목이 여러 개 있어요.\n" +
    "조회할 아파트를 선택해 주세요.",

    createQuickButtons(
      labels,
      (label, index) => {

        addMe(label);

        showApartmentInfo(
          candidates[index]
        );
      }
    )
  );
}

// =====================================================
// 11. UNIT SEARCH
// 기존 호수 범위 검색 유지
// =====================================================

function findAptByUnit(unitInput) {
  const unit = parseInt(
    String(unitInput)
      .replace(/[^\d]/g, ""),
    10
  );

  if (!Number.isFinite(unit)) {
    return null;
  }

  for (const row of ROWS) {

    if (!row.aliases || !row.apt) {
      continue;
    }

    const ranges = String(row.aliases)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    for (const range of ranges) {

      const match = range.match(
        /^(\d+)\s*-\s*(\d+)$/
      );

      if (!match) continue;

      const start =
        parseInt(match[1], 10);

      const end =
        parseInt(match[2], 10);

      if (
        unit >= start &&
        unit <= end
      ) {
        return row.apt;
      }
    }
  }

  return null;
}

// =====================================================
// 12. INPUT SEARCH
// =====================================================

function handleSend() {
  if (!state.isLoaded) return;
  if (state.isLoading) return;
  if (state.isComposing) return;

  const msg =
    el.input.value.trim();

  if (!msg) return;

  invalidateQuickButtons();

  state.selectedGu = null;
  state.selectedDong = null;

  addMe(msg);

  el.input.value = "";
  el.send.disabled = true;

  // 705 또는 705호 입력 시 호수 검색

  if (/^\d+\s*호?$/.test(msg)) {

    const apt =
      findAptByUnit(msg);

    if (apt) {
      addSys(`[${apt}] 입니다`);

    } else {
      addSys(
        "해당 호수를 찾지 못했어요."
      );
    }

    renderSearchAgain();

    return;
  }

  // 아파트명 및 별칭 검색

  const result =
    findByName(msg);

  if (result.type === "hit") {

    showApartmentInfo(
      result.row,
      result.fuzzy === true
    );

    return;
  }

  if (result.type === "candidates") {

    renderCandidates(
      result.candidates
    );

    return;
  }

  addSys(
    "일치하는 항목을 찾지 못했어요.\n" +
    "아파트명 또는 별칭을 확인해 주세요."
  );

  renderSearchAgain();
}

// =====================================================
// 13. GUIDED SEARCH
// =====================================================

function startGuided() {
  if (!state.isLoaded) return;

  state.selectedGu = null;
  state.selectedDong = null;

  addMe("선택해서 찾기");

  const gus =
    sortIfNeeded([...GROUPS.keys()]);

  if (!gus.length) {

    addSys("구 목록이 비어 있어요.");

    renderSearchAgain();

    return;
  }

  addSys(
    "구를 선택하세요.",

    createQuickButtons(
      gus,
      pickGu
    )
  );
}

function pickGu(gu) {
  state.selectedGu = gu;
  state.selectedDong = null;

  addMe(gu);

  const dongMap =
    GROUPS.get(gu);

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

    createQuickButtons(
      dongs,
      pickDong
    )
  );
}

function pickDong(dong) {
  state.selectedDong = dong;

  addMe(dong);

  const dongMap =
    GROUPS.get(state.selectedGu);

  const apts =
    dongMap?.get(dong) || [];

  if (!apts.length) {

    addSys(
      "아파트 목록이 비어 있어요."
    );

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

  // 아파트 선택 즉시 info 출력

  showApartmentInfo(row);
}

// =====================================================
// 14. HOME / NEXT SEARCH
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
// 15. EVENTS
// =====================================================

function bindEvents() {

  el.send.addEventListener(
    "click",
    handleSend
  );

  el.input.addEventListener(
    "input",
    () => {

      el.send.disabled =
        !state.isLoaded ||
        state.isLoading ||
        !el.input.value.trim();
    }
  );

  el.input.addEventListener(
    "compositionstart",
    () => {
      state.isComposing = true;
    }
  );

  el.input.addEventListener(
    "compositionend",
    () => {
      state.isComposing = false;
    }
  );

  el.input.addEventListener(
    "keydown",
    event => {

      if (event.key !== "Enter") {
        return;
      }

      if (
        event.isComposing ||
        state.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }

      event.preventDefault();

      handleSend();
    }
  );
}

// =====================================================
// 16. BOOT
// =====================================================

function boot() {

  // 필수 DOM 요소 확인

  const missingElements =
    Object.entries(el)
      .filter(([, element]) => !element)
      .map(([name]) => name);

  if (missingElements.length > 0) {

    console.error(
      "[APT PASS] 필수 DOM 요소 누락:",
      missingElements.join(", ")
    );

    return;
  }

  console.info(
    "[APT PASS] V1.5.1 초기화"
  );

  el.datePill.textContent =
    formatKoreanDate();

  bindEvents();

  startDataLoad();
}

if (document.readyState === "loading") {

  document.addEventListener(
    "DOMContentLoaded",
    boot,
    { once: true }
  );

} else {

  boot();

}

// =====================================================
// END — APT PASS V1.5.1
// =====================================================