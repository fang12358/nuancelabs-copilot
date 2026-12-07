(() => {
  if (window.__NUANCELABS_COPILOT_LOADED__) {
    const existingHost = document.getElementById('nlc-copilot-host');
    if (existingHost) existingHost.style.display = 'block';
    return;
  }
  window.__NUANCELABS_COPILOT_LOADED__ = true;

  const HOST_ID = 'nlc-copilot-host';
  const STORAGE_SELECTOR_KEY = `subtitleSelector:${window.location.hostname}`;

  const state = {
    minimized: false,
    paused: false,
    picking: false,
    loading: false,
    tutorText: '',
    tutorSummaryZh: '',
    replies: [],
    prevReply: null,
    history: [],
    lastProcessedText: '',
    lastUserText: '',
    selector: '',
    debounceMs: 650,
    error: ''
  };

  let subtitleObserver = null;
  let observedElement = null;
  let debounceTimer = null;
  let pickerHoveredEl = null;
  let pickerBannerEl = null;
  let activePort = null;

  const host = document.createElement('div');
  host.id = HOST_ID;
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483646;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    * {
      box-sizing: border-box;
    }
    .panel {
      width: 400px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 32px);
      display: flex;
      flex-direction: column;
      background: rgba(11, 15, 23, 0.94);
      backdrop-filter: blur(20px) saturate(140%);
      -webkit-backdrop-filter: blur(20px) saturate(140%);
      color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 18px;
      box-shadow:
        0 24px 60px rgba(0, 0, 0, 0.55),
        inset 0 1px 0 rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .panel.minimized {
      width: auto;
      border-radius: 999px;
    }
    .header {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 100%);
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      cursor: move;
      user-select: none;
      gap: 8px;
    }
    .panel.minimized .header {
      border-bottom: none;
      padding: 8px 14px;
    }
    .title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
      flex-shrink: 0;
      box-shadow: 0 0 10px rgba(16, 185, 129, 0.8);
    }
    .dot.paused {
      background: #64748b;
      box-shadow: none;
    }
    .dot.loading {
      background: #38bdf8;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.9);
      animation: pulse 0.9s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.25); opacity: 0.45; }
    }
    .title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: #f8fafc;
      white-space: nowrap;
    }
    .status-pill {
      font-size: 11px;
      font-weight: 500;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.25);
      color: #6ee7b7;
      white-space: nowrap;
    }
    .status-pill.thinking {
      background: rgba(56, 189, 248, 0.14);
      border-color: rgba(56, 189, 248, 0.3);
      color: #7dd3fc;
    }
    .status-pill.paused {
      background: rgba(100, 116, 139, 0.18);
      border-color: rgba(148, 163, 184, 0.2);
      color: #94a3b8;
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .icon-btn {
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
      border-radius: 8px;
      height: 26px;
      padding: 0 8px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;
    }
    .icon-btn:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.18);
    }
    .icon-btn.active {
      background: rgba(245, 158, 11, 0.16);
      border-color: rgba(245, 158, 11, 0.4);
      color: #fcd34d;
    }
    .icon-btn.close:hover {
      background: rgba(239, 68, 68, 0.22);
      border-color: rgba(239, 68, 68, 0.45);
      color: #fca5a5;
    }
    .body {
      flex: 1 1 auto;
      min-height: 0;
      padding: 12px 14px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .body::-webkit-scrollbar {
      width: 5px;
    }
    .body::-webkit-scrollbar-thumb {
      background: rgba(148, 163, 184, 0.25);
      border-radius: 999px;
    }
    .panel.minimized .body,
    .panel.minimized .footer {
      display: none;
    }
    .pick-btn {
      width: 100%;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #94a3b8;
      border-radius: 10px;
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .pick-btn:hover {
      color: #f8fafc;
      background: rgba(255, 255, 255, 0.08);
    }
    .pick-btn.active {
      background: rgba(16, 185, 129, 0.15);
      color: #6ee7b7;
      font-weight: 600;
      border-color: rgba(16, 185, 129, 0.35);
    }
    .tutor-strip {
      position: relative;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-left: 3px solid #38bdf8;
      border-radius: 10px;
      padding: 9px 11px;
    }
    .section-label {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #64748b;
      margin-bottom: 4px;
    }
    .mini-link {
      color: #38bdf8;
      background: none;
      border: none;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      padding: 0;
    }
    .mini-link:hover {
      color: #7dd3fc;
      text-decoration: underline;
    }
    .tutor-en {
      font-size: 18px;
      font-weight: 500;
      line-height: 1.45;
      color: #e2e8f0;
    }
    .tutor-zh {
      font-size: 14px;
      color: #fbbf24;
      margin-top: 5px;
      line-height: 1.45;
    }
    .empty-hint {
      font-size: 12px;
      color: #94a3b8;
      line-height: 1.5;
    }
    .error-box {
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #fca5a5;
      border-radius: 10px;
      padding: 8px 10px;
      font-size: 12px;
      line-height: 1.45;
    }
    .replies-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .reply-card {
      background: linear-gradient(180deg, rgba(30, 41, 59, 0.65) 0%, rgba(15, 23, 42, 0.72) 100%);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 11px 12px;
      transition: border-color 0.15s ease, transform 0.12s ease, background 0.15s ease;
    }
    .reply-card:hover {
      border-color: rgba(56, 189, 248, 0.45);
      transform: translateY(-1px);
    }
    .reply-card.used {
      border-color: rgba(16, 185, 129, 0.6);
      background: rgba(16, 185, 129, 0.1);
    }
    .reply-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      gap: 8px;
    }
    .reply-tag {
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      letter-spacing: 0.02em;
    }
    .reply-tag.t0 {
      background: rgba(16, 185, 129, 0.16);
      color: #6ee7b7;
    }
    .reply-tag.t1 {
      background: rgba(56, 189, 248, 0.16);
      color: #7dd3fc;
    }
    .reply-tag.t2 {
      background: rgba(167, 139, 250, 0.16);
      color: #c4b5fd;
    }
    .reply-actions {
      display: flex;
      gap: 5px;
    }
    .card-btn {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
      transition: all 0.12s ease;
    }
    .card-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }
    .reply-en {
      font-size: 18px;
      font-weight: 600;
      line-height: 1.45;
      color: #ffffff;
      letter-spacing: -0.01em;
      user-select: text;
    }
    .reply-zh {
      font-size: 15px;
      color: #cbd5e1;
      margin-top: 6px;
      line-height: 1.42;
    }
    .prev-card {
      background: rgba(255, 255, 255, 0.025);
      border: 1px dashed rgba(255, 255, 255, 0.12);
      border-radius: 11px;
      padding: 9px 11px;
    }
    .prev-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
    }
    .prev-label {
      font-size: 11px;
      color: #64748b;
      font-weight: 500;
    }
    .prev-en {
      font-size: 15px;
      font-weight: 500;
      color: #cbd5e1;
      line-height: 1.4;
      user-select: text;
    }
    .prev-zh {
      font-size: 13px;
      color: #94a3b8;
      margin-top: 3px;
      line-height: 1.35;
    }
    .skeleton {
      height: 72px;
      border-radius: 12px;
      background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.07) 50%, rgba(255,255,255,0.03) 75%);
      background-size: 200% 100%;
      animation: shimmer 1.2s infinite;
    }
    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .footer {
      flex-shrink: 0;
      padding: 10px 14px 12px;
      border-top: 1px solid rgba(255, 255, 255, 0.07);
      background: rgba(11, 15, 23, 0.98);
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .hint-input {
      flex: 1;
      min-width: 0;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #f8fafc;
      border-radius: 10px;
      padding: 8px 11px;
      font-size: 12px;
      outline: none;
      transition: border-color 0.15s;
    }
    .hint-input::placeholder {
      color: #64748b;
    }
    .hint-input:focus {
      border-color: #38bdf8;
      background: rgba(255, 255, 255, 0.08);
    }
    .send-btn {
      background: linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%);
      border: none;
      color: #ffffff;
      border-radius: 10px;
      height: 34px;
      padding: 0 14px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
      transition: filter 0.15s;
    }
    .send-btn:hover {
      filter: brightness(1.1);
    }
  `;

  const container = document.createElement('div');
  container.className = 'panel';
  container.innerHTML = `
    <div class="header" id="nlc-drag-handle">
      <div class="title-wrap">
        <span class="dot" id="nlc-dot"></span>
        <span class="title">口语提词器</span>
        <span class="status-pill" id="nlc-status">待选择字幕</span>
      </div>
      <div class="header-actions">
        <button class="icon-btn" id="nlc-btn-pause" title="暂停/恢复自动识别">暂停</button>
        <button class="icon-btn" id="nlc-btn-settings" title="API 设置">⚙️</button>
        <button class="icon-btn" id="nlc-btn-min" title="最小化/展开">—</button>
        <button class="icon-btn close" id="nlc-btn-close" title="关闭悬浮窗">✕</button>
      </div>
    </div>
    <div class="body">
      <button class="pick-btn" id="nlc-btn-pick">🎯 选取 / 重新锁定字幕区域</button>

      <div class="tutor-strip">
        <div class="section-label">
          <span>外教刚刚说</span>
          <button class="mini-link" id="nlc-btn-regen">↻ 重新生成</button>
        </div>
        <div id="nlc-tutor-content" class="empty-hint">
          请点击上方「🎯 选取 / 重新锁定字幕区域」点一下字幕框，或直接输入你想说的中文。
        </div>
      </div>

      <div id="nlc-error" class="error-box" style="display:none;"></div>
      <div id="nlc-replies" class="replies-list"></div>
      <div id="nlc-prev-reply"></div>
    </div>
    <div class="footer">
      <input class="hint-input" id="nlc-hint-input" type="text" placeholder="想说中文？输入意思回车，帮你变简单英语..." />
      <button class="send-btn" id="nlc-btn-send">翻译</button>
    </div>
  `;

  shadow.appendChild(style);
  shadow.appendChild(container);

  const elDot = shadow.getElementById('nlc-dot');
  const elStatus = shadow.getElementById('nlc-status');
  const elBtnPause = shadow.getElementById('nlc-btn-pause');
  const elBtnSettings = shadow.getElementById('nlc-btn-settings');
  const elBtnMin = shadow.getElementById('nlc-btn-min');
  const elBtnClose = shadow.getElementById('nlc-btn-close');
  const elBtnPick = shadow.getElementById('nlc-btn-pick');
  const elBtnRegen = shadow.getElementById('nlc-btn-regen');
  const elTutorContent = shadow.getElementById('nlc-tutor-content');
  const elError = shadow.getElementById('nlc-error');
  const elReplies = shadow.getElementById('nlc-replies');
  const elPrevReply = shadow.getElementById('nlc-prev-reply');
  const elHintInput = shadow.getElementById('nlc-hint-input');
  const elBtnSend = shadow.getElementById('nlc-btn-send');
  const elDragHandle = shadow.getElementById('nlc-drag-handle');

  let dragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  elDragHandle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = host.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const x = Math.max(8, Math.min(window.innerWidth - 100, e.clientX - dragOffsetX));
    const y = Math.max(8, Math.min(window.innerHeight - 48, e.clientY - dragOffsetY));
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  function renderStatus() {
    elDot.className = 'dot';
    elStatus.className = 'status-pill';
    if (state.loading) {
      elDot.classList.add('loading');
      elStatus.classList.add('thinking');
      elStatus.textContent = state.replies.length > 0 ? '流式生成中...' : '思考中...';
    } else if (state.paused) {
      elDot.classList.add('paused');
      elStatus.classList.add('paused');
      elStatus.textContent = '已暂停';
    } else if (observedElement) {
      elStatus.textContent = '监听字幕中';
    } else {
      elStatus.classList.add('paused');
      elStatus.textContent = '待选字幕';
    }

    elBtnPause.textContent = state.paused ? '继续' : '暂停';
    elBtnPause.classList.toggle('active', state.paused);
    elBtnPick.classList.toggle('active', state.picking || !!observedElement);
  }

  function escapeHtml(str) {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function render() {
    renderStatus();

    if (state.error) {
      elError.style.display = 'block';
      elError.textContent = state.error;
    } else {
      elError.style.display = 'none';
    }

    if (state.tutorText) {
      elTutorContent.className = '';
      elTutorContent.innerHTML = `
        <div class="tutor-en">${escapeHtml(state.tutorText)}</div>
        ${state.tutorSummaryZh ? `<div class="tutor-zh">💡 ${escapeHtml(state.tutorSummaryZh)}</div>` : ''}
      `;
    } else {
      elTutorContent.className = 'empty-hint';
      elTutorContent.textContent = '请点击上方「🎯 选取 / 重新锁定字幕区域」点一下字幕框，或直接输入你想说的中文。';
    }

    elReplies.innerHTML = '';
    state.replies.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = `reply-card${item._used ? ' used' : ''}`;
      card.innerHTML = `
        <div class="reply-top">
          <span class="reply-tag t${index % 3}">自然回答</span>
          <div class="reply-actions">
            <button class="card-btn" data-action="speak">🔊 试听</button>
            <button class="card-btn" data-action="use">${item._used ? '✓ 已读' : '我读这句'}</button>
          </div>
        </div>
        <div class="reply-en">${escapeHtml(item.english)}</div>
        ${item.chinese ? `<div class="reply-zh">${escapeHtml(item.chinese)}</div>` : ''}
      `;

      card.querySelector('[data-action="speak"]').addEventListener('click', () => {
        speakEnglish(item.english);
      });

      card.querySelector('[data-action="use"]').addEventListener('click', () => {
        state.replies.forEach((r) => (r._used = false));
        item._used = true;
        state.history.push({ role: 'user', text: item.english });
        if (state.history.length > 16) state.history = state.history.slice(-16);
        render();
      });

      elReplies.appendChild(card);
    });

    if (state.loading && state.replies.length === 0) {
      const skel = document.createElement('div');
      skel.className = 'skeleton';
      elReplies.appendChild(skel);
    }

    elPrevReply.innerHTML = '';
    if (state.prevReply && state.prevReply.english) {
      const prev = document.createElement('div');
      prev.className = 'prev-card';
      prev.innerHTML = `
        <div class="prev-top">
          <span class="prev-label">📌 上一轮回答（防刷新保留）</span>
          <button class="card-btn" data-action="speak-prev">🔊 试听</button>
        </div>
        <div class="prev-en">${escapeHtml(state.prevReply.english)}</div>
        ${state.prevReply.chinese ? `<div class="prev-zh">${escapeHtml(state.prevReply.chinese)}</div>` : ''}
      `;
      prev.querySelector('[data-action="speak-prev"]').addEventListener('click', () => {
        speakEnglish(state.prevReply.english);
      });
      elPrevReply.appendChild(prev);
    }
  }

  function speakEnglish(text) {
    if (!text || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = 0.88;
    window.speechSynthesis.speak(utter);
  }

  function requestReplies(tutorText, userHint = '') {
    if (!tutorText && !userHint) return;
    if (activePort) {
      try { activePort.disconnect(); } catch {}
      activePort = null;
    }

    if (state.replies.length > 0 && state.replies[0].english) {
      state.prevReply = {
        english: state.replies[0].english,
        chinese: state.replies[0].chinese || ''
      };
    }

    state.loading = true;
    state.error = '';
    state.replies = [];
    if (tutorText) {
      state.tutorText = tutorText;
      state.tutorSummaryZh = '';
    }
    render();

    const port = chrome.runtime.connect({ name: 'generate-stream' });
    activePort = port;

    port.onMessage.addListener((msg) => {
      if (port !== activePort) return;
      if (msg.type === 'STREAM_PARTIAL') {
        if (msg.data.tutorSummaryZh) state.tutorSummaryZh = msg.data.tutorSummaryZh;
        if (Array.isArray(msg.data.replies)) {
          state.replies = msg.data.replies.map((r) => ({ ...r, _used: false }));
        }
        render();
      } else if (msg.type === 'STREAM_DONE') {
        if (msg.data.tutorSummaryZh) state.tutorSummaryZh = msg.data.tutorSummaryZh;
        if (Array.isArray(msg.data.replies)) {
          state.replies = msg.data.replies.map((r) => ({ ...r, _used: false }));
        }
        if (tutorText) {
          state.history.push({ role: 'tutor', text: tutorText });
          if (state.history.length > 16) state.history = state.history.slice(-16);
        }
        state.loading = false;
        activePort = null;
        try { port.disconnect(); } catch {}
        render();
      } else if (msg.type === 'STREAM_ERROR') {
        state.error = msg.error || '生成失败，请检查设置中的 API Key 和网络';
        state.loading = false;
        activePort = null;
        try { port.disconnect(); } catch {}
        render();
      }
    });

    port.onDisconnect.addListener(() => {
      if (port === activePort && state.loading) {
        state.loading = false;
        activePort = null;
        render();
      }
    });

    port.postMessage({
      type: 'START_GENERATE',
      payload: {
        tutorText: tutorText || state.tutorText,
        history: state.history,
        userHint
      }
    });
  }

  const UI_CHROME_RE = /^(EchoSub|通话中|翻译就绪|生词本|调试|A-|A\+|译|×)$/i;

  function isChineseLine(line) {
    const enMatches = line.match(/[a-zA-Z]/g) || [];
    const zhMatches = line.match(/[\u4e00-\u9fff]/g) || [];
    return zhMatches.length > 0 && zhMatches.length >= enMatches.length;
  }

  function isEnglishLine(line) {
    const enMatches = line.match(/[a-zA-Z]/g) || [];
    const zhMatches = line.match(/[\u4e00-\u9fff]/g) || [];
    return enMatches.length >= 2 && enMatches.length > zhMatches.length;
  }

  function cleanSpeakerPrefix(text) {
    return (text || '')
      .replace(/^(Nora|Emma|Tutor|AI)(?=\s|[A-Z"']|$)\s*/i, '')
      .replace(/^我(?=\s|[A-Za-z"']|$)\s*/, '')
      .trim();
  }

  function extractLatestDialogue(containerEl) {
    if (!containerEl) return { tutorText: '', userText: '', lastRole: 'unknown' };

    const raw = containerEl.innerText || containerEl.textContent || '';
    if (!raw.trim()) return { tutorText: '', userText: '', lastRole: 'unknown' };

    const rawLines = raw
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l && !UI_CHROME_RE.test(l) && !l.includes('EchoSub 通话中'));

    const turns = [];
    let currentTurn = null;

    const pushTurn = () => {
      if (currentTurn && currentTurn.enLines.length > 0) {
        turns.push({
          role: currentTurn.role,
          english: cleanSpeakerPrefix(currentTurn.enLines.join(' ').replace(/\s+/g, ' ').trim())
        });
      }
    };

    for (const line of rawLines) {
      if (line === '我' || line === 'You' || line === 'Me') {
        pushTurn();
        currentTurn = { role: 'user', enLines: [] };
        continue;
      }
      if (/^我(?=\s|[A-Za-z"'])/.test(line)) {
        pushTurn();
        currentTurn = { role: 'user', enLines: [] };
        const rest = line.replace(/^我\s*/, '').trim();
        if (isEnglishLine(rest)) currentTurn.enLines.push(rest);
        continue;
      }
      if (/^(Nora|Emma|Tutor|AI|[A-Z][a-zA-Z]{1,14})$/.test(line) && !/^(OK|No|Hi|Yes|Oh|So|Or|If|In|On|At|To|It|We|He|My)$/i.test(line)) {
        pushTurn();
        currentTurn = { role: 'tutor', enLines: [] };
        continue;
      }
      if (/^(Nora|Emma|Tutor|AI)(?=\s|[A-Z"'])/i.test(line)) {
        pushTurn();
        currentTurn = { role: 'tutor', enLines: [] };
        const rest = line.replace(/^(Nora|Emma|Tutor|AI)\s*/i, '').trim();
        if (isEnglishLine(rest)) currentTurn.enLines.push(rest);
        continue;
      }

      if (isChineseLine(line)) {
        continue;
      }

      if (isEnglishLine(line)) {
        if (!currentTurn) {
          currentTurn = { role: 'tutor', enLines: [] };
        }
        currentTurn.enLines.push(line);
      }
    }
    pushTurn();

    if (turns.length === 0) {
      return { tutorText: '', userText: '', lastRole: 'unknown' };
    }

    let latestTutor = '';
    let latestUser = '';
    for (let i = turns.length - 1; i >= 0; i--) {
      if (!latestTutor && turns[i].role !== 'user') {
        latestTutor = turns[i].english;
      }
      if (!latestUser && turns[i].role === 'user') {
        latestUser = turns[i].english;
      }
      if (latestTutor && latestUser) break;
    }

    if (turns.length === 1 && latestTutor.length > 260) {
      const sentences = latestTutor.match(/[^.!?]+[.!?]*/g) || [latestTutor];
      latestTutor = sentences.slice(-2).join(' ').trim();
    }

    return {
      tutorText: latestTutor,
      userText: latestUser,
      lastRole: turns[turns.length - 1].role
    };
  }

  function handleSubtitleChange() {
    if (state.paused || !observedElement) return;
    const rawCheck = (observedElement.innerText || observedElement.textContent || '').trim();
    if (!rawCheck) {
      if (observedElement.shadowRoot === null && observedElement.children.length === 0 && observedElement.tagName !== 'BODY') {
        const rect = observedElement.getBoundingClientRect();
        if (rect.width > 120 && rect.height > 60 && !state.tutorText) {
          state.error = '该字幕框被第三方插件隔离，无法读取内部文字，请尝试选取外层字幕容器。';
          render();
        }
      }
      return;
    }

    const { tutorText, userText } = extractLatestDialogue(observedElement);

    if (userText && userText !== state.lastUserText) {
      state.lastUserText = userText;
      const lastHist = state.history[state.history.length - 1];
      if (!lastHist || lastHist.role !== 'user' || lastHist.text !== userText) {
        state.history.push({ role: 'user', text: userText });
        if (state.history.length > 16) state.history = state.history.slice(-16);
      }
    }

    if (!tutorText || tutorText.length < 3) return;
    if (tutorText === state.lastProcessedText) return;

    if (debounceTimer) clearTimeout(debounceTimer);
    const endsWithPunctuation = /[.!?]["']?$/.test(tutorText);
    const delay = endsWithPunctuation ? Math.min(state.debounceMs, 350) : state.debounceMs;

    debounceTimer = setTimeout(() => {
      if (state.paused || tutorText === state.lastProcessedText) return;
      state.lastProcessedText = tutorText;
      requestReplies(tutorText);
    }, delay);
  }

  function attachObserver(el) {
    if (subtitleObserver) {
      subtitleObserver.disconnect();
      subtitleObserver = null;
    }
    observedElement = el;
    if (!el) {
      render();
      return;
    }
    subtitleObserver = new MutationObserver(() => {
      handleSubtitleChange();
    });
    subtitleObserver.observe(el, {
      childList: true,
      subtree: true,
      characterData: true
    });
    render();
    handleSubtitleChange();
  }

  function buildCssSelector(el) {
    if (!el || el === document.body) return 'body';
    if (el.id) return `#${CSS.escape(el.id)}`;

    const parts = [];
    let current = el;
    while (current && current.nodeType === 1 && current !== document.body) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        part = `#${CSS.escape(current.id)}`;
        parts.unshift(part);
        break;
      }
      const classes = Array.from(current.classList || [])
        .filter((c) => !c.startsWith('nlc-'))
        .slice(0, 2);
      if (classes.length) {
        part += '.' + classes.map((c) => CSS.escape(c)).join('.');
      }
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((s) => s.tagName === current.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${idx})`;
        }
      }
      parts.unshift(part);
      current = parent;
    }
    return parts.join(' > ');
  }

  function stopPicker() {
    state.picking = false;
    if (pickerHoveredEl) {
      pickerHoveredEl.classList.remove('nlc-picker-highlight');
      pickerHoveredEl = null;
    }
    if (pickerBannerEl) {
      pickerBannerEl.remove();
      pickerBannerEl = null;
    }
    document.removeEventListener('mouseover', onPickerHover, true);
    document.removeEventListener('click', onPickerClick, true);
    document.removeEventListener('keydown', onPickerKeydown, true);
    render();
  }

  function onPickerHover(e) {
    if (!state.picking) return;
    if (e.target === host || host.contains(e.target)) return;
    if (pickerHoveredEl && pickerHoveredEl !== e.target) {
      pickerHoveredEl.classList.remove('nlc-picker-highlight');
    }
    pickerHoveredEl = e.target;
    pickerHoveredEl.classList.add('nlc-picker-highlight');
  }

  function resolveSubtitleContainer(clickedEl) {
    let cur = clickedEl;
    let best = clickedEl;
    for (let i = 0; i < 6 && cur && cur !== document.body && cur !== document.documentElement; i++) {
      const st = window.getComputedStyle(cur);
      const rect = cur.getBoundingClientRect();
      const reasonableSize = rect.width < window.innerWidth * 0.85 && rect.height < window.innerHeight * 0.85;
      const isScrollable = st.overflowY === 'auto' || st.overflowY === 'scroll';
      if (reasonableSize && isScrollable && cur.innerText && /[a-zA-Z]{3,}/.test(cur.innerText)) {
        return cur;
      }
      if (reasonableSize && cur.children.length >= 2 && cur.innerText && /[a-zA-Z]{3,}/.test(cur.innerText)) {
        best = cur;
      }
      cur = cur.parentElement;
    }
    return best;
  }

  function onPickerClick(e) {
    if (!state.picking) return;
    if (e.target === host || host.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();

    const rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    const target = resolveSubtitleContainer(rawTarget);
    const selector = buildCssSelector(target);
    state.selector = selector;
    state.lastProcessedText = '';
    chrome.storage.local.set({ [STORAGE_SELECTOR_KEY]: selector });

    stopPicker();
    attachObserver(target);
  }

  function onPickerKeydown(e) {
    if (e.key === 'Escape') stopPicker();
  }

  function startPicker() {
    if (state.picking) {
      stopPicker();
      return;
    }
    state.picking = true;
    pickerBannerEl = document.createElement('div');
    pickerBannerEl.id = 'nlc-picker-banner';
    pickerBannerEl.textContent = '🎯 请移动鼠标并点击页面上的【英文字幕框】（按 ESC 取消）';
    document.body.appendChild(pickerBannerEl);

    document.addEventListener('mouseover', onPickerHover, true);
    document.addEventListener('click', onPickerClick, true);
    document.addEventListener('keydown', onPickerKeydown, true);
    render();
  }

  elBtnMin.addEventListener('click', () => {
    state.minimized = !state.minimized;
    container.classList.toggle('minimized', state.minimized);
    elBtnMin.textContent = state.minimized ? '展开' : '—';
  });

  elBtnClose.addEventListener('click', () => {
    host.style.display = 'none';
    state.paused = true;
    render();
  });

  elBtnPause.addEventListener('click', () => {
    state.paused = !state.paused;
    render();
  });

  elBtnSettings.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
  });

  elBtnPick.addEventListener('click', startPicker);

  elBtnRegen.addEventListener('click', () => {
    if (state.tutorText) {
      requestReplies(state.tutorText);
    }
  });

  function submitHint() {
    const val = elHintInput.value.trim();
    if (!val) return;
    elHintInput.value = '';
    requestReplies('', val);
  }

  elBtnSend.addEventListener('click', submitHint);
  elHintInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitHint();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SHOW_COPILOT_PANEL') {
      host.style.display = 'block';
      state.paused = false;
      state.minimized = false;
      container.classList.remove('minimized');
      elBtnMin.textContent = '—';
      render();
    }
  });

  function findEchoSubContainer(root = document) {
    const all = root.querySelectorAll('*');
    for (const el of all) {
      if (el === host || host.contains(el)) continue;
      if (el.shadowRoot) {
        const foundInShadow = findEchoSubContainer(el.shadowRoot);
        if (foundInShadow) return foundInShadow;
      }
      const txt = el.innerText || '';
      if (txt.includes('EchoSub') && txt.includes('生词本')) {
        const descendants = el.querySelectorAll('*');
        for (const child of descendants) {
          const cst = window.getComputedStyle(child);
          if (cst.overflowY === 'auto' || cst.overflowY === 'scroll') {
            return child;
          }
        }
        return el;
      }
    }
    return null;
  }

  async function init() {
    const stored = await chrome.storage.local.get(['settings', STORAGE_SELECTOR_KEY]);
    if (stored.settings?.debounceMs) {
      state.debounceMs = Number(stored.settings.debounceMs) || 650;
    }

    const echoSub = findEchoSubContainer();
    if (echoSub) {
      attachObserver(echoSub);
      return;
    }

    const savedSelector = stored[STORAGE_SELECTOR_KEY];
    if (savedSelector) {
      state.selector = savedSelector;
      const el = document.querySelector(savedSelector);
      if (el) {
        attachObserver(el);
        return;
      }
    }

    const candidates = document.querySelectorAll(
      '[class*="subtitle" i], [id*="subtitle" i], [class*="caption" i], [id*="caption" i]'
    );
    if (candidates.length === 1) {
      attachObserver(candidates[0]);
      return;
    }

    render();

    let retries = 0;
    const retryTimer = setInterval(() => {
      if (observedElement || retries >= 8) {
        clearInterval(retryTimer);
        return;
      }
      retries++;
      const found = findEchoSubContainer() || (savedSelector && document.querySelector(savedSelector));
      if (found) {
        clearInterval(retryTimer);
        attachObserver(found);
      }
    }, 2000);
  }

  init();
})();
