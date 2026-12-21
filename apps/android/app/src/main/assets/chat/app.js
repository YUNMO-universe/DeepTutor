/* DeepTutor 独立模式 —— 页面逻辑（所有数据读写与模型请求由原生层通过 window.DT 桥接完成） */
(function () {
  'use strict';

  var S = {
    settings: null,
    sessions: [],
    currentId: null,
    messages: [],
    streaming: false,
    streamMsg: null,
    streamEl: null,
    renderTimer: 0,
    error: null,
    drawerOpen: false,
    sheetOpen: false,
    confirmCb: null
  };

  var $ = function (id) { return document.getElementById(id); };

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

  // ------------------------------------------------------------------ utils

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function copyText(text) {
    try {
      if (window.DT && DT.copy) { DT.copy(text); return; }
    } catch (e) { /* ignore */ }
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function fmtTime(ts) {
    var d = new Date(ts || Date.now());
    var now = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    if (d.toDateString() === now.toDateString()) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    var y = new Date(now.getTime()); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return '昨天';
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  }

  function configured() {
    return !!(S.settings && S.settings.baseUrl && S.settings.model);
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
          return katex.renderToString(item.tex, {
            displayMode: item.display, throwOnError: false, strict: 'ignore'
          });
        } catch (e) { /* fall through */ }
      }
      return item.display ? '$$' + esc(item.tex) + '$$' : '$' + esc(item.tex) + '$';
    });
    return html;
  }

  /** 代码高亮、复制按钮、语言角标等后处理；streaming 时跳过高亮以省性能。 */
  function decorate(root, streaming) {
    var pres = root.querySelectorAll('pre');
    for (var i = 0; i < pres.length; i++) {
      var pre = pres[i];
      var code = pre.querySelector('code');
      if (!streaming && code && window.hljs) {
        try { hljs.highlightElement(code); } catch (e) { /* ignore */ }
      }
      var lang = '';
      if (code) {
        var mm = (code.className || '').match(/language-([\w+#.-]+)/);
        if (mm) lang = mm[1];
      }
      if (lang) {
        var lab = document.createElement('span');
        lab.className = 'code-lang';
        lab.textContent = lang;
        pre.appendChild(lab);
      }
      if (!streaming) {
        (function (preEl, codeEl) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'code-copy';
          btn.innerHTML = '<svg class="ic"><use href="#i-copy"/></svg>复制';
          btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            copyText(codeEl ? codeEl.innerText : preEl.innerText);
            btn.innerHTML = '<svg class="ic"><use href="#i-check"/></svg>已复制';
            setTimeout(function () {
              btn.innerHTML = '<svg class="ic"><use href="#i-copy"/></svg>复制';
            }, 1500);
          });
          preEl.appendChild(btn);
        })(pre, code);
      }
    }
    var links = root.querySelectorAll('a[href]');
    for (var j = 0; j < links.length; j++) {
      links[j].setAttribute('rel', 'noopener');
    }
  }

  // ------------------------------------------------------------------ header

  function renderHeader() {
    var title = '新对话';
    for (var i = 0; i < S.sessions.length; i++) {
      if (S.sessions[i].id === S.currentId) { title = S.sessions[i].title || '新对话'; break; }
    }
    $('chatTitle').textContent = title;
    $('chatSub').textContent = configured()
      ? '独立模式 · ' + S.settings.model
      : '独立模式 · 未配置模型';
    $('emptyWarn').hidden = configured();
  }

  // ---------------------------------------------------------------- sessions

  function refreshSessions() {
    try { S.sessions = JSON.parse(DT.listSessions()); } catch (e) { /* ignore */ }
    renderSessions();
    renderHeader();
  }

  function renderSessions() {
    var list = $('sessionList');
    list.innerHTML = '';
    $('drawerSub').textContent = S.sessions.length + ' 个会话 · 保存在本机';
    S.sessions.forEach(function (sess) {
      var item = document.createElement('div');
      item.className = 'session-item' + (sess.id === S.currentId ? ' active' : '');
      item.setAttribute('data-id', sess.id);
      var main = document.createElement('div');
      main.className = 'session-main';
      var name = document.createElement('div');
      name.className = 'session-name';
      name.textContent = sess.title || '新对话';
      var meta = document.createElement('div');
      meta.className = 'session-meta';
      meta.textContent = fmtTime(sess.updatedAt) + ' · ' + (sess.count || 0) + ' 条消息';
      main.appendChild(name);
      main.appendChild(meta);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'session-del';
      del.setAttribute('aria-label', '删除会话');
      del.innerHTML = '<svg class="ic"><use href="#i-trash"/></svg>';
      item.appendChild(main);
      item.appendChild(del);
      item.addEventListener('click', function (ev) {
        if (ev.target.closest('.session-del')) {
          askDelete(sess.id, sess.title || '新对话');
          return;
        }
        switchSession(sess.id);
      });
      list.appendChild(item);
    });
  }

  function loadCurrent() {
    S.error = null;
    try {
      var s = JSON.parse(DT.getSession(S.currentId));
      S.messages = (s && s.messages) ? s.messages : [];
    } catch (e) {
      S.messages = [];
    }
  }

  function switchSession(id) {
    if (S.streaming) { toast('正在生成回答，请先点击停止'); return; }
    if (id === S.currentId) { closeDrawer(); return; }
    S.currentId = id;
    try { DT.setActive(id); } catch (e) { /* ignore */ }
    loadCurrent();
    closeDrawer();
    renderSessions();
    renderHeader();
    renderAll();
    scrollToBottom(true);
  }

  function newSession() {
    if (S.streaming) { toast('正在生成回答，请先点击停止'); return; }
    var created;
    try { created = JSON.parse(DT.createSession()); } catch (e) { return; }
    if (!created || !created.id) return;
    S.currentId = created.id;
    S.messages = [];
    S.error = null;
    closeDrawer();
    refreshSessions();
    renderAll();
    $('input').focus();
  }

  function askDelete(id, title) {
    confirmDialog('删除会话', '「' + title + '」及其中的全部消息将被永久删除，无法恢复。', '删除', function () {
      try { DT.deleteSession(id); } catch (e) { /* ignore */ }
      if (id === S.currentId) {
        S.sessions = JSON.parse(DT.listSessions());
        if (S.sessions.length === 0) {
          var created = JSON.parse(DT.createSession());
          S.currentId = created.id;
        } else {
          S.currentId = S.sessions[0].id;
          DT.setActive(S.currentId);
        }
        loadCurrent();
        renderAll();
      }
      refreshSessions();
    });
  }

  // ------------------------------------------------------------------ render

  function nearBottom() {
    var box = $('messages');
    return box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  }

  function scrollToBottom(force) {
    var box = $('messages');
    if (force || nearBottom()) {
      box.scrollTop = box.scrollHeight;
    }
  }

  function buildReasoning(m) {
    var d = document.createElement('details');
    d.className = 'reasoning';
    var sum = document.createElement('summary');
    sum.textContent = m.reasoningDone === false ? '思考中…' : '思考过程';
    var body = document.createElement('div');
    body.className = 'reasoning-body';
    body.textContent = m.reasoning || '';
    d.appendChild(sum);
    d.appendChild(body);
    return d;
  }

  function buildActions(isLastAssistant) {
    var wrap = document.createElement('div');
    wrap.className = 'msg-actions';
    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('data-act', 'copy');
    copyBtn.innerHTML = '<svg class="ic"><use href="#i-copy"/></svg>复制';
    wrap.appendChild(copyBtn);
    if (isLastAssistant) {
      var regen = document.createElement('button');
      regen.type = 'button';
      regen.setAttribute('data-act', 'regenerate');
      regen.innerHTML = '<svg class="ic"><use href="#i-regen"/></svg>重新生成';
      wrap.appendChild(regen);
    }
    return wrap;
  }

  function buildMessage(m, idx, lastAssistantIdx) {
    var role = m.role === 'user' ? 'user' : 'assistant';
    var el = document.createElement('div');
    el.className = 'msg ' + role;
    el.setAttribute('data-idx', String(idx));
    var bubble = document.createElement('div');
    bubble.className = 'bubble';

    if (role === 'assistant') {
      var meta = document.createElement('div');
      meta.className = 'msg-meta';
      meta.innerHTML = '<span class="avatar">DT</span><span>' + esc(S.settings && S.settings.model ? S.settings.model : 'DeepTutor') + '</span>' +
        (m.stopped ? '<span>· 已停止</span>' : '');
      bubble.appendChild(meta);
      if (m.reasoning) bubble.appendChild(buildReasoning(m));
    }

    var md = document.createElement('div');
    md.className = 'md';
    md.innerHTML = mdToHtml(m.content || '');
    decorate(md, false);
    bubble.appendChild(md);

    if (role === 'assistant') {
      bubble.appendChild(buildActions(idx === lastAssistantIdx));
    }
    el.appendChild(bubble);
    return el;
  }

  function renderAll() {
    var list = $('msgList');
    list.innerHTML = '';
    S.streamEl = null;

    var empty = S.messages.length === 0;
    $('emptyState').hidden = !empty;
    list.hidden = empty;

    if (empty) {
      renderHeader();
      return;
    }

    var lastAssistant = -1;
    for (var i = S.messages.length - 1; i >= 0; i--) {
      if (S.messages[i].role === 'assistant') { lastAssistant = i; break; }
    }
    var frag = document.createDocumentFragment();
    for (var k = 0; k < S.messages.length; k++) {
      var isLast = (S.messages[k].role === 'assistant' && k === lastAssistant);
      frag.appendChild(buildMessage(S.messages[k], k, isLast ? k : -1));
    }
    list.appendChild(frag);

    if (S.error) appendErrorBubble(S.error);
    scrollToBottom(true);
  }

  function appendErrorBubble(text) {
    var list = $('msgList');
    var old = list.querySelector('.msg.error');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'msg assistant error';
    var bubble = document.createElement('div');
    bubble.className = 'bubble';
    var meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.innerHTML = '<span class="avatar" style="background:var(--danger)">!</span><span>请求失败</span>';
    var md = document.createElement('div');
    md.className = 'md';
    md.textContent = text;
    var actions = document.createElement('div');
    actions.className = 'msg-actions';
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.setAttribute('data-act', 'regenerate');
    retry.innerHTML = '<svg class="ic"><use href="#i-regen"/></svg>重试';
    actions.appendChild(retry);
    bubble.appendChild(meta);
    bubble.appendChild(md);
    bubble.appendChild(actions);
    el.appendChild(bubble);
    list.appendChild(el);
    list.hidden = false;
    $('emptyState').hidden = true;
    scrollToBottom(true);
  }

  // --------------------------------------------------------------- streaming

  function startStreamingUI() {
    S.streaming = true;
    S.error = null;
    S.streamMsg = { role: 'assistant', content: '', reasoning: '', stopped: false, reasoningDone: false };
    S.messages.push(S.streamMsg);
    $('emptyState').hidden = true;
    $('msgList').hidden = false;

    var el = document.createElement('div');
    el.className = 'msg assistant';
    var bubble = document.createElement('div');
    bubble.className = 'bubble';
    var meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.innerHTML = '<span class="avatar">DT</span><span>' + esc(S.settings.model) + '</span>';
    var reasoning = document.createElement('details');
    reasoning.className = 'reasoning';
    reasoning.hidden = true;
    reasoning.innerHTML = '<summary>思考中…</summary><div class="reasoning-body"></div>';
    var md = document.createElement('div');
    md.className = 'md';
    var typing = document.createElement('div');
    typing.className = 'typing';
    typing.innerHTML = '<i></i><i></i><i></i>';
    bubble.appendChild(meta);
    bubble.appendChild(reasoning);
    bubble.appendChild(md);
    bubble.appendChild(typing);
    el.appendChild(bubble);
    $('msgList').appendChild(el);
    S.streamEl = el;
    updateComposer();
    scrollToBottom(true);
  }

  function scheduleStreamRender() {
    if (S.renderTimer) return;
    S.renderTimer = setTimeout(function () {
      S.renderTimer = 0;
      renderStream();
    }, 90);
  }

  function renderStream() {
    if (!S.streamEl || !S.streamMsg) return;
    var m = S.streamMsg;
    var wasNear = nearBottom();
    var reasoning = S.streamEl.querySelector('.reasoning');
    var rBody = reasoning.querySelector('.reasoning-body');
    if (m.reasoning) {
      reasoning.hidden = false;
      rBody.textContent = m.reasoning;
      reasoning.querySelector('summary').textContent = m.reasoningDone ? '思考过程' : '思考中…';
    } else {
      reasoning.hidden = true;
    }
    var md = S.streamEl.querySelector('.md');
    var typing = S.streamEl.querySelector('.typing');
    if (m.content) {
      typing.hidden = true;
      md.innerHTML = mdToHtml(m.content) + '<span class="cursor"></span>';
      decorate(md, true);
    } else {
      md.innerHTML = '';
      typing.hidden = false;
    }
    if (wasNear) scrollToBottom(true);
  }

  function updateComposer() {
    var btn = $('btnSend');
    if (S.streaming) {
      btn.classList.add('stop');
      btn.classList.remove('disabled');
      btn.innerHTML = '<svg class="ic"><use href="#i-stop"/></svg>';
      btn.setAttribute('aria-label', '停止生成');
    } else {
      btn.classList.remove('stop');
      btn.innerHTML = '<svg class="ic"><use href="#i-send"/></svg>';
      btn.setAttribute('aria-label', '发送');
      btn.classList.toggle('disabled', !$('input').value.trim());
    }
  }

  // ------------------------------------------------------------ native hooks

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

  window.__dtDone = function (jsonStr) {
    if (S.renderTimer) { clearTimeout(S.renderTimer); S.renderTimer = 0; }
    S.streaming = false;
    S.streamMsg = null;
    S.streamEl = null;
    try {
      var s = JSON.parse(DT.getSession(S.currentId));
      S.messages = (s && s.messages) ? s.messages : [];
    } catch (e) { /* ignore */ }
    refreshSessions();
    renderAll();
    updateComposer();
    scrollToBottom(true);
  };

  window.__dtError = function (message) {
    if (S.renderTimer) { clearTimeout(S.renderTimer); S.renderTimer = 0; }
    S.streaming = false;
    S.streamMsg = null;
    S.streamEl = null;
    S.error = message || '请求失败';
    try {
      var s = JSON.parse(DT.getSession(S.currentId));
      S.messages = (s && s.messages) ? s.messages : [];
    } catch (e) { /* ignore */ }
    refreshSessions();
    renderAll();
    updateComposer();
  };

  window.__dtTest = function (jsonStr) {
    var res;
    try { res = JSON.parse(jsonStr); } catch (e) { res = { ok: false, message: '解析结果失败' }; }
    var box = $('testResult');
    box.hidden = false;
    box.className = 'test-result ' + (res.ok ? 'ok' : 'err');
    box.textContent = res.message || (res.ok ? '连接成功' : '连接失败');
    var btn = $('btnTest');
    btn.disabled = false;
    btn.textContent = '测试连接';
  };

  // ------------------------------------------------------------------ sending

  function submit() {
    var input = $('input');
    var text = input.value.trim();
    if (!text || S.streaming) return;
    if (!configured()) {
      toast('请先配置模型');
      openSettings();
      return;
    }
    var res;
    try { res = JSON.parse(DT.send(S.currentId, text, false)); }
    catch (e) { res = { ok: false, error: '发送失败：' + e }; }
    if (!res.ok) { toast(res.error || '发送失败'); return; }
    input.value = '';
    autoGrow();
    S.error = null;
    S.messages.push({ role: 'user', content: text });
    renderHeader();
    renderAll();
    startStreamingUI();
    // 标题可能因首条消息而更新
    refreshSessions();
  }

  function regenerate() {
    if (S.streaming) return;
    if (!configured()) { toast('请先配置模型'); openSettings(); return; }
    if (!S.messages.length) return;
    var res;
    try { res = JSON.parse(DT.send(S.currentId, '', true)); }
    catch (e) { res = { ok: false, error: '发送失败：' + e }; }
    if (!res.ok) { toast(res.error || '无法重新生成'); return; }
    S.error = null;
    while (S.messages.length && S.messages[S.messages.length - 1].role === 'assistant') {
      S.messages.pop();
    }
    if (!S.messages.length || S.messages[S.messages.length - 1].role !== 'user') {
      toast('没有可重新生成的提问');
      return;
    }
    renderAll();
    startStreamingUI();
  }

  function stop() {
    if (!S.streaming) return;
    try { DT.stop(); } catch (e) { /* ignore */ }
    toast('正在停止…');
  }

  // ---------------------------------------------------------------- settings

  function fillSettingsForm() {
    var st = S.settings || {};
    $('setBaseUrl').value = st.baseUrl || '';
    $('setApiKey').value = st.apiKey || '';
    $('setModel').value = st.model || '';
    $('setSystem').value = st.systemPrompt || '';
    $('setTemp').value = (st.temperature == null ? 0.7 : st.temperature);
    $('tempVal').textContent = Number($('setTemp').value).toFixed(1);
    $('setHist').value = st.historyLimit || 20;
    $('testResult').hidden = true;
    $('btnTest').disabled = false;
    $('btnTest').textContent = '测试连接';
    renderPresetChips();
  }

  function currentPreset() {
    var url = ($('setBaseUrl').value || '').trim().replace(/\/+$/, '');
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].baseUrl.replace(/\/+$/, '') === url) return PRESETS[i];
    }
    return null;
  }

  function renderPresetChips() {
    var box = $('presetChips');
    box.innerHTML = '';
    var active = currentPreset();
    PRESETS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (active && active.key === p.key ? ' active' : '');
      b.textContent = p.name;
      b.addEventListener('click', function () {
        $('setBaseUrl').value = p.baseUrl === 'http://192.168.1.100:11434/v1' ? '' : p.baseUrl;
        if (p.key === 'ollama') {
          $('setBaseUrl').placeholder = 'http://电脑局域网IP:11434/v1';
        } else {
          $('setBaseUrl').placeholder = 'https://api.openai.com/v1';
        }
        $('setModel').value = p.model;
        renderPresetChips();
        renderModelChips();
      });
      box.appendChild(b);
    });
    renderModelChips();
  }

  function renderModelChips() {
    var box = $('modelChips');
    box.innerHTML = '';
    var p = currentPreset();
    if (!p) return;
    p.models.forEach(function (name) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = name;
      b.addEventListener('click', function () {
        $('setModel').value = name;
        renderModelChips();
      });
      box.appendChild(b);
    });
  }

  function collectSettings() {
    var baseUrl = ($('setBaseUrl').value || '').trim();
    var model = ($('setModel').value || '').trim();
    var temp = parseFloat($('setTemp').value);
    if (isNaN(temp)) temp = 0.7;
    var hist = parseInt($('setHist').value, 10);
    if (isNaN(hist) || hist < 1) hist = 20;
    return {
      baseUrl: baseUrl,
      apiKey: ($('setApiKey').value || '').trim(),
      model: model,
      systemPrompt: ($('setSystem').value || '').trim(),
      temperature: temp,
      historyLimit: Math.min(hist, 100)
    };
  }

  function openSettings() {
    fillSettingsForm();
    closeDrawer();
    S.sheetOpen = true;
    $('settingsSheet').classList.add('open');
  }

  function closeSettings() {
    S.sheetOpen = false;
    $('settingsSheet').classList.remove('open');
  }

  function saveSettings() {
    var data = collectSettings();
    var res;
    try { res = JSON.parse(DT.saveSettings(JSON.stringify(data))); }
    catch (e) { res = { ok: false, error: String(e) }; }
    if (!res.ok) { toast(res.error || '保存失败'); return; }
    S.settings = res.settings;
    closeSettings();
    toast('设置已保存');
    renderHeader();
    renderAll();
  }

  function testConnection() {
    var data = collectSettings();
    var btn = $('btnTest');
    btn.disabled = true;
    btn.textContent = '测试中…';
    var box = $('testResult');
    box.hidden = false;
    box.className = 'test-result';
    box.textContent = '正在连接 ' + (data.baseUrl || '（未填写地址）') + ' …';
    try { DT.testConnection(JSON.stringify(data)); }
    catch (e) { window.__dtTest(JSON.stringify({ ok: false, message: '调用失败：' + e })); }
  }

  // ------------------------------------------------------------ drawer / ui

  function openDrawer() {
    S.drawerOpen = true;
    $('drawer').classList.add('open');
    $('drawerMask').classList.add('open');
    renderSessions();
  }

  function closeDrawer() {
    S.drawerOpen = false;
    $('drawer').classList.remove('open');
    $('drawerMask').classList.remove('open');
  }

  function confirmDialog(title, text, okText, cb) {
    S.confirmCb = cb;
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmOk').textContent = okText || '确定';
    $('confirmMask').classList.add('open');
  }

  function closeConfirm() {
    S.confirmCb = null;
    $('confirmMask').classList.remove('open');
  }

  function autoGrow() {
    var ta = $('input');
    ta.style.height = 'auto';
    var h = Math.min(ta.scrollHeight, 132);
    ta.style.height = Math.max(h, 24) + 'px';
  }

  window.DTBack = function () {
    if ($('confirmMask').classList.contains('open')) { closeConfirm(); return true; }
    if (S.sheetOpen) { closeSettings(); return true; }
    if (S.drawerOpen) { closeDrawer(); return true; }
    return false;
  };

  function share() {
    var lines = [];
    var title = 'DeepTutor 对话';
    for (var i = 0; i < S.sessions.length; i++) {
      if (S.sessions[i].id === S.currentId) { title = S.sessions[i].title || title; break; }
    }
    S.messages.forEach(function (m) {
      if (m.role === 'user') lines.push('【我】\n' + m.content);
      else if (m.role === 'assistant' && m.content) lines.push('【DeepTutor】\n' + m.content);
    });
    if (!lines.length) { toast('当前会话还没有内容'); return; }
    try { DT.shareText(title, lines.join('\n\n')); } catch (e) { toast('分享失败'); }
  }

  // -------------------------------------------------------------------- bind

  function bind() {
    $('btnMenu').addEventListener('click', openDrawer);
    $('btnDrawerClose').addEventListener('click', closeDrawer);
    $('drawerMask').addEventListener('click', closeDrawer);
    $('btnDrawerNew').addEventListener('click', newSession);
    $('btnNew').addEventListener('click', newSession);
    $('btnSettings').addEventListener('click', openSettings);
    $('btnSettingsClose').addEventListener('click', closeSettings);
    $('btnShare').addEventListener('click', share);
    $('btnSaveSettings').addEventListener('click', saveSettings);
    $('btnTest').addEventListener('click', testConnection);

    $('btnToggleKey').addEventListener('click', function () {
      var input = $('setApiKey');
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      this.textContent = show ? '隐藏' : '显示';
    });

    $('setTemp').addEventListener('input', function () {
      $('tempVal').textContent = Number(this.value).toFixed(1);
    });
    $('setBaseUrl').addEventListener('input', function () {
      if (currentPreset()) renderPresetChips();
    });

    $('btnSend').addEventListener('click', function () {
      if (S.streaming) stop(); else submit();
    });

    var input = $('input');
    input.addEventListener('input', function () { autoGrow(); updateComposer(); });
    input.addEventListener('keydown', function (ev) {
      // 外接键盘：Ctrl/Cmd + Enter 发送
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        submit();
      }
    });

    document.querySelectorAll('.suggest').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-prompt') || '';
        input.value = p;
        autoGrow();
        updateComposer();
        input.focus();
        input.setSelectionRange(p.length, p.length);
      });
    });

    // 消息操作按钮（事件委托）
    $('msgList').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'regenerate') { regenerate(); return; }
      if (act === 'copy') {
        var msgEl = btn.closest('.msg');
        var idx = msgEl ? Number(msgEl.getAttribute('data-idx')) : -1;
        var m = idx >= 0 ? S.messages[idx] : null;
        if (m) {
          copyText(m.content || '');
          toast('已复制到剪贴板');
        }
      }
    });

    // 确认弹窗
    $('confirmCancel').addEventListener('click', closeConfirm);
    $('confirmOk').addEventListener('click', function () {
      var cb = S.confirmCb;
      closeConfirm();
      if (cb) cb();
    });
    $('confirmMask').addEventListener('click', function (ev) {
      if (ev.target === $('confirmMask')) closeConfirm();
    });
  }

  // -------------------------------------------------------------------- init

  function init() {
    if (!window.DT) {
      document.body.innerHTML = '<p style="padding:24px;color:#667085">未找到原生桥接，无法启动独立模式。</p>';
      return;
    }
    var boot;
    try { boot = JSON.parse(DT.boot()); }
    catch (e) {
      document.body.innerHTML = '<p style="padding:24px;color:#667085">初始化失败：' + esc(e) + '</p>';
      return;
    }
    S.settings = boot.settings || {};
    S.sessions = boot.sessions || [];
    S.currentId = boot.activeId;
    if (!S.currentId) {
      try {
        var created = JSON.parse(DT.createSession());
        S.currentId = created.id;
        S.sessions = JSON.parse(DT.listSessions());
      } catch (e) { /* ignore */ }
    }
    loadCurrent();
    bind();
    renderSessions();
    renderHeader();
    renderAll();
    updateComposer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
