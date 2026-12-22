/* ==========================================================================
   DeepTutor for Android —— 移动端工作台（复刻电脑端设计，从头重构）
   页面只负责渲染与交互；模型请求、会话/活动存储均由原生层通过 window.DTApp 桥接。
   ========================================================================== */
(function () {
  'use strict';

  var B = window.DTApp || window.DT || {};

  // ---------------------------------------------------------------- constants

  var MODES = [
    { id: 'chat', name: '通用对话', desc: '日常问答、概念讲解与学习讨论' },
    { id: 'tutor', name: '苏格拉底导师', desc: '以提问引导思考，而不是直接给答案' },
    { id: 'quiz', name: '出题练习', desc: '围绕主题出题，作答后逐题批改讲解' },
    { id: 'concise', name: '简明解释', desc: '一句话说清重点，少铺垫' }
  ];

  var PRESETS = [
    { key: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'] },
    { key: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner'] },
    { key: 'qwen', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] },
    { key: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3'] },
    { key: 'zhipu', name: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash',
      models: ['glm-4-flash', 'glm-4-plus', 'glm-4.5'] },
    { key: 'ollama', name: 'Ollama 本地', baseUrl: 'http://192.168.1.100:11434/v1', model: 'qwen2.5:7b',
      models: ['qwen2.5:7b', 'llama3.2:3b', 'gemma3:4b', 'deepseek-r1:7b'] }
  ];

  var THEMES = { snow: 'Snow', cream: 'Cream', dark: 'Dark' };

  var KINDS = {
    practice: { name: '练习', icon: 'clipboard-check', desc: '围绕一个主题出题，作答后逐题批改讲解' },
    lesson: { name: '引导课', icon: 'lightbulb', desc: '循序渐进讲透一个主题，边讲边问' },
    books: { name: '书籍', icon: 'book-open-text', view: 'books', desc: '把文档变成可讲解、可提问的活书' },
    mastery: { name: '掌握路径', icon: 'route', view: 'mastery', desc: '围绕主题生成分阶段的掌握路径' },
    reading: { name: '沉浸阅读', icon: 'book-marked', view: 'reading', desc: '精读长文档，随时选中提问' }
  };

  var NAV_ITEMS = [
    { key: 'home', label: 'Home', icon: 'house', view: 'chat' },
    { key: 'partners', label: 'Partners', icon: 'heart-handshake', view: 'partners', desc: '常驻 AI 学习伙伴' },
    { key: 'learning', label: 'Personalized Learning', icon: 'graduation-cap', view: 'learning' },
    { key: 'space', label: 'Learning Space', icon: 'layout-grid', view: 'space', desc: '笔记本、记忆与学习空间' },
    { key: 'calendar', label: 'Calendar', icon: 'calendar-days', view: 'calendar', desc: '学习日历与日程安排' },
    { key: 'kanban', label: 'Task Board', icon: 'list-todo', view: 'kanban', desc: '学习任务看板' },
    { key: 'cowriter', label: 'Co-Writer', icon: 'pen-line', view: 'cowriter', desc: '写作与润色编辑器' },
    { key: 'settings', label: 'Settings', icon: 'settings', view: 'settings' }
  ];

  // 本地工作台视图（由 local.js / local2.js 提供渲染器）
  var LOCAL_VIEWS = { partners: 'Partners', space: 'Space', calendar: 'Calendar', kanban: 'Kanban',
    cowriter: 'CoWriter', books: 'Books', mastery: 'Mastery', reading: 'Reading' };

  var TABS = [
    { view: 'chat', label: 'Chat', icon: 'message-square' },
    { view: 'learning', label: 'Learning', icon: 'graduation-cap' },
    { view: 'library', label: 'Library', icon: 'library' },
    { view: 'settings', label: 'Settings', icon: 'settings' }
  ];

  var LEARN_TABS = [
    { id: 'all', label: '全部' },
    { id: 'practice', label: '练习' },
    { id: 'lesson', label: '引导课' },
    { id: 'books', label: '书籍' },
    { id: 'mastery', label: '掌握路径' },
    { id: 'reading', label: '沉浸阅读' }
  ];

  // ------------------------------------------------------------------- state

  var S = {
    settings: null,
    sessions: [],
    activities: [],
    currentId: null,
    messages: [],
    error: null,
    mode: 'chat',
    streaming: false,
    streamMsg: null,
    renderTimer: 0,
    view: 'chat',
    drawerOpen: false,
    activityFilter: 'all',
    libraryQuery: '',
    version: '',
    booted: false
  };

  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ------------------------------------------------------------------- utils

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function parse(str, fallback) {
    try { return JSON.parse(str); } catch (e) { return fallback; }
  }

  function ic(name, cls) {
    var inner = (window.DT_ICONS && window.DT_ICONS[name]) || '';
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function copyText(text) {
    try { if (B.copy) { B.copy(text || ''); return true; } } catch (e) { /* ignore */ }
    return false;
  }

  function relTime(ts) {
    var now = Date.now();
    var t = ts || now;
    var d = now - t;
    if (d < 0) d = 0;
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    if (d < 86400000 * 2) return '昨天';
    var dt = new Date(t);
    if (dt.getFullYear() === new Date().getFullYear()) return (dt.getMonth() + 1) + '月' + dt.getDate() + '日';
    return dt.getFullYear() + '/' + (dt.getMonth() + 1) + '/' + dt.getDate();
  }

  function dayBucket(ts) {
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (ts >= start) return 0;
    if (ts >= start - 86400000) return 1;
    if (ts >= start - 86400000 * 7) return 2;
    return 3;
  }

  function modeName(id) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i].id === id) return MODES[i].name;
    return MODES[0].name;
  }

  function isConfigured() {
    return !!(S.settings && S.settings.baseUrl && S.settings.model);
  }

  /** 远程云服务且没有填 API Key 时，在空状态提示用户去配置。 */
  function needsSetup() {
    if (!isConfigured()) return true;
    if (S.settings.apiKey) return false;
    return !/^https?:\/\/(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(S.settings.baseUrl || '');
  }

  function currentSession() {
    for (var i = 0; i < S.sessions.length; i++) if (S.sessions[i].id === S.currentId) return S.sessions[i];
    return null;
  }

  function currentTitle() {
    var s = currentSession();
    return (s && s.title) ? s.title : '';
  }

  // ----------------------------------------------------------- markdown / math

  var MATH_RULES = [
    { re: /\$\$([\s\S]+?)\$\$/g, display: true },
    { re: /\\\[([\s\S]+?)\\\]/g, display: true },
    { re: /\\\(([\s\S]+?)\\\)/g, display: false },
    { re: /\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$/g, display: false }
  ];

  /** 把数学公式从正文中抽出换成占位符，避免 Markdown 解析破坏 LaTeX（如下标、星号）。 */
  function protectMath(text, store) {
    var codeRe = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`)/g;
    var parts = [];
    var last = 0, m;
    while ((m = codeRe.exec(text))) {
      if (m.index > last) parts.push({ code: false, s: text.slice(last, m.index) });
      parts.push({ code: true, s: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ code: false, s: text.slice(last) });
    var out = '';
    parts.forEach(function (p) {
      if (p.code) { out += p.s; return; }
      var s = p.s;
      MATH_RULES.forEach(function (rule) {
        s = s.replace(rule.re, function (_, tex) {
          var i = store.length;
          store.push({ tex: tex, display: rule.display });
          return '@@DTMATH' + i + '@@';
        });
      });
      out += s;
    });
    return out;
  }

  function mdToHtml(src) {
    var store = [];
    var text = protectMath(String(src || ''), store);
    var html;
    try {
      html = marked.parse(text, { gfm: true, breaks: true, async: false });
    } catch (e) {
      html = '<p>' + esc(text) + '</p>';
    }
    if (window.DOMPurify) {
      html = DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'rel'] });
    }
    html = html.replace(/@@DTMATH(\d+)@@/g, function (_, idx) {
      var item = store[Number(idx)];
      if (!item) return '';
      if (window.katex) {
        try {
          return katex.renderToString(item.tex, { displayMode: item.display, throwOnError: false, strict: 'ignore' });
        } catch (e) { /* fall through */ }
      }
      return item.display ? '$$' + esc(item.tex) + '$$' : '$' + esc(item.tex) + '$';
    });
    return html;
  }

  /** 代码高亮、语言角标与复制按钮；streaming 时跳过高亮与按钮以省性能。 */
  function decorate(root, streaming) {
    var pres = root.querySelectorAll('pre');
    for (var i = 0; i < pres.length; i++) {
      var pre = pres[i];
      var code = pre.querySelector('code');
      if (!streaming && code && window.hljs) {
        try { hljs.highlightElement(code); } catch (e) { /* ignore */ }
      }
      if (code && code.parentNode === pre && !pre.querySelector('.code-lang')) {
        var lang = '';
        var mm = (code.className || '').match(/language-([\w+#.-]+)/);
        if (mm) lang = mm[1];
        if (lang) {
          var lab = document.createElement('span');
          lab.className = 'code-lang';
          lab.textContent = lang;
          pre.appendChild(lab);
        }
      }
      if (!streaming && !pre.querySelector('.code-copy')) {
        (function (preEl, codeEl) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'code-copy';
          btn.innerHTML = ic('copy') + '复制';
          btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            copyText(codeEl ? codeEl.innerText : preEl.innerText);
            btn.innerHTML = ic('check') + '已复制';
            setTimeout(function () { btn.innerHTML = ic('copy') + '复制'; }, 1500);
          });
          preEl.appendChild(btn);
        })(pre, code);
      }
    }
    var links = root.querySelectorAll('a[href]');
    for (var j = 0; j < links.length; j++) links[j].setAttribute('rel', 'noopener');
  }

  // ------------------------------------------------------------------- themes

  function applyTheme(name) {
    if (!THEMES[name]) name = 'snow';
    S.settings.theme = name;
    document.documentElement.setAttribute('data-theme', name);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', name === 'dark' ? '#1a1918' : (name === 'cream' ? '#fdfcf9' : '#ffffff'));
    $$('.theme-opt').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-theme') === name); });
    try { if (B.setSystemBars) B.setSystemBars(name); } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------------ topbar

  function renderTopbar() {
    var html = '';
    if (S.view === 'chat') {
      var title = currentTitle();
      html += '<button type="button" class="icon-btn" id="btnMenu" aria-label="打开导航">' + ic('panel-left') + '</button>';
      html += '<div class="crumbs">' + ic('message-square') + '<span class="crumb-root">Chat</span>' +
        (S.currentId ? '<span class="crumb-sep">/</span><span class="crumb-title">' + esc(title) + '</span>' : '') + '</div>';
      html += '<div class="top-actions">' +
        '<button type="button" class="icon-btn" id="btnNewChat" aria-label="新建对话">' + ic('square-pen') + '</button>' +
        '<button type="button" class="icon-btn" id="btnChatMenu" aria-label="对话选项">' + ic('ellipsis') + '</button>' +
        '</div>';
    } else {
      var titles = { learning: 'Learning', library: 'Library', settings: 'Settings',
        partners: 'Partners', space: 'Learning Space', calendar: 'Calendar', kanban: 'Task Board',
        cowriter: 'Co-Writer', books: '书籍', mastery: '掌握路径', reading: '沉浸阅读' };
      var icons = { learning: 'graduation-cap', library: 'library', settings: 'settings',
        partners: 'heart-handshake', space: 'layout-grid', calendar: 'calendar-days', kanban: 'list-todo',
        cowriter: 'pen-line', books: 'book-open-text', mastery: 'route', reading: 'book-marked' };
      html += '<button type="button" class="icon-btn" id="btnMenu" aria-label="打开导航">' + ic('panel-left') + '</button>';
      html += '<div class="top-title">' + ic(icons[S.view] || 'layers', 'sm') + '<span>' + (titles[S.view] || 'DeepTutor') + '</span></div>';
      html += '<div class="top-actions">' +
        (S.view === 'learning' ? '<button type="button" class="icon-btn" id="btnNewActivityTop" aria-label="新建学习活动">' + ic('plus') + '</button>' : '') +
        '</div>';
    }
    $('topbar').innerHTML = html;
    $('btnMenu').onclick = openDrawer;
    if ($('btnNewChat')) $('btnNewChat').onclick = newSession;
    if ($('btnChatMenu')) $('btnChatMenu').onclick = openChatMenu;
    if ($('btnNewActivityTop')) $('btnNewActivityTop').onclick = openActivitySheet;
  }

  // ------------------------------------------------------------------ drawer

  function renderDrawerNav() {
    $('drawerNav').innerHTML = NAV_ITEMS.map(function (it) {
      var active = it.view && S.view === it.view;
      return '<button type="button" class="nav-item' + (active ? ' active' : '') + '" data-nav="' + it.key + '">' +
        ic(it.icon) + '<span class="nav-label">' + esc(it.label) + '</span></button>';
    }).join('');
  }

  function renderDrawerSessions() {
    var box = $('drawerSessions');
    $('drawerCount').textContent = S.sessions.length ? '· ' + S.sessions.length : '';
    if (!S.sessions.length) {
      box.innerHTML = '<div class="drawer-empty">还没有对话<br>点击下方「新建对话」开始</div>';
      return;
    }
    var labels = ['今天', '昨天', '过去 7 天', '更早'];
    var groups = [[], [], [], []];
    S.sessions.forEach(function (s) { groups[dayBucket(s.updatedAt || 0)].push(s); });
    var html = '';
    groups.forEach(function (list, gi) {
      if (!list.length) return;
      html += '<div class="conv-label">' + labels[gi] + '</div>';
      list.forEach(function (s) {
        html += '<div class="srow' + (s.id === S.currentId ? ' active' : '') + '" data-id="' + esc(s.id) + '" role="button" tabindex="0">' +
          '<span class="srow-title">' + esc(s.title || '新对话') + '</span>' +
          '<span class="srow-time">' + esc(relTime(s.updatedAt)) + '</span>' +
          '<button type="button" class="srow-del" data-del="' + esc(s.id) + '" aria-label="删除会话">' + ic('trash-2') + '</button>' +
          '</div>';
      });
    });
    box.innerHTML = html;
  }

  function openDrawer() {
    S.drawerOpen = true;
    renderDrawerNav();
    renderDrawerSessions();
    $('drawer').classList.add('show');
    $('drawerMask').classList.add('show');
    $('drawer').setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    if (!S.drawerOpen) return;
    S.drawerOpen = false;
    $('drawer').classList.remove('show');
    $('drawerMask').classList.remove('show');
    $('drawer').setAttribute('aria-hidden', 'true');
  }

  function refreshSessions() {
    var list = parse(B.listSessions ? B.listSessions() : '[]', []);
    S.sessions = Array.isArray(list) ? list : [];
    renderDrawerSessions();
    if (S.view === 'library') renderLibraryList();
  }

  // -------------------------------------------------------------------- chat

  function loadCurrent() {
    S.messages = [];
    if (!S.currentId) return;
    var s = parse(B.getSession ? B.getSession(S.currentId) : 'null', null);
    if (s && Array.isArray(s.messages)) S.messages = s.messages;
    else if (!s) { S.currentId = null; }
  }

  function nearBottom() {
    var box = $('chatScroll');
    return box.scrollHeight - box.scrollTop - box.clientHeight < 180;
  }

  function scrollToBottom(force) {
    var box = $('chatScroll');
    if (force || nearBottom()) box.scrollTop = box.scrollHeight;
  }

  function buildMessage(m, idx, streaming, canRegen) {
    if (m.role === 'user') {
      return '<div class="msg user" data-idx="' + idx + '"><div class="bubble">' + esc(m.content || '') + '</div></div>';
    }
    var status = streaming
      ? '<div class="turn-status streaming">' + ic('loader-circle', 'spin') + '<span>正在生成…</span></div>'
      : '<div class="turn-status">' + ic(m.stopped ? 'square' : 'circle-check') + '<span>' + (m.stopped ? '已停止' : '已完成') + '</span></div>';
    var reasoning = '';
    if (m.reasoning) {
      reasoning = '<details class="reasoning"><summary>思考过程</summary><div class="reasoning-body">' + esc(m.reasoning) + '</div></details>';
    } else if (streaming) {
      reasoning = '<details class="reasoning" hidden><summary>思考中…</summary><div class="reasoning-body"></div></details>';
    }
    var actions = '';
    if (!streaming) {
      actions = '<div class="msg-actions">' +
        '<button type="button" data-act="copy" aria-label="复制">' + ic('copy') + '复制</button>' +
        (canRegen ? '<button type="button" data-act="regenerate" aria-label="重新生成">' + ic('refresh-cw') + '重新生成</button>' : '') +
        '</div>';
    }
    return '<div class="msg assistant" data-idx="' + idx + '"' + (streaming ? ' data-streaming="1"' : '') + '>' +
      status + reasoning +
      '<div class="md">' + (streaming ? '' : mdToHtml(m.content || '')) + '</div>' +
      (streaming ? '<div class="typing"><i></i><i></i><i></i></div>' : '') +
      actions +
      '</div>';
  }

  function buildError(text) {
    return '<div class="msg assistant error"><div class="error-box">' + ic('circle-alert') +
      '<div class="err-text">' + esc(text) + '</div>' +
      '<button type="button" class="err-retry" data-act="regenerate">重试</button></div></div>';
  }

  function renderChat() {
    var has = S.messages.length > 0;
    $('chatEmpty').hidden = has;
    $('msgList').hidden = !has;
    $('emptySetup').hidden = !needsSetup();
    if (!has) {
      $('msgList').innerHTML = '';
      return;
    }
    var lastAssistant = -1;
    for (var i = S.messages.length - 1; i >= 0; i--) {
      if (S.messages[i].role === 'assistant') { lastAssistant = i; break; }
    }
    var html = '';
    for (var k = 0; k < S.messages.length; k++) {
      var m = S.messages[k];
      var streaming = S.streaming && m === S.streamMsg;
      var canRegen = !streaming && m.role === 'assistant' && k === lastAssistant;
      html += buildMessage(m, k, streaming, canRegen);
    }
    if (S.error) html += buildError(S.error);
    $('msgList').innerHTML = html;
    $$('#msgList .md').forEach(function (md) {
      if (!md.closest('[data-streaming]')) decorate(md, false);
    });
    if (S.streaming) renderStream();
    if (S.view === 'chat') scrollToBottom(true);
  }

  function startStreamingUI() {
    S.streaming = true;
    S.error = null;
    S.streamMsg = { role: 'assistant', content: '', reasoning: '', stopped: false };
    S.messages.push(S.streamMsg);
    renderChat();
    updateComposer();
  }

  function scheduleStreamRender() {
    if (S.renderTimer) return;
    S.renderTimer = setTimeout(function () {
      S.renderTimer = 0;
      renderStream();
    }, 60);
  }

  function renderStream() {
    if (!S.streaming || !S.streamMsg) return;
    var el = $('msgList').querySelector('[data-streaming="1"]');
    if (!el) return;
    var wasNear = S.view !== 'chat' || nearBottom();
    var m = S.streamMsg;

    var rbox = el.querySelector('.reasoning');
    if (rbox) {
      if (m.reasoning) {
        rbox.hidden = false;
        var rb = rbox.querySelector('.reasoning-body');
        if (rb.textContent !== m.reasoning) rb.textContent = m.reasoning;
      } else {
        rbox.hidden = true;
      }
    }

    var md = el.querySelector('.md');
    var typing = el.querySelector('.typing');
    if (m.content) {
      if (typing && !typing.hidden) typing.hidden = true;
      md.innerHTML = mdToHtml(m.content) + '<span class="cursor"></span>';
      decorate(md, true);
    } else if (typing) {
      typing.hidden = false;
    }
    if (wasNear) scrollToBottom(true);
  }

  function updateComposer() {
    var btn = $('btnSend');
    if (!btn) return;
    if (S.streaming) {
      btn.className = 'send-btn stop';
      btn.innerHTML = ic('square');
      btn.setAttribute('aria-label', '停止生成');
    } else {
      btn.className = 'send-btn' + ($('input').value.trim() ? '' : ' disabled');
      btn.innerHTML = ic('arrow-up');
      btn.setAttribute('aria-label', '发送');
    }
  }

  function autoGrow() {
    var input = $('input');
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 124) + 'px';
  }

  function focusInput() {
    setTimeout(function () {
      var input = $('input');
      if (input && S.view === 'chat') input.focus();
    }, 120);
  }

  // ------------------------------------------------------------------ sending

  function submit(overrideText) {
    if (S.streaming) return;
    var input = $('input');
    var text = (overrideText != null ? String(overrideText) : input.value).trim();
    if (!text) return;
    if (!isConfigured()) {
      toast('请先在设置中配置模型 API');
      switchView('settings');
      return;
    }
    if (!S.currentId) {
      var created = parse(B.createSession ? B.createSession() : 'null', null);
      if (!created || !created.id) { toast('创建会话失败'); return; }
      S.currentId = created.id;
      S.messages = [];
    }
    var res = parse(B.send ? B.send(S.currentId, text, false, S.mode) : 'null', null) || { ok: false, error: '发送失败' };
    if (!res.ok) {
      toast(res.error || '发送失败');
      if (res.code === 'no_config') switchView('settings');
      return;
    }
    if (overrideText == null) {
      input.value = '';
      autoGrow();
    }
    S.error = null;
    S.messages.push({ role: 'user', content: text });
    startStreamingUI();
    refreshSessions();
    renderTopbar();
  }

  function regenerate() {
    if (S.streaming) return;
    if (!isConfigured()) { toast('请先在设置中配置模型 API'); switchView('settings'); return; }
    if (!S.currentId) return;
    var res = parse(B.send ? B.send(S.currentId, '', true, S.mode) : 'null', null) || { ok: false, error: '无法重新生成' };
    if (!res.ok) { toast(res.error || '无法重新生成'); return; }
    S.error = null;
    while (S.messages.length && S.messages[S.messages.length - 1].role === 'assistant') S.messages.pop();
    if (!S.messages.length) {
      toast('没有可重新生成的提问');
      loadCurrent();
      renderChat();
      return;
    }
    startStreamingUI();
  }

  function stop() {
    try { if (B.stop) B.stop(); } catch (e) { /* ignore */ }
  }

  function newSession() {
    if (S.streaming) { toast('正在生成回答，请先停止'); return; }
    closeDrawer();
    if (S.currentId && S.messages.length === 0) {
      switchView('chat');
      focusInput();
      return;
    }
    var created = parse(B.createSession ? B.createSession() : 'null', null);
    if (!created || !created.id) { toast('创建会话失败'); return; }
    S.currentId = created.id;
    S.messages = [];
    S.error = null;
    try { if (B.setActive) B.setActive(created.id); } catch (e) { /* ignore */ }
    refreshSessions();
    switchView('chat');
    renderChat();
    renderTopbar();
    updateComposer();
    focusInput();
  }

  function openSession(id) {
    if (!id) return;
    if (S.streaming) { toast('正在生成回答，请先停止'); return; }
    if (id !== S.currentId) {
      S.currentId = id;
      S.error = null;
      try { if (B.setActive) B.setActive(id); } catch (e) { /* ignore */ }
      loadCurrent();
    }
    closeDrawer();
    switchView('chat');
    renderChat();
    renderTopbar();
    scrollToBottom(true);
  }

  function deleteSessionById(id) {
    if (S.streaming && id === S.currentId) stop();
    try { if (B.deleteSession) B.deleteSession(id); } catch (e) { /* ignore */ }
    S.activities.filter(function (a) { return a.sessionId === id; }).forEach(function (a) {
      try { if (B.deleteActivity) B.deleteActivity(a.id); } catch (e) { /* ignore */ }
    });
    S.activities = S.activities.filter(function (a) { return a.sessionId !== id; });
    refreshSessions();
    if (id === S.currentId) {
      S.currentId = S.sessions.length ? S.sessions[0].id : null;
      if (S.currentId) { try { if (B.setActive) B.setActive(S.currentId); } catch (e) { /* ignore */ } }
      S.error = null;
      loadCurrent();
      renderChat();
      renderTopbar();
      updateComposer();
    }
    if (S.view === 'learning') renderLearning();
    renderDrawerSessions();
    toast('已删除会话');
  }

  function askDeleteSession(id) {
    var title = id;
    for (var i = 0; i < S.sessions.length; i++) {
      if (S.sessions[i].id === id) { title = S.sessions[i].title || '新对话'; break; }
    }
    confirmDialog('删除会话', '「' + title + '」及其中的全部消息将被永久删除，无法恢复。', '删除', true, function () {
      deleteSessionById(id);
    });
  }

  function buildShareText() {
    var lines = [];
    var title = currentTitle() || 'DeepTutor 对话';
    lines.push('【' + title + '】');
    S.messages.forEach(function (m) {
      if (!m.content) return;
      lines.push((m.role === 'user' ? '我：' : 'DeepTutor：') + m.content);
    });
    return lines.join('\n\n');
  }

  function openChatMenu() {
    if (!S.currentId) { toast('还没有对话'); return; }
    var html = '<div class="menu-list">' +
      '<button type="button" class="menu-item" data-cmenu="rename"><span class="menu-ic">' + ic('pencil') + '</span><span class="menu-main"><span class="menu-t">重命名对话</span></span>' + ic('chevron-right', 'chev') + '</button>' +
      '<button type="button" class="menu-item" data-cmenu="share"><span class="menu-ic">' + ic('share-2') + '</span><span class="menu-main"><span class="menu-t">分享对话</span></span>' + ic('chevron-right', 'chev') + '</button>' +
      '<button type="button" class="menu-item" data-cmenu="clear"><span class="menu-ic">' + ic('rotate-ccw') + '</span><span class="menu-main"><span class="menu-t">清空消息</span></span>' + ic('chevron-right', 'chev') + '</button>' +
      '<button type="button" class="menu-item" data-cmenu="delete"><span class="menu-ic">' + ic('trash-2') + '</span><span class="menu-main"><span class="menu-t" style="color:var(--danger)">删除对话</span></span></button>' +
      '</div>';
    openSheet('对话选项', html);
    $$('#sheetBody [data-cmenu]').forEach(function (el) {
      el.onclick = function () {
        var act = el.getAttribute('data-cmenu');
        closeSheet();
        var id = S.currentId;
        if (!id) return;
        if (act === 'rename') {
          promptDialog('重命名对话', currentTitle() || '', '输入新的标题', '保存', function (val) {
            if (!val) { toast('标题不能为空'); return; }
            try { if (B.renameSession) B.renameSession(id, val); } catch (e) { /* ignore */ }
            refreshSessions();
            renderTopbar();
            toast('已重命名');
          });
        } else if (act === 'share') {
          var title = currentTitle() || 'DeepTutor';
          try { if (B.shareText) B.shareText(title, buildShareText()); } catch (e) { toast('无法分享'); }
        } else if (act === 'clear') {
          confirmDialog('清空消息', '将清空「' + (currentTitle() || '新对话') + '」中的全部消息，无法恢复。', '清空', true, function () {
            try { if (B.clearSession) B.clearSession(id); } catch (e) { /* ignore */ }
            S.error = null;
            loadCurrent();
            refreshSessions();
            renderChat();
            renderTopbar();
            updateComposer();
            toast('已清空消息');
          });
        } else if (act === 'delete') {
          askDeleteSession(id);
        }
      };
    });
  }

  // ---------------------------------------------------------- streaming hooks

  window.__dtDelta = function (text) {
    if (!S.streamMsg) return;
    S.streamMsg.content += text;
    scheduleStreamRender();
  };

  window.__dtReasoning = function (text) {
    if (!S.streamMsg) return;
    S.streamMsg.reasoning += text;
    scheduleStreamRender();
  };

  window.__dtDone = function () {
    clearTimeout(S.renderTimer);
    S.renderTimer = 0;
    S.streaming = false;
    S.streamMsg = null;
    S.error = null;
    loadCurrent();
    refreshSessions();
    renderChat();
    renderTopbar();
    updateComposer();
    updateActivityForSession(S.currentId);
    scrollToBottom(true);
  };

  window.__dtError = function (message) {
    clearTimeout(S.renderTimer);
    S.renderTimer = 0;
    S.streaming = false;
    S.streamMsg = null;
    S.error = message || '请求失败';
    loadCurrent();
    refreshSessions();
    renderChat();
    updateComposer();
    updateActivityForSession(S.currentId);
  };

  window.__dtTest = function (jsonStr) {
    var res = parse(jsonStr, { ok: false, message: '解析结果失败' });
    testDone(res);
  };

  function updateActivityForSession(sessionId) {
    if (!sessionId) return;
    var changed = false;
    S.activities.forEach(function (a) {
      if (a.sessionId === sessionId) {
        a.updatedAt = Date.now();
        changed = true;
        try { if (B.saveActivity) B.saveActivity(JSON.stringify(a)); } catch (e) { /* ignore */ }
      }
    });
    if (changed && S.view === 'learning') renderLearning();
  }

  // ----------------------------------------------------------------- modes

  function updateModeUI() {
    var mb = $('btnMode');
    if (mb) mb.innerHTML = ic('sliders-horizontal') + '<span>' + esc(modeName(S.mode)) + '</span>' + ic('chevron-down');
    var mm = $('btnModel');
    if (mm) mm.innerHTML = '<span>' + esc((S.settings && S.settings.model) || '未配置模型') + '</span>' + ic('chevron-down');
  }

  function openModeSheet() {
    var html = '<div class="menu-list">' + MODES.map(function (m) {
      var active = S.mode === m.id;
      return '<button type="button" class="menu-item" data-mode="' + m.id + '">' +
        '<span class="menu-main"><span class="menu-t">' + esc(m.name) + '</span><span class="menu-d">' + esc(m.desc) + '</span></span>' +
        (active ? ic('check', 'check') : '') + '</button>';
    }).join('') + '</div>' +
      '<p class="set-desc" style="margin:10px 6px 0">模式只影响之后发送的消息。知识库检索、深度研究等完整能力请连接 DeepTutor 服务器。</p>';
    openSheet('对话模式', html);
    $$('#sheetBody [data-mode]').forEach(function (el) {
      el.onclick = function () {
        S.mode = el.getAttribute('data-mode');
        closeSheet();
        updateModeUI();
      };
    });
  }

  // ---------------------------------------------------------------- learning

  function buildLearningView() {
    $('view-learning').innerHTML =
      '<div class="page">' +
        '<div class="pill-tabs" id="learnTabs"></div>' +
        '<div class="section-head" id="learnHead">Your learning <small id="learnCount"></small></div>' +
        '<div id="learnContent"></div>' +
      '</div>';

    $('learnTabs').onclick = function (ev) {
      var tab = ev.target.closest('.pill');
      if (!tab) return;
      var f = tab.getAttribute('data-filter');
      // books/mastery/reading 是完整的本地功能工作台，直接切到对应视图
      if (f === 'books' || f === 'mastery' || f === 'reading') { switchView(f); return; }
      S.activityFilter = f;
      renderLearning();
    };

    $('learnContent').onclick = function (ev) {
      var card = ev.target.closest('.learn-card');
      if (card) {
        var id = card.getAttribute('data-activity');
        for (var i = 0; i < S.activities.length; i++) {
          if (S.activities[i].id === id) { openActivity(S.activities[i]); return; }
        }
        return;
      }
      var btn = ev.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'new-activity') openActivitySheet();
    };
  }

  function renderLearning() {
    if (!$('learnTabs')) return;
    var filter = S.activityFilter;

    $('learnTabs').innerHTML = LEARN_TABS.map(function (t) {
      return '<button type="button" class="pill' + (t.id === filter ? ' active' : '') + '" data-filter="' + t.id + '">' + t.label + '</button>';
    }).join('');

    var list = S.activities.filter(function (a) { return filter === 'all' || a.kind === filter; });
    $('learnHead').hidden = false;
    $('learnCount').textContent = list.length ? list.length : '';

    if (!list.length) {
      $('learnContent').innerHTML =
        '<div class="empty-block">' +
          '<div class="eb-ic">' + ic('graduation-cap') + '</div>' +
          '<div class="eb-title">还没有学习活动</div>' +
          '<p class="eb-text">从一个主题开始：做一组练习题，或者上一堂循序渐进的引导课。</p>' +
          '<button type="button" class="btn-primary" data-act="new-activity">' + ic('plus') + '新建学习活动</button>' +
        '</div>';
      return;
    }

    var html = '<div class="learn-grid">';
    list.forEach(function (a) {
      var kind = KINDS[a.kind] || { name: '学习', icon: 'book-open' };
      html += '<button type="button" class="learn-card" data-activity="' + esc(a.id) + '">' +
        '<span class="learn-ic">' + ic(kind.icon) + '</span>' +
        '<span class="learn-main">' +
          '<span class="learn-title">' + esc(a.title || '未命名') + '</span>' +
          '<span class="learn-sub">' + esc(kind.name) + (a.meta ? ' · ' + esc(a.meta) : '') + '</span>' +
        '</span>' +
        '<span class="learn-time">' + esc(relTime(a.updatedAt || a.createdAt)) + '</span>' +
        '</button>';
    });
    html += '</div>';
    $('learnContent').innerHTML = html;
  }

  function openActivitySheet() {
    var order = ['practice', 'lesson', 'books', 'mastery', 'reading'];
    var html = '<div class="menu-list">' + order.map(function (id) {
      var k = KINDS[id];
      return '<button type="button" class="menu-item" data-kind="' + id + '">' +
        '<span class="menu-ic">' + ic(k.icon) + '</span>' +
        '<span class="menu-main"><span class="menu-t">' + esc(k.name) + '</span><span class="menu-d">' + esc(k.desc) + '</span></span>' +
        ic('chevron-right', 'chev') + '</button>';
    }).join('') + '</div>';
    openSheet('新建学习活动', html);
    $$('#sheetBody [data-kind]').forEach(function (el) {
      el.onclick = function () {
        var id = el.getAttribute('data-kind');
        var k = KINDS[id];
        closeSheet();
        // books/mastery/reading 是完整的本地工作台
        if (k.view) { switchView(k.view); return; }
        openActivityForm(id);
      };
    });
  }

  function openActivityForm(kindId) {
    var k = KINDS[kindId];
    var state = { topic: '', difficulty: '进阶', count: 5 };
    var html = '<div class="sheet-form">' +
      '<label class="field"><span>学习主题</span><input id="actTopic" type="text" autocomplete="off" placeholder="' +
        (kindId === 'practice' ? '例如：傅里叶变换' : '例如：梯度下降') + '"></label>';
    if (kindId === 'practice') {
      html += '<span class="chips-label">难度</span><div class="chips-row" id="actDiff">' +
        ['入门', '进阶', '挑战'].map(function (d) {
          return '<button type="button" class="chip' + (d === state.difficulty ? ' active' : '') + '" data-diff="' + d + '">' + d + '</button>';
        }).join('') + '</div>' +
        '<span class="chips-label">题数</span><div class="chips-row" id="actCount">' +
        [3, 5, 8].map(function (n) {
          return '<button type="button" class="chip' + (n === state.count ? ' active' : '') + '" data-count="' + n + '">' + n + ' 题</button>';
        }).join('') + '</div>';
    }
    html += '<div class="sheet-actions">' +
      '<button type="button" class="btn-outline" id="actCancel">返回</button>' +
      '<button type="button" class="btn-primary" id="actStart">开始' + esc(k.name) + '</button>' +
      '</div></div>';
    openSheet(k.name, html);

    if ($('actDiff')) {
      $('actDiff').onclick = function (ev) {
        var c = ev.target.closest('.chip');
        if (!c) return;
        state.difficulty = c.getAttribute('data-diff');
        $$('#actDiff .chip').forEach(function (x) { x.classList.toggle('active', x === c); });
      };
    }
    if ($('actCount')) {
      $('actCount').onclick = function (ev) {
        var c = ev.target.closest('.chip');
        if (!c) return;
        state.count = parseInt(c.getAttribute('data-count'), 10) || 5;
        $$('#actCount .chip').forEach(function (x) { x.classList.toggle('active', x === c); });
      };
    }
    $('actCancel').onclick = openActivitySheet;
    $('actStart').onclick = function () {
      var topic = $('actTopic').value.trim();
      if (!topic) { toast('请填写学习主题'); return; }
      if (!isConfigured()) {
        closeSheet();
        toast('请先配置模型 API');
        switchView('settings');
        return;
      }
      createActivity(kindId, topic, state.difficulty, state.count);
    };
  }

  function createActivity(kindId, topic, difficulty, count) {
    var created = parse(B.createSession ? B.createSession() : 'null', null);
    if (!created || !created.id) { toast('创建会话失败'); return; }
    try { if (B.renameSession) B.renameSession(created.id, topic); } catch (e) { /* ignore */ }
    var now = Date.now();
    var act = {
      id: 'a' + now + Math.floor(Math.random() * 1000),
      kind: kindId,
      title: topic,
      sessionId: created.id,
      createdAt: now,
      updatedAt: now
    };
    if (kindId === 'practice') act.meta = difficulty + ' · ' + count + ' 题';
    var saved = parse(B.saveActivity ? B.saveActivity(JSON.stringify(act)) : 'null', null);
    if (saved && saved.id) act = saved;
    S.activities.unshift(act);
    S.currentId = created.id;
    S.messages = [];
    S.error = null;
    S.mode = kindId === 'practice' ? 'quiz' : 'tutor';
    closeSheet();
    refreshSessions();
    switchView('chat');
    renderChat();
    renderTopbar();
    updateModeUI();
    updateComposer();

    var prompt;
    if (kindId === 'practice') {
      prompt = '请围绕「' + topic + '」出 ' + count + ' 道' + difficulty + '难度的练习题。请先只给出题目（编号列出，不要给答案），等我作答后再逐题批改并讲解。';
    } else {
      prompt = '请围绕「' + topic + '」给我上一堂循序渐进的引导课：先用一两句话说明它解决什么问题，再分步骤讲解核心概念，每讲完一个关键点就向我提出一个小问题检查理解。';
    }
    submit(prompt);
  }

  function openActivity(a) {
    if (!a) return;
    var s = parse(B.getSession ? B.getSession(a.sessionId) : 'null', null);
    if (!s) { toast('活动对应的会话已不存在'); return; }
    if (S.streaming) { toast('正在生成回答，请先停止'); return; }
    S.currentId = a.sessionId;
    S.error = null;
    try { if (B.setActive) B.setActive(a.sessionId); } catch (e) { /* ignore */ }
    loadCurrent();
    closeDrawer();
    switchView('chat');
    renderChat();
    renderTopbar();
    scrollToBottom(true);
  }

  // ----------------------------------------------------------------- library

  function buildLibraryView() {
    $('view-library').innerHTML =
      '<div class="page">' +
        '<div class="search-box">' + ic('search') +
          '<input id="libSearch" type="text" placeholder="搜索对话" autocomplete="off" autocapitalize="off" spellcheck="false">' +
        '</div>' +
        '<div class="section-head">Conversations <small id="libCount"></small></div>' +
        '<div id="libList" class="lib-list"></div>' +
      '</div>';

    $('libSearch').addEventListener('input', function () {
      S.libraryQuery = this.value;
      renderLibraryList();
    });
    $('libList').onclick = function (ev) {
      var del = ev.target.closest('.lib-del');
      if (del) { ev.stopPropagation(); askDeleteSession(del.getAttribute('data-del')); return; }
      var row = ev.target.closest('.lib-row');
      if (row) openSession(row.getAttribute('data-id'));
    };
  }

  function renderLibrary() {
    if ($('libSearch')) $('libSearch').value = S.libraryQuery || '';
    renderLibraryList();
  }

  function renderLibraryList() {
    var box = $('libList');
    if (!box) return;
    var q = (S.libraryQuery || '').trim().toLowerCase();
    var list = S.sessions.filter(function (s) {
      return !q || String(s.title || '').toLowerCase().indexOf(q) >= 0;
    });
    $('libCount').textContent = S.sessions.length ? (q ? list.length + ' / ' + S.sessions.length : String(S.sessions.length)) : '';
    if (!list.length) {
      box.innerHTML = '<div class="empty-block">' +
        '<div class="eb-ic">' + ic(q ? 'search' : 'message-square') + '</div>' +
        '<div class="eb-title">' + (q ? '没有找到匹配的对话' : '还没有对话') + '</div>' +
        '<p class="eb-text">' + (q ? '换一个关键词试试。' : '在 Chat 里问第一个问题，对话会自动保存在这里。') + '</p>' +
        '</div>';
      return;
    }
    box.innerHTML = list.map(function (s) {
      return '<div class="lib-row" data-id="' + esc(s.id) + '" role="button" tabindex="0">' +
        '<span class="lib-ic">' + ic('message-square') + '</span>' +
        '<span class="lib-main">' +
          '<span class="lib-title">' + esc(s.title || '新对话') + '</span>' +
          '<span class="lib-meta">' + (s.count || 0) + ' 条消息 · ' + esc(relTime(s.updatedAt)) + '</span>' +
        '</span>' +
        '<button type="button" class="lib-del" data-del="' + esc(s.id) + '" aria-label="删除会话">' + ic('trash-2') + '</button>' +
        '</div>';
    }).join('');
  }

  // ---------------------------------------------------------------- settings

  function buildSettingsView() {
    $('view-settings').innerHTML =
      '<div class="page">' +
        '<div class="set-card" id="cardModel">' +
          '<h2 class="set-title">模型服务</h2>' +
          '<p class="set-desc">独立模式直接连接任意兼容 OpenAI Chat Completions 的模型 API，密钥只保存在本机。</p>' +
          '<div class="chips" id="setPresets">' + PRESETS.map(function (p) {
            return '<button type="button" class="chip" data-preset="' + p.key + '">' + esc(p.name) + '</button>';
          }).join('') + '</div>' +
          '<label class="field"><span>API 地址</span><input id="setBaseUrl" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://api.openai.com/v1"></label>' +
          '<label class="field"><span>API Key</span><div class="pw-wrap">' +
            '<input id="setApiKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-...">' +
            '<button type="button" class="pw-eye" id="setEye" aria-label="显示或隐藏密钥">' + ic('eye') + '</button>' +
          '</div></label>' +
          '<label class="field"><span>模型</span><input id="setModel" type="text" list="modelList" autocomplete="off" spellcheck="false" placeholder="例如 gpt-4o-mini"><datalist id="modelList"></datalist></label>' +
          '<label class="field"><span>系统提示词</span><textarea id="setSys" rows="3"></textarea></label>' +
          '<div class="field-row"><span>温度 <em id="setTempVal">0.7</em></span><input type="range" id="setTemp" min="0" max="2" step="0.1"></div>' +
          '<div class="field-row"><span>携带历史条数 <em id="setHistVal">20</em></span><input type="range" id="setHist" min="1" max="100" step="1"></div>' +
          '<div class="test-row"><button type="button" class="btn-outline" id="btnTest">测试连接</button><span class="test-result" id="testResult" hidden></span></div>' +
          '<button type="button" class="btn-primary block" id="btnSave">保存设置</button>' +
        '</div>' +

        '<div class="set-card">' +
          '<h2 class="set-title">外观</h2>' +
          '<p class="set-desc">沿用电脑端的主题配色：Snow 纯白极简、Cream 暖白、Dark 深色。</p>' +
          '<div class="theme-grid">' +
            '<button type="button" class="theme-opt" data-theme="snow"><span class="swatch snow"></span>Snow<small>纯白极简</small></button>' +
            '<button type="button" class="theme-opt" data-theme="cream"><span class="swatch cream"></span>Cream<small>暖白纸感</small></button>' +
            '<button type="button" class="theme-opt" data-theme="dark"><span class="swatch dark"></span>Dark<small>深色夜间</small></button>' +
          '</div>' +
        '</div>' +

        '<div class="set-card">' +
          '<h2 class="set-title">DeepTutor 服务器</h2>' +
          '<p class="set-desc">连接电脑、NAS 或服务器上运行的 DeepTutor，在手机上打开完整电脑端工作台（知识库、深度研究、书籍、掌握路径等）。</p>' +
          '<label class="field"><span>服务器地址</span><input id="setServer" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://192.168.1.100:3782"></label>' +
          '<button type="button" class="btn-primary block" id="btnConnectServer">连接并打开</button>' +
        '</div>' +

        '<div class="set-card">' +
          '<h2 class="set-title">对话</h2>' +
          '<button type="button" class="row-btn" id="btnDefaultMode"><span>默认模式</span><span class="row-val"><span id="defaultModeLabel">通用对话</span>' + ic('chevron-right') + '</span></button>' +
          '<button type="button" class="row-btn danger" id="btnClearAll"><span>清除全部会话</span><span class="row-val">' + ic('trash-2') + '</span></button>' +
        '</div>' +

        '<div class="set-card about-card">' +
          '<img class="about-logo" src="logo-black.png" alt="DeepTutor">' +
          '<div class="about-name">DeepTutor</div>' +
          '<div class="about-sub">Android v<span id="verText"></span> · Apache-2.0</div>' +
          '<button type="button" class="link-btn" id="btnGithub">github.com/HKUDS/DeepTutor' + ic('arrow-up-right') + '</button>' +
        '</div>' +
      '</div>';

    $('setPresets').onclick = function (ev) {
      var chip = ev.target.closest('.chip');
      if (!chip) return;
      var key = chip.getAttribute('data-preset');
      var p = null;
      for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].key === key) p = PRESETS[i];
      if (!p) return;
      $('setBaseUrl').value = p.baseUrl;
      $('setModel').value = p.model;
      $('modelList').innerHTML = p.models.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('');
      $$('#setPresets .chip').forEach(function (x) { x.classList.toggle('active', x === chip); });
      toast('已填入 ' + p.name + ' 配置，填写 API Key 后保存');
    };

    $('setEye').onclick = function () {
      var input = $('setApiKey');
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      this.innerHTML = ic(show ? 'eye-off' : 'eye');
    };

    $('setTemp').addEventListener('input', function () { $('setTempVal').textContent = Number(this.value).toFixed(1); });
    $('setHist').addEventListener('input', function () { $('setHistVal').textContent = String(this.value); });

    $('btnTest').onclick = testConnection;
    $('btnSave').onclick = saveSettingsFromForm;
    $('btnConnectServer').onclick = function () { connectServer($('setServer').value); };
    $('btnDefaultMode').onclick = openDefaultModeSheet;
    $('btnClearAll').onclick = function () {
      confirmDialog('清除全部会话', '所有对话、学习活动与消息都会被永久删除（模型设置保留），无法恢复。', '全部清除', true, clearAllSessions);
    };
    $('btnGithub').onclick = function () {
      try { if (B.openExternal) B.openExternal('https://github.com/HKUDS/DeepTutor'); } catch (e) { /* ignore */ }
    };

    $$('.theme-opt').forEach(function (el) {
      el.onclick = function () {
        var name = el.getAttribute('data-theme');
        applyTheme(name);
        var res = parse(B.saveSettings ? B.saveSettings(JSON.stringify(S.settings)) : 'null', null);
        if (res && res.ok) S.settings = res.settings;
      };
    });
  }

  function fillSettingsForm() {
    if (!$('setBaseUrl')) return;
    var st = S.settings;
    $('setBaseUrl').value = st.baseUrl || '';
    $('setApiKey').value = st.apiKey || '';
    $('setModel').value = st.model || '';
    $('setSys').value = st.systemPrompt || '';
    $('setTemp').value = st.temperature;
    $('setTempVal').textContent = Number(st.temperature).toFixed(1);
    $('setHist').value = st.historyLimit;
    $('setHistVal').textContent = String(st.historyLimit);
    $('setServer').value = st.serverUrl || '';
    $('verText').textContent = S.version || '';
    $('defaultModeLabel').textContent = modeName(st.defaultMode || 'chat');
    $('testResult').hidden = true;
    $('btnTest').disabled = false;
    $('btnTest').textContent = '测试连接';
    $('setApiKey').type = 'password';
    $('setEye').innerHTML = ic('eye');
    $$('.theme-opt').forEach(function (el) { el.classList.toggle('active', el.getAttribute('data-theme') === st.theme); });
    var matched = null;
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].baseUrl === st.baseUrl) matched = PRESETS[i];
    $$('#setPresets .chip').forEach(function (x) { x.classList.toggle('active', !!matched && x.getAttribute('data-preset') === matched.key); });
    $('modelList').innerHTML = matched ? matched.models.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('') : '';
  }

  function saveSettingsFromForm() {
    var cfg = {
      baseUrl: $('setBaseUrl').value.trim(),
      apiKey: $('setApiKey').value.trim(),
      model: $('setModel').value.trim(),
      systemPrompt: $('setSys').value,
      temperature: parseFloat($('setTemp').value),
      historyLimit: parseInt($('setHist').value, 10),
      theme: S.settings.theme || 'snow',
      defaultMode: S.settings.defaultMode || 'chat',
      serverUrl: $('setServer').value.trim()
    };
    var res = parse(B.saveSettings ? B.saveSettings(JSON.stringify(cfg)) : 'null', null);
    if (!res) { toast('保存失败'); return; }
    if (!res.ok) { toast(res.error || '保存失败'); return; }
    S.settings = res.settings;
    applyTheme(S.settings.theme);
    fillSettingsForm();
    updateModeUI();
    renderChat();
    toast('设置已保存');
  }

  function testConnection() {
    var cfg = {
      baseUrl: $('setBaseUrl').value.trim(),
      apiKey: $('setApiKey').value.trim(),
      model: $('setModel').value.trim()
    };
    if (!/^https?:\/\//i.test(cfg.baseUrl)) {
      showTestResult({ ok: false, message: 'API 地址需要以 http:// 或 https:// 开头' });
      return;
    }
    if (!cfg.model) { showTestResult({ ok: false, message: '请填写模型名称' }); return; }
    $('btnTest').disabled = true;
    $('btnTest').textContent = '测试中…';
    $('testResult').hidden = true;
    try {
      if (B.testConnection) B.testConnection(JSON.stringify(cfg));
      else testDone({ ok: false, message: '当前环境不支持测试' });
    } catch (e) {
      testDone({ ok: false, message: '测试失败' });
    }
  }

  function testDone(res) {
    if ($('btnTest')) { $('btnTest').disabled = false; $('btnTest').textContent = '测试连接'; }
    showTestResult(res);
  }

  function showTestResult(res) {
    var box = $('testResult');
    if (!box) return;
    box.hidden = false;
    box.className = 'test-result ' + (res.ok ? 'ok' : 'err');
    box.textContent = res.message || (res.ok ? '连接成功' : '连接失败');
  }

  function openDefaultModeSheet() {
    var html = '<div class="menu-list">' + MODES.map(function (m) {
      var active = (S.settings.defaultMode || 'chat') === m.id;
      return '<button type="button" class="menu-item" data-dmode="' + m.id + '">' +
        '<span class="menu-main"><span class="menu-t">' + esc(m.name) + '</span><span class="menu-d">' + esc(m.desc) + '</span></span>' +
        (active ? ic('check', 'check') : '') + '</button>';
    }).join('') + '</div>';
    openSheet('默认模式', html);
    $$('#sheetBody [data-dmode]').forEach(function (el) {
      el.onclick = function () {
        var id = el.getAttribute('data-dmode');
        var res = parse(B.saveSettings ? B.saveSettings(JSON.stringify(Object.assign({}, S.settings, { defaultMode: id }))) : 'null', null);
        if (res && res.ok) { S.settings = res.settings; S.mode = id; }
        if ($('defaultModeLabel')) $('defaultModeLabel').textContent = modeName(id);
        closeSheet();
        updateModeUI();
        toast('默认模式已更新');
      };
    });
  }

  function clearAllSessions() {
    if (S.streaming) stop();
    try { if (B.clearAllSessions) B.clearAllSessions(); } catch (e) { /* ignore */ }
    S.activities.slice().forEach(function (a) {
      try { if (B.deleteActivity) B.deleteActivity(a.id); } catch (e) { /* ignore */ }
    });
    S.activities = [];
    S.currentId = null;
    S.messages = [];
    S.error = null;
    refreshSessions();
    renderChat();
    renderTopbar();
    renderLearning();
    updateComposer();
    toast('已清除全部会话');
  }

  // ----------------------------------------------------------- server connect

  function normalizeServerUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    var m = s.match(/^(https?:\/\/)([^\/?#]+)(.*)$/i);
    if (!m) return '';
    var authority = m[2];
    // 未写端口时：http 默认补 DeepTutor 的 3782；https 走标准 443（反代 / 穿透场景）
    if (authority.indexOf(':') < 0 && /^http:\/\//i.test(m[1])) authority += ':3782';
    var path = m[3].replace(/\/+$/, '');
    return m[1] + authority + path;
  }

  function connectServer(raw) {
    if (!String(raw || '').trim()) { toast('请填写服务器地址'); return; }
    var url = normalizeServerUrl(raw);
    if (!url) { toast('地址格式不正确，请输入 http:// 或 https:// 开头的地址'); return; }
    var cfg = Object.assign({}, S.settings, { serverUrl: url });
    var res = parse(B.saveSettings ? B.saveSettings(JSON.stringify(cfg)) : 'null', null);
    if (res && res.ok) S.settings = res.settings;
    if ($('setServer')) $('setServer').value = url;
    try {
      if (B.openRemote) B.openRemote(url);
      else toast('当前环境无法打开服务器');
    } catch (e) {
      toast('无法打开服务器');
    }
  }

  // -------------------------------------------------------- sheets & dialogs

  function openSheet(title, bodyHtml) {
    $('sheetTitle').textContent = title;
    $('sheetBody').innerHTML = bodyHtml;
    $('sheet').classList.add('show');
    $('sheetMask').classList.add('show');
  }

  function closeSheet() {
    $('sheet').classList.remove('show');
    $('sheetMask').classList.remove('show');
  }

  function openDialog(html) {
    $('dialog').innerHTML = html;
    $('dialog').classList.add('show');
    $('dialogMask').classList.add('show');
  }

  function closeDialog() {
    $('dialog').classList.remove('show');
    $('dialogMask').classList.remove('show');
  }

  function confirmDialog(title, text, okText, danger, onOk) {
    openDialog('<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn-ghost" id="dlgCancel">取消</button>' +
      '<button type="button" class="btn-solid' + (danger ? ' danger' : '') + '" id="dlgOk">' + esc(okText || '确定') + '</button>' +
      '</div>');
    $('dlgCancel').onclick = closeDialog;
    $('dlgOk').onclick = function () { closeDialog(); if (onOk) onOk(); };
  }

  function promptDialog(title, value, placeholder, okText, onOk) {
    openDialog('<h3>' + esc(title) + '</h3>' +
      '<label class="field"><input type="text" id="dlgInput" autocomplete="off" placeholder="' + esc(placeholder || '') + '" value="' + esc(value || '') + '"></label>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn-ghost" id="dlgCancel">取消</button>' +
      '<button type="button" class="btn-solid" id="dlgOk">' + esc(okText || '确定') + '</button>' +
      '</div>');
    var input = $('dlgInput');
    var ok = function () { var v = input.value.trim(); closeDialog(); if (onOk) onOk(v); };
    $('dlgCancel').onclick = closeDialog;
    $('dlgOk').onclick = ok;
    input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
    setTimeout(function () { try { input.focus(); } catch (e) { /* ignore */ } }, 60);
  }

  function openServerGate(title, desc) {
    var defaultUrl = (S.settings && S.settings.serverUrl) || '';
    openDialog(
      '<div class="dialog-icon">' + ic('server') + '</div>' +
      '<h3>' + esc(title || '连接 DeepTutor 服务器') + '</h3>' +
      '<p>' + esc(desc || '') + (desc ? '。' : '') + '该功能运行在 DeepTutor 服务器上，连接后即可在完整工作台中使用。</p>' +
      '<label class="field"><span>DeepTutor 服务器地址</span><input type="text" id="gateUrl" inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://192.168.1.100:3782" value="' + esc(defaultUrl) + '"></label>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn-ghost" id="gateCancel">取消</button>' +
      '<button type="button" class="btn-solid" id="gateOk">连接并打开</button>' +
      '</div>');
    $('gateCancel').onclick = closeDialog;
    $('gateOk').onclick = function () {
      var v = $('gateUrl').value;
      closeDialog();
      connectServer(v);
    };
  }

  // ------------------------------------------------------------- view router

  function renderTabbar() {
    $('tabbar').innerHTML = TABS.map(function (t) {
      return '<button type="button" class="tab' + (S.view === t.view ? ' active' : '') + '" data-view="' + t.view + '">' +
        ic(t.icon) + '<span>' + t.label + '</span></button>';
    }).join('');
    $$('#tabbar .tab').forEach(function (el) {
      el.onclick = function () { switchView(el.getAttribute('data-view')); };
    });
  }

  function switchView(view) {
    if (!view) view = 'chat';
    S.view = view;
    // 本地工作台视图按需创建容器，必须在切换 active 之前完成
    if (LOCAL_VIEWS[view] && !$('view-' + view)) {
      var c = document.createElement('section');
      c.id = 'view-' + view;
      c.className = 'view';
      $('main').appendChild(c);
    }
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + view); });
    closeDrawer();
    renderDrawerNav();
    renderTopbar();
    renderTabbar();
    if (view === 'chat') {
      renderChat();
      updateComposer();
    } else if (view === 'learning') {
      renderLearning();
    } else if (view === 'library') {
      renderLibrary();
    } else if (view === 'settings') {
      fillSettingsForm();
    } else if (LOCAL_VIEWS[view]) {
      var container = $('view-' + view);
      var L = window.__dtLocal;
      var mod = L && L[LOCAL_VIEWS[view]];
      if (mod && mod.render) mod.render(container);
      else container.innerHTML = '<div class="page"><div class="empty-block"><div class="eb-title">功能加载中</div><p class="eb-text">如果一直显示，请检查资源完整性。</p></div></div>';
    }
    if (view !== 'chat') {
      window.scrollTo(0, 0);
      var act = document.querySelector('.view.active');
      if (act) act.scrollTop = 0;
    }
  }

  // ------------------------------------------------------------------ events

  function bindGlobal() {
    $('input').addEventListener('input', function () { autoGrow(); updateComposer(); });
    $('input').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); submit(); }
    });
    $('btnSend').onclick = function () { if (S.streaming) stop(); else submit(); };
    $('btnAttach').onclick = function () {
      var L = window.__dtLocal;
      if (!L || !L.pickText) { toast('当前环境不支持文件导入'); return; }
      toast('正在读取文件…');
      L.pickText().then(function (f) {
        if (!f) return;
        var input = $('input');
        var wrap = '【导入文件：' + f.name + '】\n\n' + f.content + '\n\n（请基于以上文件内容回答）';
        input.value = (input.value ? input.value + '\n\n' : '') + wrap;
        autoGrow();
        updateComposer();
        focusInput();
        toast('已导入「' + f.name + '」');
      }).catch(function (e) { toast(e || '导入失败'); });
    };
    $('btnMode').onclick = openModeSheet;
    $('btnModel').onclick = function () {
      switchView('settings');
      setTimeout(function () {
        var c = $('cardModel');
        if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 60);
    };
    $('emptySetup').onclick = function () {
      switchView('settings');
      setTimeout(function () {
        var c = $('cardModel');
        if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 60);
    };

    $('msgList').onclick = function (ev) {
      var btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'regenerate') { regenerate(); return; }
      if (act === 'copy') {
        var msgEl = btn.closest('.msg');
        var idx = msgEl ? msgEl.getAttribute('data-idx') : null;
        var m = (idx != null && S.messages[Number(idx)]) ? S.messages[Number(idx)] : null;
        if (!m) return;
        copyText(m.content || '');
        btn.innerHTML = ic('check') + '已复制';
        setTimeout(function () { btn.innerHTML = ic('copy') + '复制'; }, 1500);
      }
    };

    $('drawerMask').onclick = closeDrawer;
    $('drawer').addEventListener('click', function (ev) {
      var nav = ev.target.closest('.nav-item');
      if (nav) {
        var key = nav.getAttribute('data-nav');
        var item = null;
        NAV_ITEMS.forEach(function (x) { if (x.key === key) item = x; });
        if (!item) return;
        closeDrawer();
        switchView(item.view);
        return;
      }
      var del = ev.target.closest('.srow-del');
      if (del) { ev.stopPropagation(); askDeleteSession(del.getAttribute('data-del')); return; }
      var row = ev.target.closest('.srow');
      if (row) openSession(row.getAttribute('data-id'));
    });
    $('drawerSearch').onclick = function () { closeDrawer(); switchView('library'); setTimeout(function () { if ($('libSearch')) $('libSearch').focus(); }, 150); };
    $('btnNewConv').onclick = newSession;

    $('sheetMask').onclick = closeSheet;
    $('sheetClose').onclick = closeSheet;
    $('dialogMask').onclick = closeDialog;
  }

  // 从本地工作台（伙伴/精读等）进入一个带专属人格的对话
  function startConversation(opts) {
    if (S.streaming) { toast('正在生成回答，请先停止'); return; }
    if (!isConfigured()) { toast('请先在设置中配置模型 API'); switchView('settings'); return; }
    var created = parse(B.createSession ? B.createSession() : 'null', null);
    if (!created || !created.id) { toast('创建会话失败'); return; }
    var id = created.id;
    try {
      if (B.renameSession) B.renameSession(id, opts.title || '新对话');
      if (B.setSessionSystem && opts.systemPrompt) B.setSessionSystem(id, opts.systemPrompt);
      if (B.setActive) B.setActive(id);
    } catch (e) { /* ignore */ }
    S.currentId = id;
    S.messages = [];
    S.error = null;
    S.mode = 'chat';
    refreshSessions();
    switchView('chat');
    renderChat();
    renderTopbar();
    updateModeUI();
    updateComposer();
    if (opts.firstMessage) {
      setTimeout(function () { submit(opts.firstMessage); }, 60);
    } else {
      focusInput();
    }
  }

  // -------------------------------------------------------------------- init

  function init() {
    var data = parse(B.boot ? B.boot() : '{}', {}) || {};
    var st = data.settings || {};
    S.settings = {
      baseUrl: st.baseUrl || 'https://api.openai.com/v1',
      apiKey: st.apiKey || '',
      model: st.model || 'gpt-4o-mini',
      systemPrompt: st.systemPrompt || '',
      temperature: typeof st.temperature === 'number' ? st.temperature : 0.7,
      historyLimit: st.historyLimit || 20,
      theme: st.theme || 'snow',
      defaultMode: st.defaultMode || 'chat',
      serverUrl: st.serverUrl || ''
    };
    S.sessions = Array.isArray(data.sessions) ? data.sessions : [];
    S.activities = Array.isArray(data.activities) ? data.activities : [];
    S.version = data.version || '';
    S.currentId = data.activeId || null;
    if (S.currentId) {
      var exists = false;
      S.sessions.forEach(function (s) { if (s.id === S.currentId) exists = true; });
      if (!exists) S.currentId = null;
    }
    S.mode = MODES.some(function (m) { return m.id === S.settings.defaultMode; }) ? S.settings.defaultMode : 'chat';

    $('btnAttach').innerHTML = ic('plus');
    $('btnSend').innerHTML = ic('arrow-up');
    $('sheetClose').innerHTML = ic('x');
    $('drawerSearch').innerHTML = ic('search');
    $('btnNewConv').innerHTML = ic('square-pen') + '<span>新建对话</span>';

    buildLearningView();
    buildLibraryView();
    buildSettingsView();
    bindGlobal();
    applyTheme(S.settings.theme);

    loadCurrent();
    refreshSessions();
    updateModeUI();
    switchView('chat');
    renderChat();
    updateComposer();
    autoGrow();
    S.booted = true;
  }

  // Android 返回键：先关浮层，再回 Chat，最后交给系统退出
  window.DTBack = function () {
    if ($('dialog').classList.contains('show')) { closeDialog(); return true; }
    if ($('sheet').classList.contains('show')) { closeSheet(); return true; }
    if (S.drawerOpen) { closeDrawer(); return true; }
    if (S.view !== 'chat') { switchView('chat'); return true; }
    return false;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 调试 / 测试钩子 + 本地工作台（local.js / local2.js）依赖的公共能力
  window.__dtApp = {
    state: S,
    switchView: switchView,
    openActivitySheet: openActivitySheet,
    renderLearning: renderLearning,
    renderMd: mdToHtml,
    openSheetHtml: openSheet,
    closeSheet: closeSheet,
    confirm: confirmDialog,
    prompt: promptDialog,
    toast: toast,
    startConversation: startConversation
  };
})();
