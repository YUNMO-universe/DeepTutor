/* ==========================================================================
   DeepTutor for Android — 本地功能工作台
   --------------------------------------------------------------------------
   电脑端的 8 个进阶功能在这里全部实现为「纯本地」版本，不需要连接服务器：
     partners / space / calendar / kanban / cowriter / books / mastery / reading
   数据统一通过 window.DTApp 的通用集合存储 colList/colSave/colDelete 保存在
   应用私有目录；AI 能力通过 ask()（一次性流式生成）调用用户已配置的模型。
   本文件只依赖 app.js 暴露的 window.__dtApp 与少量公共工具，不改动聊天主流程。
   ========================================================================== */
(function () {
  'use strict';

  var B = window.DTApp || window.DT || {};
  var A = window.__dtApp || {};

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function parse(str, fallback) {
    try { return JSON.parse(str); } catch (e) { return fallback; }
  }
  function ic(name, cls) {
    return '<span class="ic ' + (cls || '') + '">' + ((window.DT_ICONS || {})[name] || '') + '</span>';
  }
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function uid() { return 'c' + Date.now() + Math.floor(Math.random() * 1000); }
  function fmtDate(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtTime(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  // -------------------------------------------------------------- data layer

  function colList(name) { return parse(B.colList ? B.colList(name) : '[]', []) || []; }
  function colSave(name, obj) {
    var r = parse(B.colSave ? B.colSave(name, JSON.stringify(obj)) : 'null', null);
    return r && r.item ? r.item : null;
  }
  function colDelete(name, id) { if (B.colDelete) B.colDelete(name, id); }
  function colClear(name) { if (B.colClear) B.colClear(name); }

  // 一次性生成：返回一个 Promise<string>，失败时 reject(message)
  var askSeq = 0;
  var askWaiters = {};
  window.__dtAskResult = function (id, text, error) {
    var w = askWaiters[id];
    if (!w) return;
    delete askWaiters[id];
    if (w.timer) clearTimeout(w.timer);
    if (error) w.reject(error); else w.resolve(text || '');
  };
  function ask(system, prompt) {
    return new Promise(function (resolve, reject) {
      var id = 'q' + (++askSeq) + '_' + Date.now();
      var timer = setTimeout(function () {
        delete askWaiters[id];
        reject('生成超时，请重试');
      }, 180000);
      askWaiters[id] = { resolve: resolve, reject: reject, timer: timer };
      try {
        if (B.ask) B.ask(id, system, prompt);
        else { clearTimeout(timer); delete askWaiters[id]; reject('当前环境不支持 AI 生成'); }
      } catch (e) {
        clearTimeout(timer); delete askWaiters[id]; reject(e.message || '生成失败');
      }
    });
  }

  // 文本导入：Promise<{name, content}>。取消返回 null。
  var pickWaiter = null;
  window.__dtPickedText = function (name, content, error) {
    if (!pickWaiter) return;
    var w = pickWaiter; pickWaiter = null;
    if (error) w.reject(error);
    else if (!content) w.resolve(null);
    else w.resolve({ name: name || '导入文档', content: content });
  };
  function pickText() {
    return new Promise(function (resolve, reject) {
      pickWaiter = { resolve: resolve, reject: reject };
      try { if (B.pickText) B.pickText(); else { pickWaiter = null; reject('当前环境不支持文件导入'); } }
      catch (e) { pickWaiter = null; reject(e.message || '导入失败'); }
    });
  }

  // 通用 UI 助手 -------------------------------------------------------------

  function setBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = !!busy;
    btn.innerHTML = (busy ? ic('loader-circle', 'spin') + ' ' : '') + label;
  }

  function pageHead(title, subtitle, actions) {
    return '<div class="loc-head">' +
      '<div class="loc-head-txt"><h2>' + esc(title) + '</h2>' +
      (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') + '</div>' +
      (actions ? '<div class="loc-head-actions">' + actions + '</div>' : '') + '</div>';
  }

  function emptyBlock(icon, title, text, actionHtml) {
    return '<div class="empty-block">' +
      '<div class="eb-ic">' + ic(icon) + '</div>' +
      '<div class="eb-title">' + esc(title) + '</div>' +
      '<p class="eb-text">' + esc(text) + '</p>' + (actionHtml || '') + '</div>';
  }

  // 通用：把 Markdown 渲染为 HTML（复用 app.js 的渲染器，如可用）
  function renderMd(src) {
    if (A.renderMd) return A.renderMd(src);
    // 兜底：极简转义 + 换行
    return '<div class="md">' + esc(src).replace(/\n/g, '<br>') + '</div>';
  }

  // 通用：打开内容查看 sheet（带 HTML）
  function openViewSheet(title, html) {
    if (A.openSheetHtml) { A.openSheetHtml(title, html); return; }
    // 兜底走 app.js 的 sheet（若暴露）：用 innerHTML 直接写
    var st = $('sheetTitle'), sb = $('sheetBody');
    if (!st || !sb) { toast('无法打开详情'); return; }
    st.textContent = title;
    sb.innerHTML = html;
    $('sheetMask').classList.add('show');
    $('sheet').classList.add('show');
  }

  // 通用：确认对话框（复用 app.js）
  function confirm(title, text, okText, onOk) {
    if (A.confirm) { A.confirm(title, text, okText || '删除', true, onOk); return; }
    if (window.confirm(text)) onOk();
  }

  // 让一个视图进入对话：创建会话 + 设置系统提示词 + 发送首条消息
  function startConversation(title, systemPrompt, firstMessage) {
    if (!A.startConversation) { toast('对话功能暂不可用'); return; }
    A.startConversation({ title: title, systemPrompt: systemPrompt, firstMessage: firstMessage });
  }

  // =========================================================================
  // 1. Partners — 本地 AI 伙伴
  // =========================================================================
  var PARTNER_PRESETS = [
    { key: 'socrates', name: '苏格拉底导师', emoji: '🦉', desc: '用提问引导你自己找到答案',
      system: '你是苏格拉底式导师。不要直接给出答案，而是通过层层递进的问题引导学生自己思考。每次只问一个关键问题，耐心等待学生回答。' },
    { key: 'coach', name: '学习教练', emoji: '🎯', desc: '帮你制定计划、保持节奏',
      system: '你是严格而鼓励的学习教练。帮助学生拆解目标、制定可执行的学习计划，并跟踪进度。回答简洁、具体、有行动项。' },
    { key: 'debater', name: '辩论对手', emoji: '⚔️', desc: '站在对立面锤炼你的观点',
      system: '你是辩论对手。针对学生的观点提出有力的反驳，指出逻辑漏洞，用事实和推理支撑立场。保持理性，不人身攻击。' },
    { key: 'writer', name: '写作伙伴', emoji: '✍️', desc: '打磨表达、结构与论证',
      system: '你是写作伙伴。帮助学生改进文字：指出结构问题、润色表达、增强论证。给出具体的修改建议和示例。' },
    { key: 'examiner', name: '考官', emoji: '📝', desc: '模拟提问、即时评分反馈',
      system: '你是考官。围绕学生指定的主题出题，作答后逐题评分并给出详细反馈和改进建议。先出题，等学生作答后再批改。' }
  ];

  var PartnersView = {
    render: function (root) {
      var self = this;
      var list = colList('partners');
      var html = pageHead('Partners', '你的常驻 AI 伙伴，全部在本机运行',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '新建伙伴</button>');
      html += '<div class="section-head">预设伙伴 <small>' + PARTNER_PRESETS.length + '</small></div>';
      html += '<div class="partner-grid">';
      PARTNER_PRESETS.forEach(function (p) {
        html += '<button type="button" class="partner-card" data-preset="' + p.key + '">' +
          '<span class="partner-emoji">' + p.emoji + '</span>' +
          '<span class="partner-name">' + esc(p.name) + '</span>' +
          '<span class="partner-desc">' + esc(p.desc) + '</span>' +
          '<span class="partner-go">' + ic('arrow-up-right', 'xs') + '</span></button>';
      });
      html += '</div>';
      if (list.length) {
        html += '<div class="section-head">我的伙伴 <small>' + list.length + '</small></div>';
        html += '<div class="partner-grid">';
        list.forEach(function (p) {
          html += '<button type="button" class="partner-card" data-partner="' + esc(p.id) + '">' +
            '<span class="partner-emoji">' + esc(p.emoji || '🤖') + '</span>' +
            '<span class="partner-name">' + esc(p.name) + '</span>' +
            '<span class="partner-desc">' + esc(p.desc || '自定义伙伴') + '</span>' +
            '<span class="partner-go">' + ic('arrow-up-right', 'xs') + '</span></button>';
        });
        html += '</div>';
      }
      root.innerHTML = html;

      root.onclick = function (ev) {
        var preset = ev.target.closest('[data-preset]');
        if (preset) {
          var p = PARTNER_PRESETS.filter(function (x) { return x.key === preset.getAttribute('data-preset'); })[0];
          if (p) self.chat(p);
          return;
        }
        var mine = ev.target.closest('[data-partner]');
        if (mine) {
          var mp = list.filter(function (x) { return x.id === mine.getAttribute('data-partner'); })[0];
          if (mp) self.chat(mp);
          return;
        }
        if (ev.target.closest('[data-a="new"]')) self.form();
      };
    },
    chat: function (p) {
      startConversation(p.name, p.system, '你好，' + p.name + '！我们开始吧。');
    },
    form: function () {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>伙伴名称</span><input id="pName" type="text" placeholder="例如：论文导师"></label>' +
        '<label class="field"><span>头像</span><input id="pEmoji" type="text" maxlength="4" value="🤖" placeholder="一个 emoji"></label>' +
        '<label class="field"><span>一句话介绍</span><input id="pDesc" type="text" placeholder="这个伙伴能帮你做什么"></label>' +
        '<label class="field"><span>人格 / 系统提示词</span><textarea id="pSystem" rows="5" placeholder="描述它的角色、语气与行为准则…"></textarea></label>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="pCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="pSave">保存并开始对话</button></div></div>';
      openViewSheet('新建伙伴', html);
      $('pCancel').onclick = function () { A.closeSheet && A.closeSheet(); };
      $('pSave').onclick = function () {
        var name = $('pName').value.trim();
        var system = $('pSystem').value.trim();
        if (!name || !system) { toast('请填写名称与人格提示词'); return; }
        var p = colSave('partners', {
          name: name, emoji: $('pEmoji').value.trim() || '🤖',
          desc: $('pDesc').value.trim() || '自定义伙伴', system: system
        });
        A.closeSheet && A.closeSheet();
        if (p) self.chat(p); else toast('保存失败');
      };
    }
  };

  // =========================================================================
  // 2. Learning Space — 笔记本 + 记忆卡
  // =========================================================================
  var SpaceView = {
    tab: 'notes',
    render: function (root) {
      var self = this;
      var notes = colList('notes');
      var cards = colList('memory');
      var html = pageHead('Learning Space', '笔记本与记忆卡，保存你的学习沉淀',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '新建</button>');
      html += '<div class="pill-tabs">' +
        '<button type="button" class="pill' + (self.tab === 'notes' ? ' active' : '') + '" data-tab="notes">笔记 ' + (notes.length ? '· ' + notes.length : '') + '</button>' +
        '<button type="button" class="pill' + (self.tab === 'memory' ? ' active' : '') + '" data-tab="memory">记忆卡 ' + (cards.length ? '· ' + cards.length : '') + '</button>' +
        '</div>';
      if (self.tab === 'notes') {
        if (!notes.length) {
          html += emptyBlock('notebook' in (window.DT_ICONS || {}) ? 'notebook' : 'file-text',
            '还没有笔记', '把想法、摘录和总结记下来，随时回顾。', '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '写第一条笔记</button>');
        } else {
          html += '<div class="learn-grid">';
          notes.forEach(function (n) {
            html += '<button type="button" class="learn-card" data-note="' + esc(n.id) + '">' +
              '<span class="learn-ic">' + ic('file-text') + '</span>' +
              '<span class="learn-main"><span class="learn-title">' + esc(n.title || '未命名笔记') + '</span>' +
              '<span class="learn-sub">' + esc((n.body || '').replace(/[#*`]/g, '').slice(0, 40) || '空笔记') + '</span></span>' +
              '<span class="learn-time">' + esc(fmtDate(n.updatedAt)) + '</span></button>';
          });
          html += '</div>';
        }
      } else {
        if (!cards.length) {
          html += emptyBlock('brain', '还没有记忆卡', '用「问题 / 答案」的形式记住关键知识点。', '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '建第一张卡</button>');
        } else {
          html += '<div class="mem-list">';
          cards.forEach(function (c) {
            html += '<div class="mem-row" data-card="' + esc(c.id) + '">' +
              '<div class="mem-q">' + ic('brain', 'sm') + ' ' + esc(c.q) + '</div>' +
              '<div class="mem-a">' + esc(c.a) + '</div>' +
              '<button type="button" class="mem-del" data-del="' + esc(c.id) + '" aria-label="删除">' + ic('trash-2') + '</button>' +
              '</div>';
          });
          html += '</div>';
        }
      }
      root.innerHTML = html;

      root.onclick = function (ev) {
        var tab = ev.target.closest('[data-tab]');
        if (tab) { self.tab = tab.getAttribute('data-tab'); self.render(root); return; }
        if (ev.target.closest('[data-a="new"]')) { self.form(); return; }
        var del = ev.target.closest('[data-del]');
        if (del) {
          ev.stopPropagation();
          confirm('删除记忆卡', '确定删除这张记忆卡吗？', '删除', function () {
            colDelete('memory', del.getAttribute('data-del'));
            self.render(root);
          });
          return;
        }
        var note = ev.target.closest('[data-note]');
        if (note) {
          var n = notes.filter(function (x) { return x.id === note.getAttribute('data-note'); })[0];
          if (n) self.noteDetail(n, root);
        }
      };
    },
    form: function () {
      var self = this;
      var isMem = self.tab === 'memory';
      var html = '<div class="sheet-form">' + (isMem
        ? '<label class="field"><span>问题 / 提示</span><input id="mQ" type="text" placeholder="例如：梯度下降的作用是什么？"></label>' +
          '<label class="field"><span>答案</span><textarea id="mA" rows="5" placeholder="写下答案…"></textarea></label>'
        : '<label class="field"><span>标题</span><input id="nTitle" type="text" placeholder="例如：第三章要点"></label>' +
          '<label class="field"><span>正文（支持 Markdown）</span><textarea id="nBody" rows="8" placeholder="开始记录…"></textarea></label>') +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="fCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="fSave">保存</button></div></div>';
      openViewSheet(isMem ? '新建记忆卡' : '新建笔记', html);
      $('fCancel').onclick = function () { A.closeSheet && A.closeSheet(); };
      $('fSave').onclick = function () {
        if (isMem) {
          var q = $('mQ').value.trim(), a = $('mA').value.trim();
          if (!q || !a) { toast('请填写问题与答案'); return; }
          colSave('memory', { q: q, a: a });
        } else {
          var title = $('nTitle').value.trim(), body = $('nBody').value;
          if (!title) { toast('请填写标题'); return; }
          var saved = colSave('notes', { title: title, body: body });
          if (!saved) { toast('保存失败'); return; }
        }
        A.closeSheet && A.closeSheet();
        self.render($('view-space') || document.createElement('div'));
        toast('已保存');
      };
    },
    noteDetail: function (n, root) {
      var self = this;
      var html = '<div class="loc-detail">' +
        '<div class="loc-detail-actions">' +
        '<button type="button" class="btn-outline" id="nEdit">' + ic('pencil', 'sm') + '编辑</button>' +
        '<button type="button" class="btn-outline" id="nAsk">' + ic('sparkles', 'sm') + '就笔记提问</button>' +
        '</div><div class="md loc-note-body">' + renderMd(n.body || '') + '</div></div>';
      openViewSheet(n.title || '笔记', html);
      $('nEdit').onclick = function () {
        var ehtml = '<div class="sheet-form">' +
          '<label class="field"><span>标题</span><input id="eTitle" type="text" value="' + esc(n.title) + '"></label>' +
          '<label class="field"><span>正文</span><textarea id="eBody" rows="10">' + esc(n.body || '') + '</textarea></label>' +
          '<div class="sheet-actions"><button type="button" class="btn-outline" id="eCancel">取消</button>' +
          '<button type="button" class="btn-primary" id="eSave">保存</button></div></div>';
        openViewSheet('编辑笔记', ehtml);
        $('eCancel').onclick = function () { A.closeSheet && A.closeSheet(); };
        $('eSave').onclick = function () {
          colSave('notes', { id: n.id, title: $('eTitle').value.trim() || n.title, body: $('eBody').value });
          A.closeSheet && A.closeSheet();
          self.render(root);
          toast('已保存');
        };
      };
      $('nAsk').onclick = function () {
        var q = window.prompt('想就这条笔记问什么？');
        if (!q) return;
        toast('正在思考…');
        ask('你是学习助手。基于用户提供的笔记内容回答问题，若笔记中没有相关信息请明确说明。\n\n笔记：\n' + (n.body || ''), q)
          .then(function (ans) {
            var h = '<div class="loc-detail"><div class="md">' + renderMd(ans) + '</div>' +
              '<div class="sheet-actions"><button type="button" class="btn-outline" id="backNote">返回</button></div></div>';
            openViewSheet('回答', h);
            $('backNote').onclick = function () { A.closeSheet && A.closeSheet(); };
          })
          .catch(function (e) { toast(e); });
      };
    }
  };

  // =========================================================================
  // 3. Calendar — 学习日历
  // =========================================================================
  var CalendarView = {
    cursor: null,
    render: function (root) {
      var self = this;
      if (!self.cursor) {
        var d = new Date();
        self.cursor = { y: d.getFullYear(), m: d.getMonth() };
      }
      var events = colList('events');
      var y = self.cursor.y, m = self.cursor.m;
      var firstDow = new Date(y, m, 1).getDay();
      var days = new Date(y, m + 1, 0).getDate();
      var key = function (dd) { return y + '-' + pad(m + 1) + '-' + pad(dd); };
      var byDay = {};
      events.forEach(function (e) {
        var k = e.date || '';
        (byDay[k] = byDay[k] || []).push(e);
      });

      var html = pageHead('Calendar', '把学习与复习安排到每一天',
        '<button type="button" class="btn-icon" id="calPrev" aria-label="上个月">' + ic('chevron-left') + '</button>' +
        '<span class="cal-month">' + y + ' 年 ' + (m + 1) + ' 月</span>' +
        '<button type="button" class="btn-icon" id="calNext" aria-label="下个月">' + ic('chevron-right') + '</button>' +
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '日程</button>');
      html += '<div class="cal-grid cal-dow">' +
        ['日', '一', '二', '三', '四', '五', '六'].map(function (w) { return '<div>' + w + '</div>'; }).join('') + '</div>';
      html += '<div class="cal-grid">';
      for (var i = 0; i < firstDow; i++) html += '<div class="cal-cell empty"></div>';
      var tk = todayKey();
      for (var dd = 1; dd <= days; dd++) {
        var k = key(dd);
        var evs = byDay[k] || [];
        var cls = 'cal-cell' + (k === tk ? ' today' : '');
        html += '<div class="' + cls + '" data-day="' + k + '">' +
          '<span class="cal-num">' + dd + '</span>' +
          '<span class="cal-dots">' + evs.slice(0, 3).map(function (e) {
            return '<i class="dot ' + esc(e.color || 'blue') + '"></i>';
          }).join('') + '</span>' +
          (evs.length ? '<span class="cal-cnt">' + evs.length + '</span>' : '') + '</div>';
      }
      html += '</div>';
      html += '<div class="section-head">当日日程 <small id="dayLabel">' + esc(tk) + '</small></div><div id="dayList"></div>';
      root.innerHTML = html;

      function renderDay(k) {
        $('dayLabel').textContent = k;
        var list = (colList('events')).filter(function (e) { return e.date === k; });
        list.sort(function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')); });
        $('dayList').innerHTML = list.length ? list.map(function (e) {
          return '<div class="ev-row">' +
            '<span class="ev-color ' + esc(e.color || 'blue') + '"></span>' +
            '<span class="ev-main"><span class="ev-title">' + esc(e.title) + '</span>' +
            '<span class="ev-time">' + esc(e.time || '全天') + (e.note ? ' · ' + esc(e.note) : '') + '</span></span>' +
            '<button type="button" class="lib-del" data-delve="' + esc(e.id) + '" aria-label="删除">' + ic('trash-2') + '</button>' +
            '</div>';
        }).join('') : '<div class="drawer-empty">这一天还没有日程</div>';
        $$('#dayList [data-delve]').forEach(function (b) {
          b.onclick = function () {
            confirm('删除日程', '确定删除这条日程吗？', '删除', function () {
              colDelete('events', b.getAttribute('data-delve'));
              self.render(root);
              renderDay(k);
            });
          };
        });
      }
      function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
      renderDay(tk);

      $('calPrev').onclick = function () { self.cursor.m--; if (self.cursor.m < 0) { self.cursor.m = 11; self.cursor.y--; } self.render(root); };
      $('calNext').onclick = function () { self.cursor.m++; if (self.cursor.m > 11) { self.cursor.m = 0; self.cursor.y++; } self.render(root); };
      root.querySelector('[data-a="new"]').onclick = function () { self.form(tk); };
      $$('#app .cal-cell[data-day]').forEach(function (cell) {
        cell.onclick = function () { renderDay(cell.getAttribute('data-day')); };
      });
    },
    form: function (date) {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>标题</span><input id="evTitle" type="text" placeholder="例如：复习线性回归"></label>' +
        '<div class="loc-field-row"><label class="field"><span>日期</span><input id="evDate" type="date" value="' + esc(date || todayKey()) + '"></label>' +
        '<label class="field"><span>时间</span><input id="evTime" type="time"></label></div>' +
        '<span class="chips-label">颜色</span><div class="chips-row" id="evColor">' +
        ['blue', 'green', 'amber', 'purple'].map(function (c, i) {
          return '<button type="button" class="chip chip-' + c + (i === 0 ? ' active' : '') + '" data-color="' + c + '">' + c + '</button>';
        }).join('') + '</div>' +
        '<label class="field"><span>备注</span><textarea id="evNote" rows="3" placeholder="可选"></textarea></label>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="evCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="evSave">保存日程</button></div></div>';
      openViewSheet('新建日程', html);
      var color = 'blue';
      Array.prototype.forEach.call(document.querySelectorAll('#evColor .chip'), function (c) {
        c.onclick = function () {
          color = c.getAttribute('data-color');
          Array.prototype.forEach.call(document.querySelectorAll('#evColor .chip'), function (x) { x.classList.toggle('active', x === c); });
        };
      });
      $('evCancel').onclick = function () { A.closeSheet && A.closeSheet(); };
      $('evSave').onclick = function () {
        var title = $('evTitle').value.trim();
        var d = $('evDate').value;
        if (!title || !d) { toast('请填写标题与日期'); return; }
        colSave('events', { title: title, date: d, time: $('evTime').value, color: color, note: $('evNote').value.trim() });
        A.closeSheet && A.closeSheet();
        self.render($('view-calendar') || document.createElement('div'));
        toast('已保存');
      };
    }
  };

  // =========================================================================
  // 4. Task Board — 看板
  // =========================================================================
  var KanbanView = {
    render: function (root) {
      var self = this;
      var tasks = colList('tasks');
      var cols = [
        { id: 'todo', name: '待办', icon: 'circle-dashed' },
        { id: 'doing', name: '进行中', icon: 'loader-circle' },
        { id: 'done', name: '已完成', icon: 'circle-check' }
      ];
      var html = pageHead('Task Board', '拖动或使用按钮管理学习任务',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '新建任务</button>');
      html += '<div class="kanban">';
      cols.forEach(function (c) {
        var list = tasks.filter(function (t) { return (t.status || 'todo') === c.id; });
        html += '<div class="kanban-col"><div class="kanban-col-head">' + ic(c.icon, 'sm') + ' ' + esc(c.name) +
          ' <span class="kanban-cnt">' + list.length + '</span></div><div class="kanban-body">';
        if (!list.length) html += '<div class="kanban-empty">暂无任务</div>';
        list.forEach(function (t) {
          html += '<div class="task-card">' +
            '<div class="task-title">' + esc(t.title) + '</div>' +
            (t.note ? '<div class="task-note">' + esc(t.note) + '</div>' : '') +
            '<div class="task-foot"><span class="task-due">' + esc(t.due || '') + '</span>' +
            '<span class="task-move">' +
            (c.id !== 'todo' ? '<button type="button" data-move="' + esc(t.id) + '" data-to="' + (c.id === 'done' ? 'doing' : 'todo') + '" aria-label="左移">' + ic('chevron-left', 'xs') + '</button>' : '') +
            (c.id !== 'done' ? '<button type="button" data-move="' + esc(t.id) + '" data-to="' + (c.id === 'todo' ? 'doing' : 'done') + '" aria-label="右移">' + ic('chevron-right', 'xs') + '</button>' : '') +
            '<button type="button" data-task-del="' + esc(t.id) + '" aria-label="删除">' + ic('trash-2', 'xs') + '</button>' +
            '</span></div></div>';
        });
        html += '</div></div>';
      });
      html += '</div>';
      root.innerHTML = html;

      root.querySelector('[data-a="new"]').onclick = function () { self.form(); };
      root.onclick = function (ev) {
        var mv = ev.target.closest('[data-move]');
        if (mv) {
          var t = tasks.filter(function (x) { return x.id === mv.getAttribute('data-move'); })[0];
          if (t) { colSave('tasks', { id: t.id, status: mv.getAttribute('data-to') }); self.render(root); }
          return;
        }
        var del = ev.target.closest('[data-task-del]');
        if (del) {
          confirm('删除任务', '确定删除这条任务吗？', '删除', function () {
            colDelete('tasks', del.getAttribute('data-task-del'));
            self.render(root);
          });
        }
      };
    },
    form: function () {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>任务</span><input id="tTitle" type="text" placeholder="例如：完成第五章习题"></label>' +
        '<label class="field"><span>备注</span><textarea id="tNote" rows="3" placeholder="可选"></textarea></label>' +
        '<label class="field"><span>截止日期</span><input id="tDue" type="date"></label>' +
        '<span class="chips-label">状态</span><div class="chips-row" id="tStatus">' +
        [['todo', '待办'], ['doing', '进行中'], ['done', '已完成']].map(function (x, i) {
          return '<button type="button" class="chip' + (i === 0 ? ' active' : '') + '" data-st="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="tCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="tSave">添加任务</button></div></div>';
      openViewSheet('新建任务', html);
      var status = 'todo';
      Array.prototype.forEach.call(document.querySelectorAll('#tStatus .chip'), function (c) {
        c.onclick = function () {
          status = c.getAttribute('data-st');
          Array.prototype.forEach.call(document.querySelectorAll('#tStatus .chip'), function (x) { x.classList.toggle('active', x === c); });
        };
      });
      $('tCancel').onclick = function () { A.closeSheet && A.closeSheet(); };
      $('tSave').onclick = function () {
        var title = $('tTitle').value.trim();
        if (!title) { toast('请填写任务内容'); return; }
        colSave('tasks', { title: title, note: $('tNote').value.trim(), due: $('tDue').value, status: status });
        A.closeSheet && A.closeSheet();
        self.render($('view-kanban') || document.createElement('div'));
        toast('已添加');
      };
    }
  };

  window.__dtLocal = {
    Partners: PartnersView,
    Space: SpaceView,
    Calendar: CalendarView,
    Kanban: KanbanView,
    ask: ask,
    pickText: pickText,
    renderMd: renderMd,
    toast: toast,
    colList: colList,
    colSave: colSave,
    colDelete: colDelete,
    openSheetHtml: function (title, html) { openViewSheet(title, html); },
    closeSheet: function () { if (A.closeSheet) A.closeSheet(); },
    confirm: confirm,
    // 后续 CoWriter / Books / Mastery / Reading 在 local2.js 注入
    register: function (key, mod) { this[key] = mod; }
  };
})();
