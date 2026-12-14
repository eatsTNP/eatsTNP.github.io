
// =====================================================
// APT PASS — V1.6 OPTIMIZED
// Responsive Layout / Performance / Stability
// V1.4.1 Data Loading Compatibility
// =====================================================

"use strict";

// =====================================================
// 0. CONFIG
// =====================================================

const SHEET_API = "https://script.google.com/macros/s/AKfycbw_AfAAhUooWjVX0Jyne0B9M9_PdUHvg8UeKMNR05M1-A_J2SjHa9zwKrwpSdGsTR3tlw/exec";

const CONFIG = Object.freeze({

  VERSION: "1.6.0",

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
    "datePill",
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

function formatKoreanDate(d = new Date()) {

  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;

}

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

  const restoreFocus = buttons.includes(focused);

  const fragment =

    document.createDocumentFragment();

  for (const items of rows) {

    const row = document.createElement("div");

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

  const notice = document.createElement("div");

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

  const notice = renderLoadNotice("success");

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

      error.name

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

    createQuickButtons(apts, pickApt)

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

  el.input.addEventListener(

    "compositionstart",

    () => {

      state.isComposing = true;

      updateSendButton();

    }

  );

  el.input.addEventListener(

    "compositionend",

    () => {

      state.isComposing = false;

      updateSendButton();

    }

  );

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

  // 백그라운드에서 복귀했을 때 날짜 갱신

  document.addEventListener(

    "visibilitychange",

    () => {

      if (!document.hidden) {

        el.datePill.textContent =

          formatKoreanDate();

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

  el.datePill.textContent =

    formatKoreanDate();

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
// END — APT PASS V1.6 OPTIMIZED
// =====================================================
