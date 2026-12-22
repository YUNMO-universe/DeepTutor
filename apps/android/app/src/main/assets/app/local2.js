/* ==========================================================================
   DeepTutor for Android — 本地功能工作台（第二批）
   Co-Writer / 书籍 / 掌握路径 / 沉浸阅读
   ========================================================================== */
(function () {
  'use strict';
  var L = window.__dtLocal;
  if (!L) return;
  var A = window.__dtApp || {};
  function $(id) { return document.getElementById(id); }

  // 复用 local.js 的工具
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function ic(name, cls) {
    return '<span class="ic ' + (cls || '') + '">' + ((window.DT_ICONS || {})[name] || '') + '</span>';
  }
  function toast(msg) { L.toast(msg); }
  function ask(system, prompt) { return L.ask(system, prompt); }
  function pickText() { return L.pickText(); }
  function renderMd(src) { return L.renderMd(src); }
  function colList(n) { return L.colList(n); }
  function colSave(n, o) { return L.colSave(n, o); }
  function colDelete(n, id) { return L.colDelete(n, id); }
  function confirm(t, x, ok, cb) { L.confirm(t, x, ok, cb); }
  function openSheet(title, html) { L.openSheetHtml(title, html); }
  function closeSheet() { A.closeSheet && A.closeSheet(); }
  function fmtDate(ts) {
    var d = new Date(ts); if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
  }
  function pageHead(title, subtitle, actions) {
    return '<div class="loc-head"><div class="loc-head-txt"><h2>' + esc(title) + '</h2>' +
      (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') + '</div>' +
      (actions ? '<div class="loc-head-actions">' + actions + '</div>' : '') + '</div>';
  }
  function emptyBlock(icon, title, text, action) {
    return '<div class="empty-block"><div class="eb-ic">' + ic(icon) + '</div>' +
      '<div class="eb-title">' + esc(title) + '</div><p class="eb-text">' + esc(text) + '</p>' + (action || '') + '</div>';
  }
  function startConversation(o) { A.startConversation(o); }

  // =========================================================================
  // 5. Co-Writer — 本地文档编辑器 + AI 写作
  // =========================================================================
  var CoWriterView = {
    render: function (root) {
      var self = this;
      var docs = colList('docs');
      var html = pageHead('Co-Writer', '写作、润色与续写，全部在本机完成',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '新建文档</button>');
      if (!docs.length) {
        html += emptyBlock('pen-line', '还没有文档', '写一篇文章、一份提纲或任意草稿，让 AI 帮你打磨。',
          '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '写第一篇</button>');
      } else {
        html += '<div class="learn-grid">';
        docs.forEach(function (d) {
          html += '<button type="button" class="learn-card" data-doc="' + esc(d.id) + '">' +
            '<span class="learn-ic">' + ic('file-text') + '</span>' +
            '<span class="learn-main"><span class="learn-title">' + esc(d.title || '未命名文档') + '</span>' +
            '<span class="learn-sub">' + esc((d.body || '').replace(/[#*`>]/g, '').slice(0, 42) || '空白文档') + '</span></span>' +
            '<span class="learn-time">' + esc(fmtDate(d.updatedAt)) + '</span></button>';
        });
        html += '</div>';
      }
      root.innerHTML = html;
      root.querySelector('[data-a="new"]').onclick = function () { self.editor(null); };
      root.onclick = function (ev) {
        var card = ev.target.closest('[data-doc]');
        if (card) {
          var d = docs.filter(function (x) { return x.id === card.getAttribute('data-doc'); })[0];
          if (d) self.editor(d);
        }
      };
    },
    editor: function (doc) {
      var self = this;
      var isNew = !doc;
      var html = '<div class="cw-editor">' +
        '<label class="field"><span>标题</span><input id="cwTitle" type="text" value="' + esc(doc ? doc.title : '') + '" placeholder="文档标题"></label>' +
        '<div class="cw-toolbar">' +
        '<button type="button" class="cw-ai" data-ai="continue">' + ic('sparkles', 'sm') + '续写</button>' +
        '<button type="button" class="cw-ai" data-ai="polish">' + ic('sparkles', 'sm') + '润色</button>' +
        '<button type="button" class="cw-ai" data-ai="outline">' + ic('list-checks', 'sm') + '提纲</button>' +
        '<button type="button" class="cw-ai" data-ai="expand">' + ic('layers', 'sm') + '扩写</button>' +
        '</div>' +
        '<textarea id="cwBody" class="cw-body" rows="14" placeholder="在这里写作…（支持 Markdown）">' + esc(doc ? doc.body : '') + '</textarea>' +
        '<div id="cwStatus" class="cw-status"></div>' +
        '<div class="sheet-actions">' +
        (isNew ? '' : '<button type="button" class="btn-outline" id="cwDelete">删除</button>') +
        '<button type="button" class="btn-outline" id="cwClose">关闭</button>' +
        '<button type="button" class="btn-primary" id="cwSave">保存</button></div></div>';
      openSheet(isNew ? '新建文档' : (doc.title || '编辑文档'), html);

      function save(silent) {
        var title = $('cwTitle').value.trim() || '未命名文档';
        var body = $('cwBody').value;
        var saved = colSave('docs', { id: doc ? doc.id : undefined, title: title, body: body });
        if (saved) { doc = saved; if (!silent) toast('已保存'); }
        return saved;
      }
      $('cwSave').onclick = function () { if (save(false)) closeSheet(); };
      $('cwClose').onclick = function () { closeSheet(); };
      if (!isNew) $('cwDelete').onclick = function () {
        confirm('删除文档', '确定删除「' + (doc.title || '未命名') + '」吗？', '删除', function () {
          colDelete('docs', doc.id); closeSheet(); self.render($('view-cowriter') || document.createElement('div'));
        });
      };
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-ai]'), function (btn) {
        btn.onclick = function () {
          var kind = btn.getAttribute('data-ai');
          var text = $('cwBody').value;
          var prompts = {
            continue: ['你是专业写作者。续写下面的文字，保持风格一致，直接输出续写内容，不要解释。', text + '\n\n请继续：'],
            polish: ['你是文字编辑。润色下面的文字，使其更流畅、准确、有表现力，保留原意与结构。只输出润色后的全文。', text],
            outline: ['你是写作规划助手。根据下面的主题/内容生成一份结构清晰的 Markdown 提纲。', text || $('cwTitle').value || '写一篇文档'],
            expand: ['你是写作者。扩写下面的文字，补充细节、论据和例子，保持原意。只输出扩写后的全文。', text]
          };
          var p = prompts[kind];
          if (!p[1].trim()) { toast('请先写点内容'); return; }
          var old = btn.innerHTML;
          btn.disabled = true; btn.innerHTML = ic('loader-circle', 'spin') + '生成中';
          $('cwStatus').textContent = 'AI 正在写作，请稍候…';
          if (kind !== 'outline' && !$('cwTitle').value.trim()) $('cwTitle').value = '未命名文档';
          save(true);
          ask(p[0], p[1]).then(function (ans) {
            var body = $('cwBody');
            if (!body) return;
            if (kind === 'continue') {
              body.value = body.value.replace(/\s*$/, '') + '\n\n' + ans.trim();
            } else if (kind === 'outline') {
              body.value = (body.value ? body.value + '\n\n---\n\n' : '') + ans.trim();
            } else {
              body.value = ans.trim();
            }
            save(true);
            $('cwStatus').textContent = '已完成';
          }).catch(function (e) {
            $('cwStatus').textContent = '生成失败：' + e;
          }).then(function () {
            btn.disabled = false; btn.innerHTML = old;
          });
        };
      });
    }
  };

  // =========================================================================
  // 6. 书籍 — 导入文本，生成可交互的活书
  // =========================================================================
  var BooksView = {
    render: function (root) {
      var self = this;
      var books = colList('books');
      var html = pageHead('书籍', '把文档变成可讲解、可提问的活书（纯本地）',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '添加书籍</button>');
      if (!books.length) {
        html += emptyBlock('book-open-text', '还没有书籍', '导入一段文本或粘贴内容，AI 会生成导读并陪你逐章精读。',
          '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '添加第一本</button>');
      } else {
        html += '<div class="learn-grid">';
        books.forEach(function (b) {
          html += '<button type="button" class="learn-card" data-book="' + esc(b.id) + '">' +
            '<span class="learn-ic">' + ic('book-open-text') + '</span>' +
            '<span class="learn-main"><span class="learn-title">' + esc(b.title || '未命名书籍') + '</span>' +
            '<span class="learn-sub">' + esc(b.subtitle || '可交互活书') + '</span></span>' +
            '<span class="learn-time">' + esc(fmtDate(b.updatedAt)) + '</span></button>';
        });
        html += '</div>';
      }
      root.innerHTML = html;
      root.querySelector('[data-a="new"]').onclick = function () { self.form(); };
      root.onclick = function (ev) {
        var card = ev.target.closest('[data-book]');
        if (card) {
          var b = books.filter(function (x) { return x.id === card.getAttribute('data-book'); })[0];
          if (b) self.reader(b);
        }
      };
    },
    form: function () {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>书名</span><input id="bkTitle" type="text" placeholder="例如：原子习惯"></label>' +
        '<div class="import-row">' +
        '<button type="button" class="btn-outline" id="bkPick">' + ic('file-text', 'sm') + '从文件导入</button>' +
        '<span class="import-hint">支持 txt / md / json / html</span></div>' +
        '<label class="field"><span>或直接粘贴内容</span><textarea id="bkBody" rows="8" placeholder="粘贴书籍/文章正文…"></textarea></label>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="bkCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="bkSave">添加并生成导读</button></div></div>';
      openSheet('添加书籍', html);
      $('bkPick').onclick = function () {
        $('bkPick').disabled = true; $('bkPick').textContent = '正在读取…';
        pickText().then(function (f) {
          if (f) { if (!$('bkTitle').value.trim()) $('bkTitle').value = f.name.replace(/\.[^.]+$/, ''); $('bkBody').value = f.content; }
        }).catch(function (e) { toast(e); }).then(function () {
          if ($('bkPick')) { $('bkPick').disabled = false; $('bkPick').innerHTML = ic('file-text', 'sm') + '从文件导入'; }
        });
      };
      $('bkCancel').onclick = function () { closeSheet(); };
      $('bkSave').onclick = function () {
        var title = $('bkTitle').value.trim(), body = $('bkBody').value;
        if (!title || !body.trim()) { toast('请填写书名与内容'); return; }
        var btn = $('bkSave'); btn.disabled = true; btn.innerHTML = ic('loader-circle', 'spin') + '生成导读中';
        var book = colSave('books', { title: title, subtitle: '正文 ' + body.length + ' 字', body: body, summary: '' });
        ask('你是阅读助手。为下面的书籍/文章生成一份精炼导读：核心主题、结构概览和 3 个值得思考的问题。用 Markdown 输出。', body.slice(0, 12000))
          .then(function (sum) {
            colSave('books', { id: book.id, title: title, subtitle: book.subtitle, body: body, summary: sum });
            closeSheet(); self.render($('view-books') || document.createElement('div')); toast('已添加');
          })
          .catch(function (e) { toast('导读生成失败，书籍已保存：' + e); closeSheet(); self.render($('view-books') || document.createElement('div')); })
          .then(function () { if (btn) { btn.disabled = false; btn.innerHTML = '添加并生成导读'; } });
      };
    },
    reader: function (b) {
      var self = this;
      var paras = (b.body || '').split(/\n\s*\n/).filter(function (p) { return p.trim(); });
      var html = '<div class="book-reader">' +
        '<div class="book-summary"><div class="book-summary-h">' + ic('sparkles', 'sm') + ' 导读</div>' +
        '<div class="md">' + (b.summary ? renderMd(b.summary) : '<p>暂无导读</p>') + '</div></div>' +
        '<div class="book-actions"><button type="button" class="btn-outline" id="bkAskAll">' + ic('message-circle', 'sm') + '就全书提问</button>' +
        '<button type="button" class="btn-outline" id="bkChat">' + ic('sparkles', 'sm') + '进入对话精读</button></div>' +
        '<div class="book-qa" id="bkQA"></div>' +
        '<div class="book-paras">' + paras.map(function (p, i) {
          return '<div class="book-para" data-para="' + i + '"><span class="para-no">' + (i + 1) + '</span>' +
            '<div class="md">' + renderMd(p) + '</div>' +
            '<button type="button" class="para-ask" data-askpara="' + i + '">' + ic('message-circle', 'xs') + '问这段</button></div>';
        }).join('') + '</div></div>';
      openSheet(b.title || '书籍', html);

      function doAsk(prompt, ctx) {
        var box = $('bkQA');
        box.innerHTML = '<div class="qa-loading">' + ic('loader-circle', 'spin') + ' 思考中…</div>';
        ask('你是精读助手。严格基于用户提供的文本回答问题，不要编造文本之外的内容。\n\n文本：\n' + (ctx || ''), prompt)
          .then(function (ans) { box.innerHTML = '<div class="qa-a md">' + renderMd(ans) + '</div>'; })
          .catch(function (e) { box.innerHTML = '<div class="qa-loading">生成失败：' + esc(e) + '</div>'; });
      }
      $('bkAskAll').onclick = function () {
        var q = window.prompt('想就这本书问什么？');
        if (q) doAsk(q, b.body.slice(0, 20000));
      };
      $('bkChat').onclick = function () {
        closeSheet();
        startConversation({ title: b.title || '精读', systemPrompt: '你是精读导师。严格基于下面的文本与学生讨论，引导理解、提问和延伸思考。\n\n文本：\n' + (b.body || '').slice(0, 24000), firstMessage: '我已读完这段内容，请带我梳理重点。' });
      };
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-askpara]'), function (btn) {
        btn.onclick = function () {
          var i = parseInt(btn.getAttribute('data-askpara'), 10);
          var q = window.prompt('想问这一段什么？');
          if (q) doAsk(q, paras[i] || '');
        };
      });
    }
  };

  // =========================================================================
  // 7. 掌握路径 — AI 生成分阶段学习路线
  // =========================================================================
  var MasteryView = {
    render: function (root) {
      var self = this;
      var paths = colList('paths');
      var html = pageHead('掌握路径', '围绕主题生成分阶段路线，逐个击破',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '生成路径</button>');
      if (!paths.length) {
        html += emptyBlock('route', '还没有掌握路径', '输入一个主题，AI 会把它拆成循序渐进的阶段。',
          '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '生成第一条路径</button>');
      } else {
        html += '<div class="learn-grid">';
        paths.forEach(function (p) {
          var stages = p.stages || [];
          html += '<button type="button" class="learn-card" data-path="' + esc(p.id) + '">' +
            '<span class="learn-ic">' + ic('route') + '</span>' +
            '<span class="learn-main"><span class="learn-title">' + esc(p.topic || '未命名') + '</span>' +
            '<span class="learn-sub">' + stages.length + ' 个阶段</span></span>' +
            '<span class="learn-time">' + esc(fmtDate(p.updatedAt)) + '</span></button>';
        });
        html += '</div>';
      }
      root.innerHTML = html;
      root.querySelector('[data-a="new"]').onclick = function () { self.form(); };
      root.onclick = function (ev) {
        var card = ev.target.closest('[data-path]');
        if (card) {
          var p = paths.filter(function (x) { return x.id === card.getAttribute('data-path'); })[0];
          if (p) self.detail(p);
        }
      };
    },
    form: function () {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>想掌握的主题</span><input id="mpTopic" type="text" placeholder="例如：机器学习中的优化算法"></label>' +
        '<label class="field"><span>当前基础</span><div class="chips-row" id="mpLevel">' +
        [['入门', '入门'], ['有一些了解', '进阶'], ['较熟悉', '深入']].map(function (x, i) {
          return '<button type="button" class="chip' + (i === 0 ? ' active' : '') + '" data-lv="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div></label>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="mpCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="mpGen">' + ic('sparkles', 'sm') + '生成路径</button></div></div>';
      openSheet('生成掌握路径', html);
      var level = '入门';
      Array.prototype.forEach.call(document.querySelectorAll('#mpLevel .chip'), function (c) {
        c.onclick = function () { level = c.getAttribute('data-lv'); Array.prototype.forEach.call(document.querySelectorAll('#mpLevel .chip'), function (x) { x.classList.toggle('active', x === c); }); };
      });
      $('mpCancel').onclick = function () { closeSheet(); };
      $('mpGen').onclick = function () {
        var topic = $('mpTopic').value.trim();
        if (!topic) { toast('请填写主题'); return; }
        var btn = $('mpGen'); btn.disabled = true; btn.innerHTML = ic('loader-circle', 'spin') + '规划中';
        var prompt = '为「' + topic + '」设计一条掌握路径，学习者基础为' + level + '。' +
          '输出 5-7 个阶段，每个阶段严格按如下格式（不要多余文字）：\n' +
          '### 阶段N：标题\n目标：一句话\n要点：要点1、要点2\n检验：一个自测问题\n' +
          '请直接从「### 阶段1」开始输出。';
        ask('你是课程设计专家。用中文输出结构清晰、可执行的 Markdown 学习路径。', prompt)
          .then(function (ans) {
            var stages = [];
            var parts = ans.split(/^###\s+/m).filter(function (x) { return x.trim(); });
            parts.forEach(function (sec) {
              var lines = sec.split('\n');
              var title = lines[0].replace(/^阶段\s*\d+[：:]\s*/, '').trim() || '阶段';
              stages.push({ title: title, detail: sec.trim() });
            });
            if (!stages.length) stages = [{ title: '学习路径', detail: ans }];
            colSave('paths', { topic: topic, level: level, stages: stages });
            closeSheet(); self.render($('view-mastery') || document.createElement('div')); toast('路径已生成');
          })
          .catch(function (e) { toast('生成失败：' + e); })
          .then(function () { if (btn) { btn.disabled = false; btn.innerHTML = ic('sparkles', 'sm') + '生成路径'; } });
      };
    },
    detail: function (p) {
      var self = this;
      var stages = p.stages || [];
      var html = '<div class="mastery-detail">' +
        '<p class="mastery-lead">围绕「<b>' + esc(p.topic) + '</b>」的 ' + stages.length + ' 阶段路径：</p>' +
        '<div class="mastery-stages">';
      stages.forEach(function (s, i) {
        html += '<div class="mastery-stage"><div class="stage-h"><span class="stage-no">' + (i + 1) + '</span>' +
          '<span class="stage-title">' + esc(s.title) + '</span>' +
          '<button type="button" class="btn-outline sm" data-stage="' + i + '">开始学习</button></div>' +
          '<div class="md stage-body">' + renderMd(s.detail) + '</div></div>';
      });
      html += '</div><div class="sheet-actions"><button type="button" class="btn-outline" id="mpClose">关闭</button>' +
        '<button type="button" class="btn-outline" id="mpDel">删除路径</button></div></div>';
      openSheet(p.topic || '掌握路径', html);
      $('mpClose').onclick = function () { closeSheet(); };
      $('mpDel').onclick = function () {
        confirm('删除路径', '确定删除这条掌握路径吗？', '删除', function () {
          colDelete('paths', p.id); closeSheet(); self.render($('view-mastery') || document.createElement('div'));
        });
      };
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-stage]'), function (btn) {
        btn.onclick = function () {
          var s = stages[parseInt(btn.getAttribute('data-stage'), 10)];
          closeSheet();
          startConversation({
            title: p.topic + ' · ' + s.title,
            systemPrompt: '你是掌握路径导师。当前学习阶段：' + s.title + '。请围绕该阶段循序渐进讲解，边讲边提问，检验理解。\n\n阶段资料：\n' + s.detail,
            firstMessage: '开始学习「' + s.title + '」这一阶段。'
          });
        };
      });
    }
  };

  // =========================================================================
  // 8. 沉浸阅读 — 导入文本，选中提问 + 注释
  // =========================================================================
  var ReadingView = {
    render: function (root) {
      var self = this;
      var reads = colList('reads');
      var html = pageHead('沉浸阅读', '导入长文，选中段落随时提问（纯本地）',
        '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '添加文档</button>');
      if (!reads.length) {
        html += emptyBlock('book-marked', '还没有阅读材料', '导入或粘贴一篇文章，边读边问、随手批注。',
          '<button type="button" class="btn-primary" data-a="new">' + ic('plus') + '添加第一篇</button>');
      } else {
        html += '<div class="learn-grid">';
        reads.forEach(function (r) {
          html += '<button type="button" class="learn-card" data-read="' + esc(r.id) + '">' +
            '<span class="learn-ic">' + ic('book-marked') + '</span>' +
            '<span class="learn-main"><span class="learn-title">' + esc(r.title || '未命名文档') + '</span>' +
            '<span class="learn-sub">' + esc((r.body || '').length + ' 字') + '</span></span>' +
            '<span class="learn-time">' + esc(fmtDate(r.updatedAt)) + '</span></button>';
        });
        html += '</div>';
      }
      root.innerHTML = html;
      root.querySelector('[data-a="new"]').onclick = function () { self.form(); };
      root.onclick = function (ev) {
        var card = ev.target.closest('[data-read]');
        if (card) {
          var r = reads.filter(function (x) { return x.id === card.getAttribute('data-read'); })[0];
          if (r) self.reader(r);
        }
      };
    },
    form: function () {
      var self = this;
      var html = '<div class="sheet-form">' +
        '<label class="field"><span>文档标题</span><input id="rdTitle" type="text" placeholder="例如：论文摘要"></label>' +
        '<div class="import-row"><button type="button" class="btn-outline" id="rdPick">' + ic('file-text', 'sm') + '从文件导入</button>' +
        '<span class="import-hint">支持 txt / md / json / html</span></div>' +
        '<label class="field"><span>或粘贴正文</span><textarea id="rdBody" rows="8" placeholder="粘贴文章正文…"></textarea></label>' +
        '<div class="sheet-actions"><button type="button" class="btn-outline" id="rdCancel">取消</button>' +
        '<button type="button" class="btn-primary" id="rdSave">添加</button></div></div>';
      openSheet('添加阅读材料', html);
      $('rdPick').onclick = function () {
        $('rdPick').disabled = true; $('rdPick').textContent = '正在读取…';
        pickText().then(function (f) {
          if (f) { if (!$('rdTitle').value.trim()) $('rdTitle').value = f.name.replace(/\.[^.]+$/, ''); $('rdBody').value = f.content; }
        }).catch(function (e) { toast(e); }).then(function () {
          if ($('rdPick')) { $('rdPick').disabled = false; $('rdPick').innerHTML = ic('file-text', 'sm') + '从文件导入'; }
        });
      };
      $('rdCancel').onclick = function () { closeSheet(); };
      $('rdSave').onclick = function () {
        var title = $('rdTitle').value.trim(), body = $('rdBody').value;
        if (!title || !body.trim()) { toast('请填写标题与内容'); return; }
        var saved = colSave('reads', { title: title, body: body });
        closeSheet();
        if (saved) self.reader(saved); else toast('保存失败');
      };
    },
    reader: function (r) {
      var self = this;
      var paras = (r.body || '').split(/\n\s*\n/).filter(function (p) { return p.trim(); });
      var anns = colList('annotations').filter(function (a) { return a.readId === r.id; });
      var html = '<div class="reader-wrap">' +
        '<div class="reader-tools">' +
        '<button type="button" class="btn-outline sm" id="rdSelAsk">' + ic('message-circle', 'sm') + '选中提问</button>' +
        '<button type="button" class="btn-outline sm" id="rdChat">' + ic('sparkles', 'sm') + '对话精读</button></div>' +
        '<div class="reader-hint">长按或选中一段文字后点「选中提问」；答案会显示在下方。</div>' +
        '<div id="rdQA"></div>' +
        '<div class="reader-text">' + paras.map(function (p) {
          return '<div class="reader-para md">' + renderMd(p) + '</div>';
        }).join('') + '</div>' +
        '<div class="section-head">我的批注 <small>' + anns.length + '</small></div>' +
        '<div id="annList">' + (anns.length ? anns.map(function (a) {
          return '<div class="ann-row"><span class="ann-quote">“' + esc(a.quote) + '”</span>' +
            '<span class="ann-body">' + esc(a.body) + '</span>' +
            '<button type="button" class="lib-del" data-ann-del="' + esc(a.id) + '">' + ic('trash-2') + '</button></div>';
        }).join('') : '<div class="drawer-empty">还没有批注</div>') + '</div></div>';
      openSheet(r.title || '沉浸阅读', html);

      $('rdSelAsk').onclick = function () {
        var sel = String(window.getSelection ? window.getSelection().toString() : '').trim();
        if (!sel) { toast('请先选中一段文字'); return; }
        var q = window.prompt('关于选中的文字，你想问什么？\n\n“' + sel.slice(0, 60) + '…”');
        if (!q) return;
        var box = $('rdQA');
        box.innerHTML = '<div class="qa-loading">' + ic('loader-circle', 'spin') + ' 思考中…</div>';
        ask('你是精读助手。严格基于用户提供的段落回答，不要编造。', '段落：\n' + sel + '\n\n问题：' + q)
          .then(function (ans) {
            box.innerHTML = '<div class="qa-a"><div class="md">' + renderMd(ans) + '</div>' +
              '<button type="button" class="btn-outline sm" id="annAdd">' + ic('bookmark', 'sm') + '存为批注</button></div>';
            $('annAdd').onclick = function () {
              colSave('annotations', { readId: r.id, quote: sel.slice(0, 120), body: ans.slice(0, 600) });
              toast('已存为批注');
            };
          })
          .catch(function (e) { box.innerHTML = '<div class="qa-loading">失败：' + esc(e) + '</div>'; });
      };
      $('rdChat').onclick = function () {
        closeSheet();
        startConversation({ title: r.title || '精读', systemPrompt: '你是阅读导师。严格基于下面的文本与学生讨论，帮助理解、提问与延伸。\n\n文本：\n' + (r.body || '').slice(0, 24000), firstMessage: '请带我精读这段文字，先概括主旨。' });
      };
      Array.prototype.forEach.call(document.querySelectorAll('#sheetBody [data-ann-del]'), function (b) {
        b.onclick = function () {
          colDelete('annotations', b.getAttribute('data-ann-del'));
          self.reader(r);
        };
      });
    }
  };

  L.register('CoWriter', CoWriterView);
  L.register('Books', BooksView);
  L.register('Mastery', MasteryView);
  L.register('Reading', ReadingView);
})();
