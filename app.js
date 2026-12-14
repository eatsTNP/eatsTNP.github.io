
<!doctype html>
<html lang="ko">

<head>

  <meta charset="utf-8">

  <meta
    name="viewport"
    content="width=device-width, initial-scale=1, viewport-fit=cover"
  >

  <meta name="theme-color" content="#090909">
  <meta name="color-scheme" content="dark">

  <title>APT PASS</title>

  <link
    rel="stylesheet"
    href="./styles.css?v=1.6.0"
  >

  <script
    src="./app.js?v=1.6.0"
    defer
  ></script>

</head>

<body>

  <main class="app">

    <!-- 상단 헤더 -->

    <header class="topbar">

      <div class="header-main">

        <div class="brand-sub">
          APT PASS
        </div>

        <div class="brand-description">
          APARTMENT PASS SYSTEM
        </div>

      </div>

      <div class="header-status">

        <div
          id="connectionStatus"
          class="connection-status"
          data-state="loading"
          role="status"
        >

          <span
            class="status-dot"
            aria-hidden="true"
          ></span>

          <span id="connectionText">
            연결 중
          </span>

        </div>

      </div>

    </header>

    <!-- 날짜 -->

    <div
      id="datePill"
      class="date-pill"
    ></div>

    <!-- 채팅 영역 -->

    <section
      id="chat"
      class="chat"
      aria-label="채팅 영역"
      aria-live="polite"
      aria-relevant="additions"
    ></section>

    <!-- 하단 입력창 -->

    <footer class="composer">

      <input
        id="input"
        class="composer__input"
        type="text"
        placeholder="데이터 연결을 기다려 주세요."
        aria-label="검색어"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="send"
        disabled
      >

      <button
        id="send"
        class="send-btn"
        type="button"
        aria-label="전송"
        disabled
      >

        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >

          <path d="M3 3L22 12L3 21L7 12L3 3Z"/>

        </svg>

      </button>

    </footer>

  </main>

  <noscript>
    APT PASS를 사용하려면 JavaScript를 활성화해 주세요.
  </noscript>

</body>

</html>