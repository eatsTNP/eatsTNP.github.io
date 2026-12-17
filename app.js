
// =====================================================
// APT PASS — V1.7.1 ADMIN MANAGEMENT
// Responsive Layout / Performance / Stability
// V1.4.1 Data Loading Compatibility
// Refined Header / Date Removal / Send Button
// =====================================================

"use strict";

// =====================================================
// 0. CONFIG
// =====================================================

const SHEET_API = "https://script.google.com/macros/s/AKfycbw_AfAAhUooWjVX0Jyne0B9M9_PdUHvg8UeKMNR05M1-A_J2SjHa9zwKrwpSdGsTR3tlw/exec";

const CONFIG = Object.freeze({
  VERSION: "1.7.1",

  ENABLE_CACHE_BUST: true,
  SORT_LABELS: true,

  LOAD_TIMEOUT: 30000,
  NOTICE_DURATION: 500,

  MAX_BUTTONS_PER_ROW: 3,
  MAX_FUZZY_RESULTS: 5,
});

// =====================================================
// 1. DOM
// =====================================================

const el = {};

function initializeDOM() {
  const ids = [
    "chat",
    "input",
    "send",
    "connectionStatus",
    "connectionText",
  ];

  for (const id of ids) {
    el[id] = document.getElementById(id);

    if (!el[id]) {
      console.error(
        "[APT PASS] 필수 DOM 누락:",
        id
      );

      return false;
    }
  }

  return true;
}

// =====================================================
// 2. STATE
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
let UNIT_RANGES = [];

let activeController = null;

let scrollFrame = null;
let layoutFrame = null;

let lastChatWidth = -1;

let resizeObserver = null;

// 버튼별 이벤트 정보를 DOM 외부에서 관리

const BUTTON_ACTIONS = new WeakMap();

// 한국어 정렬 객체 재사용

const COLLATOR = new Intl.Collator("ko");

// =====================================================
// 3. UTILS
// =====================================================

function clean(value) {
  return (value ?? "")
    .toString()
    .trim();
}

function normalize(value) {
  return clean(value)
    .toLowerCase()
    .replace(/\s+/g, "");
}

function uniq(values) {
  return [...new Set(values)];
}

function sortIfNeeded(values) {
  return CONFIG.SORT_LABELS
    ? [...values].sort(COLLATOR.compare)
    : values;
}

function delay(ms) {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

function px(value) {
  return Number.parseFloat(value) || 0;
}

// =====================================================
// 4. SCROLL MANAGEMENT
// =====================================================

function isNearBottom() {
  const distance =
    el.chat.scrollHeight -
    el.chat.scrollTop -
    el.chat.clientHeight;

  return distance <= 32;
}

function scrollToBottom() {
  if (scrollFrame !== null) {
    cancelAnimationFrame(scrollFrame);
  }

  scrollFrame = requestAnimationFrame(() => {
    el.chat.scrollTop = el.chat.scrollHeight;

    scrollFrame = null;
  });
}

function clearChat() {
  if (scrollFrame !== null) {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
  }

  if (layoutFrame !== null) {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = null;
  }

  el.chat.replaceChildren();
}

// =====================================================
// 5. RESPONSIVE BUTTON LAYOUT
// =====================================================

function getAvailableButtonWidth(bubble) {
  const chatStyle = getComputedStyle(el.chat);
  const bubbleStyle = getComputedStyle(bubble);

  const chatContentWidth =
    el.chat.clientWidth -
    px(chatStyle.paddingLeft) -
    px(chatStyle.paddingRight);

  const maxWidth = bubbleStyle.maxWidth;

  let bubbleMaxWidth = chatContentWidth;

  if (maxWidth.endsWith("%")) {
    bubbleMaxWidth =
      chatContentWidth *
      px(maxWidth) / 100;

  } else if (maxWidth.endsWith("px")) {
    bubbleMaxWidth = Math.min(
      chatContentWidth,
      px(maxWidth)
    );
  }

  const innerWidth =
    bubbleMaxWidth -
    px(bubbleStyle.paddingLeft) -
    px(bubbleStyle.paddingRight) -
    px(bubbleStyle.borderLeftWidth) -
    px(bubbleStyle.borderRightWidth);

  return Math.max(
    1,
    Math.floor(innerWidth)
  );
}

// 실제 버튼 너비 측정 및 동적 행 구성

function layoutQuickButtons(wrap) {
  if (!wrap.isConnected) return;

  const bubble = wrap.closest(".bubble");

  if (!bubble) return;

  const buttons = Array.from(
    wrap.querySelectorAll(".qbtn")
  );

  if (!buttons.length) return;

  const availableWidth =
    getAvailableButtonWidth(bubble);

  const gap = px(
    getComputedStyle(wrap).columnGap
  );

  // 화면 밖 임시 컨테이너에서
  // 줄바꿈 없는 실제 버튼 너비 측정

  const measuring =
    document.createElement("div");

  measuring.className =
    "quick quick--measuring";

  measuring.setAttribute(
    "aria-hidden",
    "true"
  );

  const copies = buttons.map(button => {
    const copy = button.cloneNode(true);

    copy.removeAttribute("id");

    copy.tabIndex = -1;

    // 이전 레이아웃에서 지정한 너비 제거
    copy.style.removeProperty("width");

    measuring.appendChild(copy);

    return copy;
  });

  bubble.appendChild(measuring);

  let widths;

  try {
    widths = copies.map(copy =>
      Math.ceil(
        copy.getBoundingClientRect().width
      )
    );

  } finally {
    measuring.remove();
  }

  // 사용 가능한 너비와 최대 버튼 수를
  // 동시에 고려하여 행 구성

  const rows = [];

  let currentRow = [];
  let currentWidth = 0;

  let widestRow = 0;

  function commitRow() {
    if (!currentRow.length) return;

    rows.push(currentRow);

    widestRow = Math.max(
      widestRow,
      currentWidth
    );

    currentRow = [];
    currentWidth = 0;
  }

  buttons.forEach((button, index) => {
    const buttonWidth = Math.min(
      widths[index],
      availableWidth
    );

    const requiredWidth =
      currentRow.length
        ? currentWidth + gap + buttonWidth
        : buttonWidth;

    const exceedsCount =
      currentRow.length >=
      CONFIG.MAX_BUTTONS_PER_ROW;

    const exceedsWidth =
      currentRow.length > 0 &&
      requiredWidth > availableWidth;

    if (exceedsCount || exceedsWidth) {
      commitRow();
    }

    currentWidth +=
      (currentRow.length ? gap : 0) +
      buttonWidth;

    currentRow.push({
      button,
      width: buttonWidth,
    });
  });

  commitRow();

  // 기존 버튼을 재사용하여
  // 클릭 상태 및 이벤트 정보 보존

  const focused = document.activeElement;

  const restoreFocus =
    buttons.includes(focused);

  const fragment =
    document.createDocumentFragment();

  for (const items of rows) {
    const row =
      document.createElement("div");

    row.className = "quick-row";

    for (const item of items) {
      item.button.style.width =
        `${item.width}px`;

      row.appendChild(item.button);
    }

    fragment.appendChild(row);
  }

  wrap.style.width =
    `${widestRow}px`;

  wrap.replaceChildren(fragment);

  if (restoreFocus && !focused.disabled) {
    focused.focus({
      preventScroll: true,
    });
  }
}

// 화면 크기 변경 시 재배치

function scheduleResponsiveLayout(force = false) {
  const width = el.chat.clientWidth;

  if (!force && width === lastChatWidth) {
    return;
  }

  lastChatWidth = width;

  if (layoutFrame !== null) {
    cancelAnimationFrame(layoutFrame);
  }

  const keepBottom = isNearBottom();

  layoutFrame = requestAnimationFrame(() => {
    const oldTop = el.chat.scrollTop;

    const wraps = el.chat.querySelectorAll(
      ".quick:not(.quick--measuring)"
    );

    wraps.forEach(layoutQuickButtons);

    if (keepBottom) {
      el.chat.scrollTop = el.chat.scrollHeight;
    } else {
      el.chat.scrollTop = oldTop;
    }

    layoutFrame = null;
  });
}

function initializeResponsiveLayout() {
  lastChatWidth = el.chat.clientWidth;

  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver(() => {
      scheduleResponsiveLayout();
    });

    resizeObserver.observe(el.chat);
  }

  window.addEventListener(
    "resize",
    () => scheduleResponsiveLayout(),
    { passive: true }
  );

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      scheduleResponsiveLayout(true);
    });
  }
}

// =====================================================
// 6. CONNECTION UI
// =====================================================

function setConnectionStatus(status) {
  state.connection = status;

  el.connectionStatus.dataset.state = status;

  const labels = {
    loading: "연결 중",
    success: "연결 성공",
    error: "연결 실패",
  };

  el.connectionText.textContent =
    labels[status];
}

// 입력 상태에 따라 전송 버튼 활성화
// 버튼 색상은 CSS에서 자동 처리

function updateSendButton() {
  el.send.disabled =
    !state.isLoaded ||
    state.isLoading ||
    state.isComposing ||
    !el.input.value.trim();
}

function setInputEnabled(enabled) {
  el.input.disabled = !enabled;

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

  updateSendButton();
}

function removeLoadNotice() {
  el.chat
    .querySelectorAll(".load-notice")
    .forEach(node => node.remove());
}

function renderLoadNotice(type) {
  removeLoadNotice();

  const notice =
    document.createElement("div");

  notice.className =
    `load-notice load-notice--${type}`;

  if (type === "loading") {
    const spinner =
      document.createElement("span");

    spinner.className = "spinner";

    spinner.setAttribute(
      "aria-hidden",
      "true"
    );

    notice.append(
      spinner,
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
  el.chat.querySelector(".retry-btn")?.remove();

  const button =
    document.createElement("button");

  button.type = "button";
  button.className = "retry-btn";
  button.textContent = "↻ 다시 시도하기";

  el.chat.appendChild(button);
}

// =====================================================
// 7. CHAT UI
// =====================================================

function createBubble(text, who = "sys") {
  const bubble =
    document.createElement("article");

  bubble.className =
    `bubble ${who === "me"
      ? "bubble--me"
      : "bubble--sys"}`;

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
    .querySelectorAll(".qbtn:not(:disabled)")
    .forEach(button => {
      button.disabled = true;
    });
}

function createQuickButtons(labels, onClick) {
  const wrap =
    document.createElement("div");

  wrap.className = "quick";

  const flowId = state.flowId;

  const fragment =
    document.createDocumentFragment();

  labels.forEach((label, index) => {
    const button =
      document.createElement("button");

    button.className = "qbtn";
    button.type = "button";
    button.textContent = label;

    BUTTON_ACTIONS.set(button, {
      label,
      index,
      flowId,
      onClick,
    });

    fragment.appendChild(button);
  });

  wrap.appendChild(fragment);

  return wrap;
}

function addSys(text, buttons = null) {
  const bubble = createBubble(text, "sys");

  if (buttons) {
    bubble.appendChild(buttons);
  }

  el.chat.appendChild(bubble);

  if (buttons) {
    layoutQuickButtons(buttons);
  }

  scrollToBottom();
}

function addMe(text) {
  el.chat.appendChild(
    createBubble(text, "me")
  );

  scrollToBottom();
}

// =====================================================
// 8. SEARCH INDEX
// =====================================================

function buildIndexes(rows) {
  const aptIndex = new Map();
  const groups = new Map();
  const unitRanges = [];

  rows.forEach(row => {
    const apt = clean(row.apt);

    if (!apt) return;

    const aliases = clean(row.aliases)
      .split(",")
      .map(value => value.trim())
      .filter(Boolean);

    // 아파트명 / 별칭 검색 인덱스

    const names = uniq([apt, ...aliases]);

    for (const name of names) {
      const key = normalize(name);

      if (!key) continue;

      if (!aptIndex.has(key)) {
        aptIndex.set(key, []);
      }

      const matches = aptIndex.get(key);

      if (!matches.includes(row)) {
        matches.push(row);
      }
    }

    // 호수 범위를 초기 로딩 시 분석

    for (const alias of aliases) {
      const match = alias.match(
        /^(\d+)\s*-\s*(\d+)$/
      );

      if (!match) continue;

      const start = Number(match[1]);
      const end = Number(match[2]);

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end
      ) {
        continue;
      }

      unitRanges.push({
        start,
        end,
        apt,
      });
    }

    // 구 / 동 / 아파트 인덱스

    const gu = clean(row.gu);
    const dong = clean(row.dong);

    if (!gu || !dong) return;

    if (!groups.has(gu)) {
      groups.set(gu, new Map());
    }

    const dongMap = groups.get(gu);

    if (!dongMap.has(dong)) {
      dongMap.set(dong, new Set());
    }

    dongMap.get(dong).add(apt);
  });

  // 검색 시 반복 정렬을 방지

  for (const dongMap of groups.values()) {
    for (const [dong, apts] of dongMap) {
      dongMap.set(
        dong,
        sortIfNeeded([...apts])
      );
    }
  }

  return {
    aptIndex,
    groups,
    unitRanges,
  };
}

function resetData() {
  ROWS = [];

  APT_INDEX = new Map();
  GROUPS = new Map();
  UNIT_RANGES = [];
}

// =====================================================
// 9. GOOGLE SHEETS DATA LOAD
// V1.4.1 안정화 로직 유지
// =====================================================

async function loadSheetDataOnce(requestId) {
  const controller = new AbortController();

  activeController = controller;

  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;

    controller.abort();

  }, CONFIG.LOAD_TIMEOUT);

  try {
    const separator =
      SHEET_API.includes("?") ? "&" : "?";

    const url = CONFIG.ENABLE_CACHE_BUST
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

    const safeRows = rows.filter(row =>
      row !== null &&
      typeof row === "object" &&
      !Array.isArray(row)
    );

    const indexes = buildIndexes(safeRows);

    ROWS = safeRows;
    APT_INDEX = indexes.aptIndex;
    GROUPS = indexes.groups;
    UNIT_RANGES = indexes.unitRanges;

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
// 10. DATA LOAD UX
// =====================================================

async function startDataLoad() {
  if (state.isLoading) return;

  const requestId = ++state.requestId;

  state.isLoading = true;
  state.isLoaded = false;
  state.isComposing = false;

  state.selectedGu = null;
  state.selectedDong = null;

  invalidateQuickButtons();

  if (activeController) {
    activeController.abort();
    activeController = null;
  }

  resetData();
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

    resetData();
    clearChat();

    setConnectionStatus("error");
    setInputEnabled(false);

    const notice =
      renderLoadNotice("error");

    await delay(CONFIG.NOTICE_DURATION);

    if (requestId !== state.requestId) {
      return;
    }

    notice.remove();

    state.isLoading = false;

    renderRetryButton();

    return;
  }

  setConnectionStatus("success");

  const notice =
    renderLoadNotice("success");

  await delay(CONFIG.NOTICE_DURATION);

  if (requestId !== state.requestId) {
    return;
  }

  notice.remove();

  state.isLoaded = true;
  state.isLoading = false;

  setInputEnabled(true);

  // 데이터 연결 오류와 UI 오류를 구분

  try {
    renderHome();

  } catch (error) {
    console.error(
      "[APT PASS] UI ERROR:",
      error.name,
      error.message
    );

    clearChat();

    addSys(
      "데이터 연결은 완료되었지만 화면을 구성하지 못했어요. 페이지를 새로고침해 주세요."
    );
  }
}

// =====================================================
// 11. APARTMENT INFO OUTPUT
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
    `[${row.apt}]${fuzzy
      ? " (유사 매칭)"
      : ""}`;

  addSys(
    `${title}\n\n` +
    `${info || "(등록된 내용이 없어요)"}`
  );

  renderSearchAgain();
}

// =====================================================
// 12. APARTMENT NAME / ALIAS SEARCH
// =====================================================

function findByName(input) {
  const key = normalize(input);

  if (!key) {
    return { type: "none" };
  }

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

  const candidates = new Set();

  // 최대 결과 수에 도달하면 반복 탐색 종료

  search:
  for (const [name, rows] of APT_INDEX) {
    if (
      !name.includes(key) &&
      !key.includes(name)
    ) {
      continue;
    }

    for (const row of rows) {
      candidates.add(row);

      if (
        candidates.size >=
        CONFIG.MAX_FUZZY_RESULTS
      ) {
        break search;
      }
    }
  }

  const matches = [...candidates];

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
// 13. UNIT SEARCH
// 초기 로딩 시 분석한 범위 사용
// =====================================================

function findAptByUnit(unitInput) {
  const unit = Number(
    String(unitInput)
      .replace(/[^\d]/g, "")
  );

  if (!Number.isSafeInteger(unit)) {
    return null;
  }

  for (const range of UNIT_RANGES) {
    if (
      unit >= range.start &&
      unit <= range.end
    ) {
      return range.apt;
    }
  }

  return null;
}

// =====================================================
// 14. INPUT SEARCH
// =====================================================

function handleSend() {
  if (!state.isLoaded) return;
  if (state.isLoading) return;
  if (state.isComposing) return;

  const msg = el.input.value.trim();

  // 공백만 입력했을 경우 전송 방지

  if (!msg) return;

  invalidateQuickButtons();

  state.selectedGu = null;
  state.selectedDong = null;

  addMe(msg);

  el.input.value = "";

  updateSendButton();

  // 705 또는 705호 검색

  if (/^\d+\s*호?$/.test(msg)) {
    const apt = findAptByUnit(msg);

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
// 15. GUIDED SEARCH
// =====================================================

function startGuided() {
  if (!state.isLoaded) return;

  state.selectedGu = null;
  state.selectedDong = null;

  addMe("선택해서 찾기");

  const gus = sortIfNeeded(
    [...GROUPS.keys()]
  );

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
      apts,
      pickApt
    )
  );
}

function pickApt(apt) {
  addMe(apt);

  const row = ROWS.find(item =>
    clean(item.gu) === state.selectedGu &&
    clean(item.dong) === state.selectedDong &&
    clean(item.apt) === apt
  );

  // 아파트 선택 즉시 정보 출력

  showApartmentInfo(row);
}

// =====================================================
// 16. HOME / NEXT SEARCH
// =====================================================

function renderHome() {
  addSys(
    "원하는 방식으로 조회하세요.\n\n" +

    "• 선택해서 찾기: 구 → 동 → 아파트\n" +

    "• 입력창에 아파트명(또는 별칭) 입력\n" +

    "• 하이투모로 호수만 입력 Ex) 705호 → 705\n\n" +

    "정보 등록은 관리자 인증 후 이용할 수 있습니다.",

    createQuickButtons(
      ["선택해서 찾기", "정보 등록"],
      (label, index) => {
        if (index === 0) {
          startGuided();
        } else {
          startAdminAuth();
        }
      }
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
// 16-A. ADMIN MANAGEMENT — V1.7.1
// 관리자 인증 / 신규 등록 / 기존 정보 수정
// =====================================================

const ADMIN_SESSION_TTL_MS = 10 * 60 * 1000;

let ADMIN_SESSION_TOKEN = null;
let ADMIN_SESSION_EXPIRES_AT = 0;
let ADMIN_DRAFT = null;

function createAdminElement(tag, className = "", text = null) {
  const node = document.createElement(tag);

  if (className) {
    node.className = className;
  }

  if (text !== null && text !== undefined) {
    node.textContent = String(text);
  }

  return node;
}

function createAdminPanel(title, description = "") {
  const panel = createAdminElement("section", "admin-panel");
  panel.setAttribute("aria-label", title);

  const heading = createAdminElement("div", "admin-panel__heading");
  heading.appendChild(
    createAdminElement("h2", "admin-panel__title", title)
  );

  if (description) {
    heading.appendChild(
      createAdminElement("p", "admin-panel__description", description)
    );
  }

  panel.appendChild(heading);
  return panel;
}

function createAdminButton(label, variant = "primary", onClick = null) {
  const button = createAdminElement(
    "button",
    `admin-btn admin-btn--${variant}`,
    label
  );

  button.type = "button";

  if (typeof onClick === "function") {
    button.addEventListener("click", onClick);
  }

  return button;
}

function setAdminView(panel) {
  invalidateQuickButtons();
  clearChat();
  el.chat.appendChild(panel);
  setInputEnabled(false);
  el.input.placeholder = "관리자 화면을 이용 중입니다.";
  scrollToBottom();
}

function addAdminMessage(panel, message, type = "error") {
  let box = panel.querySelector(".admin-message");

  if (!box) {
    box = createAdminElement("div", "admin-message");
    panel.appendChild(box);
  }

  box.className = `admin-message admin-message--${type}`;
  box.textContent = message;
}

function addAdminField(parent, labelText, options = {}) {
  const wrapper = createAdminElement("div", "admin-field");
  const id = `admin-field-${options.name || Math.random().toString(36).slice(2)}`;

  const label = createAdminElement("label", "admin-field__label", labelText);
  label.htmlFor = id;

  const isTextarea = options.multiline === true;
  const control = createAdminElement(
    isTextarea ? "textarea" : "input",
    "admin-input"
  );

  control.id = id;
  control.name = options.name || "";
  control.value = options.value ?? "";
  control.placeholder = options.placeholder || "";
  control.required = options.required === true;
  control.autocomplete = "off";

  if (isTextarea) {
    control.rows = options.rows || 5;
    control.spellcheck = false;
  } else {
    control.type = options.type || "text";
    control.autocapitalize = "off";
  }

  wrapper.appendChild(label);
  wrapper.appendChild(control);

  if (options.hint) {
    wrapper.appendChild(
      createAdminElement("p", "admin-field__hint", options.hint)
    );
  }

  if (Array.isArray(options.suggestions)) {
    const listId = `${id}-list`;
    const datalist = createAdminElement("datalist");
    datalist.id = listId;

    options.suggestions.forEach(value => {
      const option = createAdminElement("option");
      option.value = value;
      datalist.appendChild(option);
    });

    control.setAttribute("list", listId);
    wrapper.appendChild(datalist);
  }

  parent.appendChild(wrapper);

  return {
    wrapper,
    control,
    setSuggestions(values) {
      const list = wrapper.querySelector("datalist");
      if (!list) return;

      list.replaceChildren();

      values.forEach(value => {
        const option = createAdminElement("option");
        option.value = value;
        list.appendChild(option);
      });
    },
  };
}

function getSheetValues(field, guFilter = null) {
  const values = ROWS
    .filter(row => {
      if (guFilter && clean(row.gu) !== guFilter) {
        return false;
      }

      return clean(row[field]) !== "";
    })
    .map(row => clean(row[field]));

  return sortIfNeeded(uniq(values));
}

function adminSessionIsValid() {
  return Boolean(
    ADMIN_SESSION_TOKEN &&
    Date.now() < ADMIN_SESSION_EXPIRES_AT
  );
}

function returnToHomeFromAdmin() {
  ADMIN_SESSION_TOKEN = null;
  ADMIN_SESSION_EXPIRES_AT = 0;
  ADMIN_DRAFT = null;

  clearChat();
  renderHome();
  setInputEnabled(state.isLoaded);
}

function startAdminAuth() {
  ADMIN_SESSION_TOKEN = null;
  ADMIN_SESSION_EXPIRES_AT = 0;
  ADMIN_DRAFT = null;
  renderAdminAuth();
}

function renderAdminAuth(message = "") {
  const panel = createAdminPanel(
    "관리자 인증",
    "정보 등록 및 수정을 위해 관리자 코드를 입력하세요."
  );

  const form = createAdminElement("form", "admin-form");
  const codeField = addAdminField(form, "관리자 코드", {
    name: "adminCode",
    type: "password",
    required: true,
    placeholder: "관리자 코드를 입력하세요.",
    hint: "인증 정보는 브라우저 주소에 노출되지 않습니다.",
  });

  codeField.control.autocomplete = "current-password";

  const actions = createAdminElement("div", "admin-actions");
  const submit = createAdminButton("인증하기", "primary");
  submit.type = "submit";

  const cancel = createAdminButton("취소", "secondary", () => {
    returnToHomeFromAdmin();
  });

  actions.append(submit, cancel);
  form.appendChild(actions);
  panel.appendChild(form);

  if (message) {
    addAdminMessage(panel, message, "error");
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();

    const code = codeField.control.value.trim();

    if (!code) {
      addAdminMessage(panel, "관리자 코드를 입력해 주세요.");
      codeField.control.focus();
      return;
    }

    submit.disabled = true;
    submit.textContent = "인증 중...";

    try {
      const result = await adminApiRequest({
        action: "auth",
        code,
      });

      ADMIN_SESSION_TOKEN = result.token;
      ADMIN_SESSION_EXPIRES_AT =
        Date.now() + (Number(result.expiresIn) || 600) * 1000;

      renderAdminMenu("관리자 인증이 완료되었습니다.");
    } catch (error) {
      const messages = {
        INVALID_ADMIN_CODE: "관리자 코드가 올바르지 않습니다.",
        ADMIN_CODE_NOT_CONFIGURED:
          "서버에 관리자 코드가 설정되지 않았습니다. Apps Script 설정을 확인해 주세요.",
        API_NOT_JSON:
          "서버 응답을 확인할 수 없습니다. Apps Script 웹 앱 배포 설정을 확인해 주세요.",
        REQUEST_TIMEOUT:
          "서버 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.",
      };

      addAdminMessage(
        panel,
        messages[error.message] || `인증에 실패했습니다: ${error.message}`
      );

      submit.disabled = false;
      submit.textContent = "인증하기";
      codeField.control.focus();
    }
  });

  setAdminView(panel);
  codeField.control.focus({ preventScroll: true });
}

async function adminApiRequest(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(SHEET_API, {
      method: "POST",
      headers: {
        // text/plain은 브라우저의 불필요한 CORS preflight를 피하기 위한 설정
        "Content-Type": "text/plain;charset=UTF-8",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "follow",
      signal: controller.signal,
    });

    let result;

    try {
      result = await response.json();
    } catch {
      throw new Error("API_NOT_JSON");
    }

    if (!response.ok) {
      throw new Error(`HTTP_${response.status}`);
    }

    if (!result || result.ok !== true) {
      throw new Error(
        result && result.error
          ? String(result.error)
          : "UNKNOWN_SERVER_ERROR"
      );
    }

    return result;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("REQUEST_TIMEOUT");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function requireAdminSession() {
  if (adminSessionIsValid()) {
    return true;
  }

  renderAdminAuth("관리자 인증 시간이 만료되었습니다. 다시 인증해 주세요.");
  return false;
}

function renderAdminMenu(message = "") {
  const panel = createAdminPanel(
    "정보 관리",
    "등록하거나 기존에 저장된 아파트 정보를 수정할 수 있습니다."
  );

  const createButton = createAdminElement(
    "button",
    "admin-menu-btn"
  );
  createButton.type = "button";
  createButton.append(
    createAdminElement("span", "admin-menu-btn__title", "신규 정보 등록"),
    createAdminElement(
      "span",
      "admin-menu-btn__description",
      "새로운 아파트 및 시설 정보를 Google Sheets에 추가합니다."
    )
  );
  createButton.addEventListener("click", renderAdminCreateForm);

  const editButton = createAdminElement(
    "button",
    "admin-menu-btn"
  );
  editButton.type = "button";
  editButton.append(
    createAdminElement("span", "admin-menu-btn__title", "기존 정보 수정"),
    createAdminElement(
      "span",
      "admin-menu-btn__description",
      "아파트명 또는 별칭으로 검색해 등록된 내용을 수정합니다."
    )
  );
  editButton.addEventListener("click", renderAdminEditSearch);

  const actions = createAdminElement("div", "admin-actions");
  actions.appendChild(
    createAdminButton("관리자 종료", "secondary", returnToHomeFromAdmin)
  );

  panel.append(createButton, editButton, actions);

  if (message) {
    addAdminMessage(panel, message, "success");
  }

  setAdminView(panel);
}

function appendAdminPreview(parent, label, value) {
  const item = createAdminElement("div", "admin-preview-item");
  item.appendChild(
    createAdminElement("div", "admin-preview-item__label", label)
  );

  const content = createAdminElement("pre", "admin-preview-item__value");
  content.textContent = value === "" || value === null || value === undefined
    ? "(미입력)"
    : String(value);

  item.appendChild(content);
  parent.appendChild(item);
}

function hasDuplicateAdminRecord(record, excludedRow = null) {
  const gu = normalize(record.gu);
  const dong = normalize(record.dong);
  const apt = normalize(record.apt);

  return ROWS.some(row => {
    if (excludedRow && row === excludedRow) {
      return false;
    }

    return (
      normalize(row.gu) === gu &&
      normalize(row.dong) === dong &&
      normalize(row.apt) === apt
    );
  });
}

function renderAdminCreateForm() {
  if (!requireAdminSession()) return;

  const panel = createAdminPanel(
    "신규 정보 등록",
    "입력한 정보는 기존 data 시트의 A~E열 구조에 맞춰 저장됩니다."
  );

  const form = createAdminElement("form", "admin-form");

  const guField = addAdminField(form, "구", {
    name: "gu",
    required: true,
    placeholder: "예: 서구",
    suggestions: getSheetValues("gu"),
  });

  const dongField = addAdminField(form, "동", {
    name: "dong",
    required: true,
    placeholder: "예: 덕이동",
    suggestions: getSheetValues("dong"),
  });

  guField.control.addEventListener("input", () => {
    const selectedGu = guField.control.value.trim();
    const options = selectedGu
      ? getSheetValues("dong", selectedGu)
      : getSheetValues("dong");

    dongField.setSuggestions(options);
  });

  const aptField = addAdminField(form, "아파트명 / 시설명", {
    name: "apt",
    required: true,
    placeholder: "아파트 또는 시설 이름",
  });

  const infoField = addAdminField(form, "상세 정보", {
    name: "details",
    multiline: true,
    rows: 6,
    required: true,
    placeholder: "조회 화면에 표시할 상세 정보를 입력하세요.",
  });

  const aliasField = addAdminField(form, "별칭 및 호수 범위 (선택)", {
    name: "aliases",
    placeholder: "예: 하이파크 1,하파 1,701-710",
    hint: "여러 별칭은 쉼표(,)로 구분합니다.",
  });

  const actions = createAdminElement("div", "admin-actions");
  const submit = createAdminButton("등록 내용 확인하기", "primary");
  submit.type = "submit";

  const cancel = createAdminButton("취소", "secondary", () => renderAdminMenu());
  actions.append(submit, cancel);
  form.appendChild(actions);
  panel.appendChild(form);

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (!form.reportValidity()) return;
    if (!requireAdminSession()) return;

    if (!infoField.control.value.trim()) {
      addAdminMessage(panel, "상세 정보를 입력해 주세요.");
      infoField.control.focus();
      return;
    }

    const record = {
      gu: guField.control.value.trim(),
      dong: dongField.control.value.trim(),
      apt: aptField.control.value.trim(),
      info: infoField.control.value,
      aliases: aliasField.control.value.trim(),
    };

    if (hasDuplicateAdminRecord(record)) {
      addAdminMessage(
        panel,
        "동일한 구·동·아파트명이 이미 등록되어 있습니다. 기존 정보 수정 메뉴를 이용해 주세요."
      );
      return;
    }

    ADMIN_DRAFT = {
      type: "create",
      record,
    };

    renderAdminConfirm(ADMIN_DRAFT, () => setAdminView(panel));
  });

  setAdminView(panel);
}

function renderAdminEditSearch() {
  if (!requireAdminSession()) return;

  const panel = createAdminPanel(
    "기존 정보 수정",
    "수정할 아파트명 또는 별칭을 입력하세요."
  );

  const form = createAdminElement("form", "admin-form");
  const searchField = addAdminField(form, "검색어", {
    name: "query",
    required: true,
    placeholder: "아파트명 또는 별칭",
  });

  const actions = createAdminElement("div", "admin-actions");
  const submit = createAdminButton("검색하기", "primary");
  submit.type = "submit";

  const cancel = createAdminButton("관리 메뉴", "secondary", () => renderAdminMenu());
  actions.append(submit, cancel);
  form.appendChild(actions);
  panel.appendChild(form);

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (!form.reportValidity()) return;

    const query = searchField.control.value.trim();
    const result = findByName(query);

    if (result.type === "hit") {
      renderAdminEditForm(result.row);
      return;
    }

    if (result.type === "candidates") {
      renderAdminEditCandidates(result.candidates);
      return;
    }

    addAdminMessage(
      panel,
      "일치하는 정보를 찾지 못했습니다. 아파트명 또는 별칭을 확인해 주세요."
    );
  });

  setAdminView(panel);
  searchField.control.focus({ preventScroll: true });
}

function renderAdminEditCandidates(candidates) {
  if (!requireAdminSession()) return;

  const panel = createAdminPanel(
    "수정 대상 선택",
    "검색 결과가 여러 개입니다. 수정할 항목을 선택하세요."
  );

  candidates.forEach(row => {
    const location = [
      clean(row.gu),
      clean(row.dong),
    ].filter(Boolean).join(" ");

    const suffix = row._rowNumber
      ? ` · ${row._rowNumber}행`
      : "";

    const button = createAdminElement("button", "admin-menu-btn");
    button.type = "button";
    button.append(
      createAdminElement(
        "span",
        "admin-menu-btn__title",
        `${clean(row.apt)}${suffix}`
      ),
      createAdminElement(
        "span",
        "admin-menu-btn__description",
        location || "위치 정보 없음"
      )
    );

    button.addEventListener("click", () => {
      renderAdminEditForm(row);
    });

    panel.appendChild(button);
  });

  const actions = createAdminElement("div", "admin-actions");
  actions.append(
    createAdminButton("다시 검색", "secondary", renderAdminEditSearch),
    createAdminButton("관리 메뉴", "secondary", () => renderAdminMenu())
  );
  panel.appendChild(actions);

  setAdminView(panel);
}

function renderAdminEditForm(row) {
  if (!requireAdminSession()) return;

  const original = {
    _rowNumber: row._rowNumber ?? null,
    // 서버의 원본 행 일치 검사를 위해 셀 값을 임의로 trim하지 않습니다.
    gu: String(row.gu ?? ""),
    dong: String(row.dong ?? ""),
    apt: String(row.apt ?? ""),
    info: String(row.info ?? row.txt ?? ""),
    aliases: String(row.aliases ?? ""),
  };

  const panel = createAdminPanel(
    "기존 정보 수정",
    `수정 대상: ${clean(original.apt)} · ${clean(original.gu)} ${clean(original.dong)}`
  );

  const form = createAdminElement("form", "admin-form");

  const guField = addAdminField(form, "구", {
    name: "gu",
    required: true,
    value: clean(original.gu),
    suggestions: getSheetValues("gu"),
  });

  const dongField = addAdminField(form, "동", {
    name: "dong",
    required: true,
    value: clean(original.dong),
    suggestions: getSheetValues("dong", clean(original.gu)),
  });

  guField.control.addEventListener("input", () => {
    const selectedGu = guField.control.value.trim();
    dongField.setSuggestions(
      selectedGu
        ? getSheetValues("dong", selectedGu)
        : getSheetValues("dong")
    );
  });

  const aptField = addAdminField(form, "아파트명 / 시설명", {
    name: "apt",
    required: true,
    value: clean(original.apt),
  });

  const detailsField = addAdminField(form, "상세 정보", {
    name: "details",
    multiline: true,
    rows: 7,
    value: original.info,
    placeholder: "상세 정보를 입력하세요.",
    required: true,
  });

  const aliasesField = addAdminField(form, "별칭 및 호수 범위", {
    name: "aliases",
    value: clean(original.aliases),
    placeholder: "여러 별칭은 쉼표로 구분",
  });

  const actions = createAdminElement("div", "admin-actions");
  const submit = createAdminButton("수정 내용 확인하기", "primary");
  submit.type = "submit";

  const cancel = createAdminButton("검색으로 돌아가기", "secondary", renderAdminEditSearch);
  actions.append(submit, cancel);
  form.appendChild(actions);
  panel.appendChild(form);

  form.addEventListener("submit", event => {
    event.preventDefault();

    if (!form.reportValidity()) return;
    if (!requireAdminSession()) return;

    if (!detailsField.control.value.trim()) {
      addAdminMessage(panel, "상세 정보를 입력해 주세요.");
      detailsField.control.focus();
      return;
    }

    const record = {
      gu: guField.control.value.trim(),
      dong: dongField.control.value.trim(),
      apt: aptField.control.value.trim(),
      info: detailsField.control.value,
      aliases: aliasesField.control.value.trim(),
    };

    if (hasDuplicateAdminRecord(record, row)) {
      addAdminMessage(
        panel,
        "같은 구·동·아파트명이 다른 행에 이미 존재합니다. 중복 여부를 확인해 주세요."
      );
      return;
    }

    ADMIN_DRAFT = {
      type: "update",
      original,
      record,
    };

    renderAdminConfirm(ADMIN_DRAFT, () => setAdminView(panel));
  });

  setAdminView(panel);
}

function getAdminRecordFields(record) {
  return [
    ["구", "gu"],
    ["동", "dong"],
    ["아파트명", "apt"],
    ["상세 정보", "info"],
    ["별칭", "aliases"],
  ];
}

function renderAdminConfirm(draft, returnToForm, errorMessage = "") {
  if (!requireAdminSession()) return;

  const isUpdate = draft.type === "update";

  const panel = createAdminPanel(
    isUpdate ? "수정 내용 확인" : "등록 내용 확인",
    isUpdate
      ? "변경된 항목을 확인한 후 저장하세요."
      : "아래 내용이 Google Sheets에 새 행으로 추가됩니다."
  );

  if (isUpdate) {
    let changedCount = 0;

    getAdminRecordFields(draft.record).forEach(([label, key]) => {
      const before = String(draft.original[key] ?? "");
      const after = String(draft.record[key] ?? "");

      if (before === after) return;

      changedCount += 1;

      const diff = createAdminElement("div", "admin-diff");
      diff.appendChild(
        createAdminElement("div", "admin-diff__label", label)
      );

      const oldValue = createAdminElement("pre", "admin-diff__before");
      oldValue.textContent = before || "(미입력)";

      const newValue = createAdminElement("pre", "admin-diff__after");
      newValue.textContent = after || "(미입력)";

      diff.append(
        createAdminElement("div", "admin-diff__caption", "수정 전"),
        oldValue,
        createAdminElement("div", "admin-diff__caption", "수정 후"),
        newValue
      );

      panel.appendChild(diff);
    });

    if (changedCount === 0) {
      addAdminMessage(panel, "변경된 내용이 없습니다.", "info");
    }
  } else {
    getAdminRecordFields(draft.record).forEach(([label, key]) => {
      appendAdminPreview(panel, label, draft.record[key]);
    });
  }

  const status = createAdminElement("div", "admin-message");
  if (errorMessage) {
    status.className = "admin-message admin-message--error";
    status.textContent = errorMessage;
  }

  panel.appendChild(status);

  const actions = createAdminElement("div", "admin-actions");
  const save = createAdminButton(
    isUpdate ? "최종 수정하기" : "최종 등록하기",
    "primary"
  );

  const edit = createAdminButton(
    "내용 수정하기",
    "secondary",
    () => {
      if (!requireAdminSession()) return;
      returnToForm();
    }
  );

  const cancel = createAdminButton(
    "관리 메뉴",
    "secondary",
    () => renderAdminMenu()
  );

  if (isUpdate) {
    const hasChanges = getAdminRecordFields(draft.record).some(
      ([, key]) =>
        String(draft.original[key] ?? "") !==
        String(draft.record[key] ?? "")
    );

    save.disabled = !hasChanges;
  }

  save.addEventListener("click", async () => {
    if (!requireAdminSession()) return;

    if (save.disabled) return;
    save.disabled = true;
    edit.disabled = true;
    cancel.disabled = true;
    save.textContent = "저장 중...";

    try {
      const payload = isUpdate
        ? {
            action: "update",
            token: ADMIN_SESSION_TOKEN,
            original: draft.original,
            record: draft.record,
          }
        : {
            action: "create",
            token: ADMIN_SESSION_TOKEN,
            record: draft.record,
          };

      const result = await adminApiRequest(payload);

      if (result.row) {
        applyAdminSavedRow(result.row, draft.type, draft.original);
      }

      ADMIN_DRAFT = null;

      const successMessage = isUpdate
        ? "기존 정보가 정상적으로 수정되었습니다."
        : "새로운 정보가 정상적으로 등록되었습니다.";

      renderAdminMenu(
        `${successMessage} 검색 데이터도 갱신했습니다.`
      );
    } catch (error) {
      if (error.message === "SESSION_EXPIRED") {
        renderAdminAuth(
          "관리자 인증 시간이 만료되었습니다. 다시 인증한 후 저장해 주세요."
        );
        return;
      }

      const messages = {
        DUPLICATE_RECORD:
          "동일한 구·동·아파트명이 이미 등록되어 있습니다.",
        ROW_CONFLICT:
          "원본 데이터가 다른 곳에서 변경되었습니다. 최신 정보를 다시 불러와 주세요.",
        INVALID_RECORD:
          "필수 항목이나 입력 길이를 확인해 주세요.",
        SHEET_NOT_FOUND:
          "data 시트를 찾지 못했습니다.",
        INVALID_HEADERS:
          "시트의 헤더를 확인해 주세요. gu, dong, apt, info, aliases가 필요합니다.",
        REQUEST_TIMEOUT:
          "서버 응답 시간이 초과되었습니다. 저장 여부를 확인한 뒤 다시 시도해 주세요.",
        API_NOT_JSON:
          "서버 응답을 JSON으로 읽지 못했습니다. Apps Script 배포 설정을 확인해 주세요.",
      };

      status.className = "admin-message admin-message--error";
      status.textContent =
        messages[error.message] ||
        `저장에 실패했습니다: ${error.message}`;

      save.disabled = false;
      edit.disabled = false;
      cancel.disabled = false;
      save.textContent = isUpdate ? "최종 수정하기" : "최종 등록하기";
    }
  });

  actions.append(save, edit, cancel);
  panel.appendChild(actions);

  setAdminView(panel);
}

function originalRowMatches(row, original) {
  if (!row || !original) return false;

  if (
    original._rowNumber !== null &&
    original._rowNumber !== undefined &&
    row._rowNumber !== undefined
  ) {
    return Number(row._rowNumber) === Number(original._rowNumber);
  }

  return (
    clean(row.gu) === clean(original.gu) &&
    clean(row.dong) === clean(original.dong) &&
    clean(row.apt) === clean(original.apt) &&
    String(row.info ?? row.txt ?? "") === String(original.info ?? "") &&
    clean(row.aliases) === clean(original.aliases)
  );
}

function applyAdminSavedRow(savedRow, action, original = null) {
  const normalizedRow = {
    gu: clean(savedRow.gu),
    dong: clean(savedRow.dong),
    apt: clean(savedRow.apt),
    info: String(savedRow.info ?? ""),
    aliases: clean(savedRow.aliases),
    _rowNumber: savedRow._rowNumber ?? null,
  };

  if (action === "create") {
    ROWS.push(normalizedRow);
  } else {
    let index = ROWS.findIndex(row =>
      originalRowMatches(row, original)
    );

    if (index < 0 && normalizedRow._rowNumber !== null) {
      index = ROWS.findIndex(row =>
        Number(row._rowNumber) === Number(normalizedRow._rowNumber)
      );
    }

    if (index >= 0) {
      ROWS[index] = normalizedRow;
    } else {
      ROWS.push(normalizedRow);
    }
  }

  const indexes = buildIndexes(ROWS);

  APT_INDEX = indexes.aptIndex;
  GROUPS = indexes.groups;
  UNIT_RANGES = indexes.unitRanges;
}

// =====================================================
// END ADMIN MANAGEMENT
// =====================================================


// =====================================================
// 17. EVENT DELEGATION
// =====================================================

function handleChatClick(event) {
  const button = event.target.closest?.(
    "button"
  );

  if (!button || button.disabled) return;

  if (!el.chat.contains(button)) return;

  // 데이터 다시 연결

  if (button.classList.contains("retry-btn")) {
    if (state.isLoading) return;

    button.disabled = true;

    startDataLoad();

    return;
  }

  // 선택 버튼

  if (!button.classList.contains("qbtn")) {
    return;
  }

  if (!state.isLoaded) return;
  if (state.isLoading) return;

  const action = BUTTON_ACTIONS.get(button);

  if (!action) return;

  if (action.flowId !== state.flowId) return;

  invalidateQuickButtons();

  action.onClick(
    action.label,
    action.index
  );
}

// =====================================================
// 18. INPUT EVENTS
// =====================================================

function bindEvents() {
  el.chat.addEventListener(
    "click",
    handleChatClick
  );

  el.send.addEventListener(
    "click",
    handleSend
  );

  el.input.addEventListener(
    "input",
    updateSendButton
  );

  // 한글 입력 조합 시작

  el.input.addEventListener(
    "compositionstart",

    () => {
      state.isComposing = true;

      updateSendButton();
    }
  );

  // 한글 입력 조합 완료

  el.input.addEventListener(
    "compositionend",

    () => {
      state.isComposing = false;

      updateSendButton();
    }
  );

  // 키보드 Enter 검색

  el.input.addEventListener(
    "keydown",

    event => {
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
    }
  );

  // 백그라운드에서 복귀했을 때
  // 반응형 레이아웃 확인

  document.addEventListener(
    "visibilitychange",

    () => {
      if (!document.hidden) {
        scheduleResponsiveLayout();
      }
    }
  );
}

// =====================================================
// 19. BOOT
// =====================================================

function boot() {
  if (!initializeDOM()) return;

  console.info(
    `[APT PASS] V${CONFIG.VERSION} 초기화`
  );

  bindEvents();

  initializeResponsiveLayout();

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
// END — APT PASS V1.7.1 ADMIN MANAGEMENT
// =====================================================
