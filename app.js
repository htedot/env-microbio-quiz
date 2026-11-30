/* 环境微生物学 · 刷题工具
   纯前端，localStorage 保存进度。 */
(function () {
  'use strict';

  var Q = (window.QUESTIONS || []).slice().sort(function (a, b) { return a.no - b.no; });
  var byNo = new Map(Q.map(function (q) { return [q.no, q]; }));
  var CHAPTERS = [];
  Q.forEach(function (q) {
    var c = CHAPTERS.find(function (x) { return x.id === q.chapter; });
    if (!c) {
      c = { id: q.chapter, name: q.chapter + '　' + q.chapterName, qs: [] };
      CHAPTERS.push(c);
    }
    c.qs.push(q);
  });
  var TYPES = ['单选题', '多选题', '判断题', '填空题'];
  var TYPE_CLASS = { '单选题': 't-single', '多选题': 't-multi', '判断题': 't-judge', '填空题': 't-fill' };
  var EXPL = (window.EXPLANATIONS || {});
  var KP = (window.KNOWLEDGE || []);
  var HW = (window.HOMEWORK || []);
  var hwById = new Map(HW.map(function (h) { return [h.id, h]; }));
  var kpById = new Map(KP.map(function (k) { return [k.id, k]; }));
  var kpQs = {};
  KP.forEach(function (k) { kpQs[k.id] = []; });
  Q.forEach(function (q) { if (q.kp && kpQs[q.kp]) kpQs[q.kp].push(q); });
  var LS_KEY = 'hjwsw:v1';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------------- storage ---------------- */
  var store = load();
  function defaults() {
    return {
      v: 1,
      ans: {},          // no -> {ok:bool, ts:ms, wrong:int}
      fav: [],          // [no]
      notes: {},        // no -> text
      days: {},         // 'YYYY-MM-DD' -> {n, ok}
      set: { theme: 'light', shuffleOpt: false, autoNext: false },
      goal: 30,
      mk: {},           // kpId -> true 已背过
      hw: {},           // 作业题 id -> ts 已过
      hwd: {},          // 作业题 id -> 默写草稿
      sess: null,       // 未完成的那次练习
      created: Date.now()
    };
  }
  function load() {
    var d = defaults();
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return d;
      var s = JSON.parse(raw);
      d.ans = s.ans || {}; d.fav = s.fav || []; d.notes = s.notes || {};
      d.days = s.days || {}; d.goal = s.goal || 30;
      d.mk = s.mk || {}; d.sess = s.sess || null;
      d.hw = s.hw || {}; d.hwd = s.hwd || {};
      d.set = Object.assign(d.set, s.set || {});
      d.created = s.created || d.created;
    } catch (e) { }
    return d;
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { toast('保存失败：浏览器存储已满'); }
  }
  function todayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function dayStats(key) { return store.days[key || todayKey()] || { n: 0, ok: 0 }; }

  function record(no, ok) {
    var prev = store.ans[no];
    store.ans[no] = {
      ok: !!ok,
      ts: Date.now(),
      wrong: (prev ? prev.wrong || 0 : 0) + (ok ? 0 : 1)
    };
    var k = todayKey();
    var d = store.days[k] || { n: 0, ok: 0 };
    d.n += 1; if (ok) d.ok += 1;
    store.days[k] = d;
    save();
    renderChrome();
  }

  function answeredCount() { return Object.keys(store.ans).length; }
  function masteredCount() {
    return Object.keys(store.ans).filter(function (n) { return store.ans[n].ok; }).length;
  }
  function wrongList() {
    return Object.keys(store.ans)
      .filter(function (n) { return !store.ans[n].ok; })
      .map(function (n) { return byNo.get(+n); })
      .filter(Boolean)
      .sort(function (a, b) { return store.ans[b.no].ts - store.ans[a.no].ts; });
  }
  function isFav(no) { return store.fav.indexOf(no) >= 0; }
  function toggleFav(no) {
    var i = store.fav.indexOf(no);
    if (i >= 0) { store.fav.splice(i, 1); toast('已取消收藏'); }
    else { store.fav.push(no); toast('已收藏'); }
    save(); renderChrome();
  }

  function streak() {
    var s = 0, d = new Date();
    if (!store.days[todayKey(d)] || store.days[todayKey(d)].n === 0) d.setDate(d.getDate() - 1);
    for (;;) {
      var k = todayKey(d);
      if (store.days[k] && store.days[k].n > 0) { s++; d.setDate(d.getDate() - 1); }
      else break;
    }
    return s;
  }

  /* ---------------- knowledge points ---------------- */
  // 考点正文里保留着 md 行内标记，渲染时转成标签
  function fmtInline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*]+?)\*(?!\*)/g, '$1<i>$2</i>')
      .replace(/`([^`]+?)`/g, '<code>$1</code>');
  }
  function kpOf(q) { return q.kp ? kpById.get(q.kp) : null; }
  function kpStats(id) {
    var qs = kpQs[id] || [];
    var done = 0, right = 0;
    qs.forEach(function (q) { var a = store.ans[q.no]; if (a) { done++; if (a.ok) right++; } });
    return { total: qs.length, done: done, right: right };
  }
  function kpMasteredCount() {
    return KP.filter(function (k) { return store.mk[k.id]; }).length;
  }
  function kpAutoMastered(id) {
    var s = kpStats(id);
    return s.total > 0 && s.right === s.total;
  }

  /* ---------------- resume ---------------- */
  function saveSess() {
    if (S && !S.done) {
      store.sess = { nums: S.nums, i: S.i, mode: S.mode, label: String(S.label || '练习').replace(/（续）$/, ''), ts: Date.now() };
    } else if (!S || S.done) {
      store.sess = null;
    }
    save();
  }
  function clearSess() { store.sess = null; save(); renderChrome(); }

  /* ---------------- utils ---------------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function stemHTML(s) {
    return esc(s)
      .replace(/(?:[＿_]\s*){2,}/g, '＿＿＿＿')
      .replace(/＿{2,}/g, '<span class="blank"></span>');
  }
  function answerKeys(q) {
    if (q.type === '多选题') return (q.answer.match(/[A-Z]/g) || []).slice().sort().join('');
    return q.answer;
  }
  function typeTag(q) { return '<span class="tag ' + (TYPE_CLASS[q.type] || '') + '">' + esc(q.type) + '</span>'; }
  function chapterShort(q) { return q.chapter; }
  function verdictOf(q) {
    if (q.type === '判断题') return q.answer;
    if (q.type === '填空题') return q.answer;
    return q.answer;
  }
  function answerRich(q) {
    if (q.type === '多选题' || q.type === '单选题') {
      var keys = (q.answer.match(/[A-Z]/g) || []);
      var parts = keys.map(function (k) {
        var o = q.options.find(function (x) { return x.key === k; });
        return '<b>' + k + '</b>' + (o ? '　' + esc(o.text) : '');
      });
      return parts.join('<br>');
    }
    return esc(q.answer);
  }
  function explainOf(q) { return (EXPL && EXPL[String(q.no)]) || ''; }
  function explainHTML(q) {
    var t = explainOf(q);
    if (!t) return '';
    return '<div class="explain"><span class="ex-tag">解析</span><div class="ex-body">' + esc(t) + '</div></div>';
  }
  function sourceText(q) {
    if (!q.source) return '';
    var star = q.source.indexOf('＊') >= 0 || q.source.indexOf('*') >= 0;
    var clean = q.source.replace(/[＊*]+\s*补答/g, '').replace(/[＊*]/g, '').trim();
    return '来源 ' + esc(clean) + (star ? '（原库无答案，据课件补答）' : '');
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }

  /* ---------------- chrome ---------------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', store.set.theme === 'dark' ? 'dark' : 'light');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', store.set.theme === 'dark' ? '#0f1513' : '#0e7c66');
  }
  function renderChrome() {
    var d = dayStats();
    var el = $('#todayChip');
    if (el) el.textContent = '今日 ' + d.n + '/' + store.goal;
    var w = wrongList().length;
    var b = $('#wrongBadge');
    if (b) { b.textContent = w > 99 ? '99+' : w; b.classList.toggle('zero', w === 0); }
    /* 顶栏常驻「继续」，任何一页都看得到自己练到哪了 */
    var rt = $('#btnResumeTop');
    if (rt) {
      var sn = store.sess;
      var over = $('#session') && !$('#session').classList.contains('hidden');
      var on = !over && !!(sn && sn.nums && sn.nums.length && sn.i < sn.nums.length);
      rt.textContent = on ? '▶ 继续 ' + (sn.i + 1) + '/' + sn.nums.length : '▶ 继续';
      if (on) rt.removeAttribute('hidden'); else rt.setAttribute('hidden', '');
    }
  }

  function setView(name) {
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    var v = $('#view-' + name);
    if (v) { v.classList.add('active'); renderView(name); }
    $$('#tabbar .tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); });
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    location.hash = name === 'home' ? '' : name;
  }
  function renderView(name) {
    if (name === 'home') renderHome();
    if (name === 'library') renderLibrary();
    if (name === 'kp') renderKp();
    if (name === 'hw') renderHw();
    if (name === 'wrong') renderWrong();
    if (name === 'fav') renderFav();
    if (name === 'stats') renderStats();
  }

  /* ---------------- home ---------------- */
  function ringSVG(pct) {
    var r = 40, c = 2 * Math.PI * r;
    return '<svg width="92" height="92" viewBox="0 0 92 92">' +
      '<circle cx="46" cy="46" r="' + r + '" fill="none" stroke="var(--line2)" stroke-width="8"/>' +
      '<circle cx="46" cy="46" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round" ' +
      'stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - pct)) + '"/></svg>';
  }
  function renderHome() {
    var today = dayStats(), total = Q.length, ans = answeredCount(), mas = masteredCount();
    var pct = Math.min(1, today.n / store.goal);
    var acc = today.n ? Math.round(today.ok / today.n * 100) : 0;
    var wl = wrongList().length;

    var chapHTML = CHAPTERS.map(function (c) {
      var done = c.qs.filter(function (q) { var a = store.ans[q.no]; return a && a.ok; }).length;
      var p = Math.round(done / c.qs.length * 100);
      return '<button class="chap" data-chap="' + esc(c.id) + '">' +
        '<span class="cname"><b>' + esc(c.name) + '</b><span>' + c.qs.length + ' 题 · 掌握 ' + done + '</span></span>' +
        '<span class="cbar"><i style="width:' + p + '%"></i></span>' +
        '<span class="cpct">' + p + '%</span></button>';
    }).join('');

    var resumeHTML = '';
    var rs = store.sess;
    if (rs && rs.nums && rs.nums.length && rs.i < rs.nums.length) {
      var rn = rs.nums.length, ri = rs.i;
      resumeHTML = '<div class="resume-card">' +
        '<div class="rc-main"><b>继续上次练习</b>' +
        '<span>' + esc(rs.label || '练习') + ' · 第 ' + (ri + 1) + '/' + rn + ' 题</span>' +
        '<span class="rc-bar"><i style="width:' + Math.round(ri / rn * 100) + '%"></i></span></div>' +
        '<div class="rc-act"><button class="btn primary" id="goResume">继续</button>' +
        '<button class="btn ghost" id="goDropResume">放弃</button></div></div>';
    }

    $('#view-home').innerHTML =
      '<div class="card hero">' +
        '<div class="kicker">HUANJING WEISHENGWU</div>' +
        '<h1>环境微生物学<br>单元测验刷题</h1>' +
        '<p>280 题 · 63 个考点 · 76 道作业题</p>' +
        '<div class="hero-row">' +
          '<div class="ring">' + ringSVG(pct) + '<div class="rnum"><div><b>' + today.n + '</b><small>/ ' + store.goal + ' 题</small></div></div></div>' +
          '<div class="hero-stats">' +
            '<div class="hstat"><b>' + acc + '%</b><span>今日正确率</span></div>' +
            '<div class="hstat"><b>' + streak() + '</b><span>连续打卡（天）</span></div>' +
            '<div class="hstat"><b>' + ans + '/' + total + '</b><span>已做题目</span></div>' +
            '<div class="hstat"><b>' + kpMasteredCount() + '/' + KP.length + '</b><span>已背考点</span></div>' +
          '</div>' +
        '</div>' +
        resumeHTML +
        '<div class="start-grid">' +
          '<button class="start-card" id="goPractice"><span class="sc-ic">✎</span><b>开始练习</b><span>按章节、题型自由组卷</span></button>' +
          '<button class="start-card" id="goRecite"><span class="sc-ic">▤</span><b>背题模式</b><span>先看题干，想好再翻答案</span></button>' +
          '<button class="start-card" id="goKp"><span class="sc-ic">◇</span><b>背考点</b><span>63 个考点，先背再做题</span></button>' +
          '<button class="start-card" id="goHw"><span class="sc-ic">✍</span><b>单元作业</b><span>' + HW.length + ' 道主观题 · 已过 ' + hwPassed() + '</span></button>' +
          '<button class="start-card" id="goWrong"><span class="sc-ic">✗</span><b>错题重做</b><span>' + (wl ? '当前 ' + wl + ' 道没做对' : '暂无错题，保持') + '</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="section-title"><h2>章节掌握度</h2><button id="goAllChapters">全部练习 →</button></div>' +
      '<div class="chap-list">' + chapHTML + '</div>' +
      '<p class="hint">进度保存在本机浏览器，不联网、不上传。</p>';

    $('#goPractice').onclick = function () { openSetup(); };
    $('#goRecite').onclick = function () { openSetup('recite'); };
    $('#goKp').onclick = function () { setView('kp'); };
    $('#goHw').onclick = function () { setView('hw'); };
    $('#goResume') && ($('#goResume').onclick = function () { resumeSess(); });
    $('#goDropResume') && ($('#goDropResume').onclick = function () { clearSess(); renderHome(); });
    $('#goRandom') && ($('#goRandom').onclick = function () {
      startSession({ nums: shuffle(Q.map(function (q) { return q.no; })).slice(0, 20), mode: 'practice', label: '随机练习' });
    });
    $('#goWrong').onclick = function () { setView('wrong'); };
    $('#goAllChapters').onclick = function () { openSetup(); };
    $$('.chap', $('#view-home')).forEach(function (b) {
      b.onclick = function () { openSetup('practice', b.dataset.chap); };
    });
  }

  /* ---------------- setup sheet ---------------- */
  var setupState = { chapters: [], types: [], count: 0, order: 'seq', mode: 'practice' };
  function openSetup(mode, chapter) {
    setupState = { chapters: chapter ? [chapter] : [], types: [], count: 0, order: 'seq', mode: mode || 'practice' };
    $('#setupChapters').innerHTML =
      '<button class="chip' + (setupState.chapters.length === 0 ? ' active' : '') + '" data-ch="__all">全部</button>' +
      CHAPTERS.map(function (c) {
        return '<button class="chip' + (setupState.chapters.indexOf(c.id) >= 0 ? ' active' : '') + '" data-ch="' + esc(c.id) + '">' + esc(c.id) + '</button>';
      }).join('');
    $('#setupTypes').innerHTML =
      '<button class="chip' + (setupState.types.length === 0 ? ' active' : '') + '" data-ty="__all">全部</button>' +
      TYPES.map(function (t) {
        return '<button class="chip' + (setupState.types.indexOf(t) >= 0 ? ' active' : '') + '" data-ty="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('');
    $$('#setupCount .chip').forEach(function (b) { b.classList.toggle('active', +b.dataset.n === setupState.count); });
    $$('#setupOrder .chip').forEach(function (b) { b.classList.toggle('active', b.dataset.order === setupState.order); });
    $('#optShuffle').checked = !!store.set.shuffleOpt;
    $('#optAuto').checked = !!store.set.autoNext;
    updateSetupHint();
    $('#setup').classList.remove('hidden');
  }
  function setupNums() {
    var ns = Q.filter(function (q) {
      if (setupState.chapters.length && setupState.chapters.indexOf(q.chapter) < 0) return false;
      if (setupState.types.length && setupState.types.indexOf(q.type) < 0) return false;
      return true;
    }).map(function (q) { return q.no; });
    if (setupState.order === 'rand') ns = shuffle(ns);
    if (setupState.count > 0) ns = ns.slice(0, setupState.count);
    return ns;
  }
  function updateSetupHint() {
    var n = setupNums().length;
    $('#setupHint').textContent = '本次共 ' + n + ' 题' + (setupState.mode === 'recite' ? '（背题模式不计入正确率）' : '');
    $('#btnStart').disabled = n === 0;
    $('#btnStart').textContent = setupState.mode === 'recite' ? '开始背题' : '开始练习';
  }
  function bindSetup() {
    $('#setup').addEventListener('click', function (e) {
      var ch = e.target.closest('[data-ch]'), ty = e.target.closest('[data-ty]');
      if (e.target.closest('[data-close-sheet]') || e.target === $('#setup')) { $('#setup').classList.add('hidden'); return; }
      if (ch) {
        var id = ch.dataset.ch;
        if (id === '__all') setupState.chapters = [];
        else {
          var i = setupState.chapters.indexOf(id);
          if (i >= 0) setupState.chapters.splice(i, 1); else setupState.chapters.push(id);
        }
        openSetupKeep();
      }
      if (ty) {
        var t = ty.dataset.ty;
        if (t === '__all') setupState.types = [];
        else {
          var j = setupState.types.indexOf(t);
          if (j >= 0) setupState.types.splice(j, 1); else setupState.types.push(t);
        }
        openSetupKeep();
      }
    });
    function openSetupKeep() {
      // 只重绘 chips，保持弹层
      $$('#setupChapters .chip').forEach(function (b) {
        var id = b.dataset.ch;
        b.classList.toggle('active', id === '__all' ? setupState.chapters.length === 0 : setupState.chapters.indexOf(id) >= 0);
      });
      $$('#setupTypes .chip').forEach(function (b) {
        var t = b.dataset.ty;
        b.classList.toggle('active', t === '__all' ? setupState.types.length === 0 : setupState.types.indexOf(t) >= 0);
      });
      updateSetupHint();
    }
    $$('#setupCount .chip').forEach(function (b) {
      b.onclick = function () { setupState.count = +b.dataset.n; $$('#setupCount .chip').forEach(function (x) { x.classList.toggle('active', x === b); }); updateSetupHint(); };
    });
    $$('#setupOrder .chip').forEach(function (b) {
      b.onclick = function () { setupState.order = b.dataset.order; $$('#setupOrder .chip').forEach(function (x) { x.classList.toggle('active', x === b); }); updateSetupHint(); };
    });
    $('#optShuffle').onchange = function () { store.set.shuffleOpt = this.checked; save(); };
    $('#optAuto').onchange = function () { store.set.autoNext = this.checked; save(); };
    $('#btnStart').onclick = function () {
      var ns = setupNums();
      if (!ns.length) return;
      $('#setup').classList.add('hidden');
      startSession({ nums: ns, mode: setupState.mode, label: setupState.mode === 'recite' ? '背题' : '练习' });
    };
  }

  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------------- session ---------------- */
  var S = null;
  function cur() { return byNo.get(S.nums[S.i]); }
  function startSession(opt) {
    if (!opt.nums || !opt.nums.length) { toast('没有符合条件的题目'); return; }
    S = {
      nums: opt.nums.slice(), i: Math.min(opt.i || 0, opt.nums.length - 1), mode: opt.mode || 'practice', label: opt.label || '练习',
      sel: new Set(), submitted: false, ok: null, revealed: false,
      attempts: 0, correct: 0, wrongNums: [], done: false, optOrder: {}
    };
    $('#session').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    renderSession();
    saveSess();
  }
  function resumeSess() {
    var s = store.sess;
    if (!s || !s.nums || !s.nums.length || s.i >= s.nums.length) { toast('没有进行中的练习'); return; }
    startSession({ nums: s.nums, i: s.i, mode: s.mode, label: String(s.label || '练习').replace(/（续）$/, '') + '（续）' });
  }
  function endSession(keep) {
    var snap = S;
    $('#session').classList.add('hidden');
    document.body.style.overflow = '';
    S = null;
    if (keep && snap && !snap.done) {
      /* 主动退出也留快照，首页可以接着练 */
      store.sess = { nums: snap.nums, i: snap.i, mode: snap.mode, label: String(snap.label || '练习').replace(/（续）$/, ''), ts: Date.now() };
    } else {
      store.sess = null;
    }
    save();
    renderView(currentView());
    renderChrome();
  }
  function currentView() {
    var t = $('#tabbar .tab.active');
    if (t) return t.dataset.view;
    /* 单元作业没有底部 tab，靠 hash 判定 */
    var h = String(location.hash || '').replace(/^#/, '');
    return (typeof VIEWS !== 'undefined' && VIEWS.indexOf(h) >= 0) ? h : 'home';
  }
  function optList(q) {
    if (q.type === '判断题') return [{ key: '对', text: '正确' }, { key: '错', text: '错误' }];
    if (S && !S.optOrder[q.no] && store.set.shuffleOpt && q.type !== '填空题') {
      S.optOrder[q.no] = shuffle(q.options);
    }
    return (S && S.optOrder[q.no]) || q.options;
  }

  function renderSession() {
    if (!S) return;
    var total = S.nums.length;
    if (S.done) return renderSummary();
    var q = cur();
    $('#sessCount').textContent = (S.i + 1) + ' / ' + total;
    $('#sessMode').textContent = S.label;
    $('#sessBar').style.width = ((S.i + (S.submitted || S.mode === 'recite' ? 1 : 0)) / total * 100) + '%';
    var fav = isFav(q.no);
    $('#btnFav').textContent = fav ? '★' : '☆';
    $('#btnFav').classList.toggle('fav', fav);

    var html = '<div class="sess-inner">';
    html += '<div class="qmeta">' + typeTag(q) +
      '<span class="tag">' + esc(q.chapter) + '</span>' +
      '<span class="tag">#' + q.no + '</span>' +
      (store.ans[q.no] && !S.submitted ? '<span class="tag" style="color:var(--' + (store.ans[q.no].ok ? 'good' : 'bad') + ')">上次' + (store.ans[q.no].ok ? '答对' : '答错') + '</span>' : '') +
      '</div>';
    html += '<h2 class="qstem">' + stemHTML(q.stem) + '</h2>';

    if (q.type === '判断题') {
      html += '<div class="judge-grid">' + optList(q).map(function (o) {
        var cls = 'judge';
        if (S.mode === 'recite' && S.revealed && o.key === q.answer) cls += ' correct';
        else if (S.submitted) {
          if (o.key === q.answer) cls += ' correct';
          else if (S.sel.has(o.key)) cls += ' wrong';
        } else if (S.sel.has(o.key)) cls += ' sel';
        return '<button class="' + cls + '" data-opt="' + o.key + '"' + (S.submitted || S.mode === 'recite' ? ' disabled' : '') + '>' + o.text + '</button>';
      }).join('') + '</div>';
    } else if (q.type === '填空题') {
      html += '<textarea class="fillbox" id="fillInput" placeholder="先自己写一遍答案，再对照……"' + (S.submitted ? ' disabled' : '') + '>' + esc(S.fillText || '') + '</textarea>';
    } else {
      html += '<div class="opts">' + optList(q).map(function (o) {
        var cls = 'opt';
        var isRight = answerKeys(q).indexOf(o.key) >= 0;
        if (S.mode === 'recite') {
          if (S.revealed && isRight) cls += ' correct';
        } else if (S.submitted) {
          cls += ' locked';
          if (isRight) cls += ' correct';
          if (S.sel.has(o.key) && !isRight) cls += ' wrong';
          if (!isRight && !S.sel.has(o.key)) cls += ' dim';
        } else if (S.sel.has(o.key)) cls += ' sel';
        return '<button class="' + cls + '" data-opt="' + o.key + '"' + (S.submitted ? ' disabled' : '') + '>' +
          '<span class="okey">' + o.key + '</span><span class="otext">' + esc(o.text) + '</span></button>';
      }).join('') + '</div>';
    }

    // 答案区
    if (S.mode === 'recite' && S.revealed) {
      html += '<div class="recite-answer recite-reveal">正确答案：' + answerRich(q) + '</div>';
      html += explainHTML(q);
      html += kpChip(q);
    } else if (S.mode === 'practice' && S.submitted) {
      html += '<div class="answer-panel">' +
        '<div class="ap-head"><b>参考答案</b>' +
        (q.type === '填空题'
          ? '<span class="ap-verdict" style="color:var(--muted);background:var(--line2)">对照后自评</span>'
          : '<span class="ap-verdict ' + (S.ok ? 'ok' : 'no') + '">' + (S.ok ? '回答正确' : '回答错误') + '</span>') +
        '</div>' +
        '<div class="ap-answer">' + answerRich(q) + '</div>' +
        '<div class="ap-src">' + sourceText(q) + '</div>' +
        explainHTML(q) +
        (q.type === '填空题' && !S.graded ? '<div class="chips" style="margin-top:12px"><button class="chip" data-grade="1">我答对了</button><button class="chip" data-grade="0">我答错了</button></div>' : '') +
        '</div>';
      html += kpChip(q);
    }

    // 笔记
    html += '<div class="note-box"><label>我的笔记（只存在本机）</label>' +
      '<textarea id="noteInput" placeholder="记下易错点、记忆口诀……">' + esc(store.notes[q.no] || '') + '</textarea></div>';

    if (S.mode === 'practice' && S.submitted) {
      html += '<p class="hint">按 Enter 进入下一题 · 按 F 收藏</p>';
    }
    html += '</div>';
    $('#sessBody').innerHTML = html;
    $('#sessBody').scrollTop = 0;

    var ni = $('#noteInput');
    if (ni) ni.addEventListener('input', function () { store.notes[q.no] = ni.value; save(); });
    var fi = $('#fillInput');
    if (fi) fi.addEventListener('input', function () { S.fillText = fi.value; });

    // 底部按钮
    var main = $('#btnMain');
    $('#btnPrev').disabled = S.i === 0;
    if (S.mode === 'recite') {
      main.textContent = S.revealed ? '下一题' : '显示答案';
      main.disabled = false;
    } else if (S.submitted) {
      main.textContent = S.i === total - 1 ? '完成' : '下一题';
      main.disabled = q.type === '填空题' && !S.graded;
    } else {
      main.textContent = q.type === '多选题' ? '提交答案' : (q.type === '填空题' ? '对照答案' : '提交');
      main.disabled = q.type !== '填空题' && S.sel.size === 0;
    }
    saveSess();
  }

  function kpChip(q) {
    var k = kpOf(q);
    if (!k) return '';
    var st = kpStats(k.id);
    return '<button class="kp-link" data-kp="' + k.id + '">' +
      '<span class="kpl-k">本题考点</span>' +
      '<span class="kpl-t">' + esc(k.title) + '</span>' +
      '<span class="kpl-n">' + st.right + '/' + st.total + ' 题 · 查看 ›</span></button>';
  }

  function scrollToAnswer() {
    var p = document.querySelector('#sessBody .answer-panel, #sessBody .recite-answer');
    if (!p) return;
    try { p.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { p.scrollIntoView(); }
  }

  function renderSummary() {
    store.sess = null; save();
    var acc = S.attempts ? Math.round(S.correct / S.attempts * 100) : 0;
    var html = '<div class="sess-inner" style="text-align:center;padding-top:26px">' +
      '<div style="font-size:34px">🎉</div>' +
      '<h2 class="qstem" style="text-align:center;margin:10px 0 6px">这一组完成了</h2>' +
      '<p class="hint" style="margin-top:0">共 ' + S.attempts + ' 题 · 正确 ' + S.correct + ' 题 · 正确率 ' + acc + '%</p>' +
      '<div class="start-grid" style="margin-top:22px">' +
      '<button class="btn" id="sumAgain">再来一组</button>' +
      '<button class="btn primary" id="sumHome">返回首页</button></div>';
    if (S.wrongNums.length) {
      html += '<div class="section-title" style="text-align:left"><h2>本组错题 · ' + S.wrongNums.length + '</h2></div>';
      html += S.wrongNums.map(function (n) {
        var q = byNo.get(n);
        return '<button class="qrow" data-detail="' + n + '"><span class="qno">' + n + '</span>' +
          '<span class="qmain"><span class="qtext">' + stemHTML(q.stem) + '</span>' +
          '<span class="qtags">' + typeTag(q) + '<span class="tag">' + esc(q.chapter) + '</span></span></span>' +
          '<span class="qmark dot-bad">✗</span></button>';
      }).join('');
    }
    html += '</div>';
    $('#sessBody').innerHTML = html;
    $('#sessBody').scrollTop = 0;
    $('#btnMain').textContent = '返回首页';
    $('#btnMain').disabled = false;
    $('#btnPrev').disabled = true;
    $('#sumAgain').onclick = function () {
      var nums = S.numsOrder || S.nums.slice();
      startSession({ nums: shuffle(nums), mode: S.mode, label: S.label });
    };
    $('#sumHome').onclick = function () { endSession(); };
    $$('[data-detail]', $('#sessBody')).forEach(function (b) {
      b.onclick = function () { openDetail(+b.dataset.detail); };
    });
  }

  function choose(key) {
    if (!S || S.done) return;
    var q = cur();
    if (S.mode === 'recite' || S.submitted) return;
    if (q.type === '多选题') {
      if (S.sel.has(key)) S.sel.delete(key); else S.sel.add(key);
      $$('#sessBody .opt').forEach(function (b) {
        if (b.dataset.opt) b.classList.toggle('sel', S.sel.has(b.dataset.opt));
      });
      $('#btnMain').disabled = S.sel.size === 0;
    } else {
      S.sel = new Set([key]);
      submit();
    }
  }

  function submit() {
    if (!S) return;
    var q = cur();
    if (S.mode === 'recite') { S.revealed = true; renderSession(); scrollToAnswer(); return; }
    if (S.done) return;
    if (q.type === '填空题' && !S.submitted) {
      S.submitted = true; renderSession(); scrollToAnswer();
      return;
    }
    if (S.submitted) return;
    var ok;
    if (q.type === '多选题') {
      ok = answerKeys(q) === Array.from(S.sel).sort().join('');
    } else {
      ok = Array.from(S.sel)[0] === q.answer;
    }
    S.submitted = true; S.ok = ok;
    S.attempts++; if (ok) S.correct++;
    if (!ok) S.wrongNums.push(q.no);
    record(q.no, ok);
    renderSession();
    scrollToAnswer();
    if (ok && store.set.autoNext) setTimeout(function () { if (S && S.submitted) next(); }, 700);
  }

  function grade(ok) {
    if (!S || !S.submitted) return;
    S.graded = true; S.ok = ok;
    S.attempts++; if (ok) S.correct++;
    if (!ok) S.wrongNums.push(cur().no);
    record(cur().no, ok);
    renderSession();
    scrollToAnswer();
  }

  function next() {
    if (!S) return;
    if (S.done) return;
    if (S.i >= S.nums.length - 1) {
      S.done = true;
      renderSummary();
      renderChrome();
      return;
    }
    S.i++; S.sel.clear(); S.submitted = false; S.ok = null; S.revealed = false; S.graded = false; S.fillText = '';
    renderSession();
  }
  function prev() {
    if (!S || S.done || S.i === 0) return;
    S.i--; S.sel.clear(); S.submitted = false; S.ok = null; S.revealed = false; S.graded = false; S.fillText = '';
    renderSession();
  }

  function bindSession() {
    $('#sessBody').addEventListener('click', function (e) {
      var o = e.target.closest('[data-opt]');
      if (o) { choose(o.dataset.opt); return; }
      var g = e.target.closest('[data-grade]');
      if (g) { grade(g.dataset.grade === '1'); return; }
      var k = e.target.closest('[data-kp]');
      if (k) { openKp(k.dataset.kp); return; }
    });
    $('#btnMain').onclick = function () {
      if (!S) return;
      if (S.done) { endSession(); return; }
      if (S.mode === 'recite') { if (!S.revealed) { S.revealed = true; renderSession(); scrollToAnswer(); } else next(); return; }
      if (S.submitted) next(); else submit();
    };
    $('#btnNext') && ($('#btnNext').onclick = function () { if (S) next(); });
    $('#btnPrev').onclick = function () { if (S) prev(); };
    $('#btnExit').onclick = exitConfirm;
    $('#btnFav').onclick = function () { if (S && !S.done) { toggleFav(cur().no); renderSession(); } };
  }
  function exitConfirm() {
    if (!S) return;
    /* 一点都没动过就直接清掉；动过就留快照，首页可以接着练 */
    var touched = S.attempts > 0 || S.revealed || S.i > 0;
    if (S.done || !touched) { endSession(); return; }
    if (confirm('退出本次练习？已答的计入统计，进度会留着，首页点「继续」就能接上。')) endSession(true);
  }

  /* ---------------- knowledge view ---------------- */
  function kpChapterName(ch) {
    if (!ch) return '拓展 · 第二篇';
    var c = CHAPTERS.find(function (x) { return x.id === '第' + ['', '一', '二', '三', '四', '五', '六', '七', '八'][ch] + '章'; });
    return c ? c.name : '第 ' + ch + ' 章';
  }
  function renderKp() {
    var total = KP.length, mastered = kpMasteredCount();
    var groups = {}, order = [];
    KP.forEach(function (k) {
      if (!groups[k.ch]) { groups[k.ch] = []; order.push(k.ch); }
      groups[k.ch].push(k);
    });
    order.sort(function (a, b) { return (a || 99) - (b || 99); });

    var body = order.map(function (ch) {
      var list = groups[ch];
      var ok = list.filter(function (k) { return store.mk[k.id]; }).length;
      var rows = list.map(function (k) {
        var st = kpStats(k.id);
        var pct = st.total ? Math.round(st.right / st.total * 100) : 0;
        var done = !!store.mk[k.id];
        return '<button class="kp-row' + (done ? ' done' : '') + '" data-kp="' + k.id + '">' +
          '<span class="kpr-main">' +
            '<b>' + esc(k.title) + '</b>' +
            '<span class="kpr-meta">' + esc(k.block) + ' · ' + st.total + ' 题 · 答对 ' + st.right + (done ? ' · 已背' : '') + '</span>' +
            '<span class="kpr-bar"><i style="width:' + pct + '%"></i></span>' +
          '</span>' +
          '<span class="kpr-mark">' + (done ? '✓' : pct >= 100 ? '●' : '›') + '</span></button>';
      }).join('');
      return '<div class="kp-group">' +
        '<div class="section-title" style="margin:18px 0 8px"><h2>' + esc(kpChapterName(ch)) + '</h2>' +
        '<span style="font-size:12px;color:var(--muted)">' + ok + '/' + list.length + ' 已背</span></div>' +
        '<div class="kp-list">' + rows + '</div></div>';
    }).join('');

    $('#view-kp').innerHTML =
      '<div class="section-title" style="margin-top:6px"><h2>考点 · ' + total + '</h2>' +
      '<span style="font-size:12px;color:var(--muted)">已背 ' + mastered + ' / ' + total + '</span></div>' +
      '<p class="hint" style="margin:0 0 6px">每个考点来自《环境微生物学知识点整理》，点开背完再练对应题目。</p>' +
      '<div class="kp-tip"><b>怎么用：</b>先点考点看一遍 → 「练这组」做对应的题 → 全对就自动记作掌握，也可以自己点「已背」。</div>' +
      body;

    $$('[data-kp]', $('#view-kp')).forEach(function (b) {
      b.onclick = function () { openKp(b.dataset.kp); };
    });
  }

  function openKp(id) {
    var k = kpById.get(id); if (!k) return;
    var st = kpStats(id);
    var done = !!store.mk[id];
    var qlist = kpQs[id] || [];
    var pts = k.points.map(function (p) { return '<li>' + fmtInline(p) + '</li>'; }).join('');
    $('#kpsheetCard').innerHTML =
      '<button class="icon-btn detail-close" data-close-kp>×</button>' +
      '<div class="qmeta"><span class="tag">' + esc(kpChapterName(k.ch)) + '</span>' +
      '<span class="tag">' + esc(k.block) + '</span>' +
      '<span class="tag">' + st.total + ' 题 · 答对 ' + st.right + '</span>' +
      (done ? '<span class="tag" style="color:var(--good)">已背</span>' : '') + '</div>' +
      '<h2 class="qstem" style="font-size:18px">' + esc(k.title) + '</h2>' +
      '<ul class="kp-points">' + pts + '</ul>' +
      '<div class="kp-qs"><b>对应题目 · ' + st.total + '</b>' + (qlist.length ? qlist.map(function (q) {
        return '<button class="kp-qrow" data-detail="' + q.no + '"><span class="qno">' + q.no + '</span>' +
          '<span class="qtext">' + stemHTML(q.stem) + '</span>' +
          '<span class="qmark dot-' + (store.ans[q.no] ? (store.ans[q.no].ok ? 'ok' : 'bad') : 'none') + '">' +
          (store.ans[q.no] ? (store.ans[q.no].ok ? '✓' : '✗') : '·') + '</span></button>';
      }).join('') : '<p class="hint" style="margin:0">题库里暂时没有直接对应的题，把上面几条背熟即可。</p>') + '</div>' +
      '<div class="kp-foot">' +
      '<button class="btn wide" id="kpPractice"' + (st.total ? '' : ' disabled') + '>' +
      (st.total ? '练这组（' + st.total + ' 题）' : '暂无对应题') + '</button>' +
      '<button class="btn ' + (done ? 'ghost' : 'primary') + ' wide" id="kpMark">' + (done ? '取消已背' : '标记已背') + '</button></div>';
    $('#kpsheet').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $('#kpPractice').onclick = function () {
      if (!qlist.length) return;
      closeKp();
      startSession({ nums: qlist.map(function (q) { return q.no; }), mode: 'practice', label: '考点：' + k.title.slice(0, 10) });
    };
    $('#kpMark').onclick = function () {
      if (store.mk[id]) { delete store.mk[id]; toast('已取消标记'); }
      else { store.mk[id] = Date.now(); toast('已标记为背过'); }
      save(); openKp(id); renderChrome();
      if (currentView() === 'kp') renderKp();
    };
    $$('[data-close-kp]').forEach(function (b) { b.onclick = closeKp; });
    $$('[data-detail]', $('#kpsheetCard')).forEach(function (b) {
      b.onclick = function () { var no = +b.dataset.detail; closeKp(); openDetail(no); };
    });
  }
  function closeKp() {
    $('#kpsheet').classList.add('hidden');
    if (!S && $('#detail').classList.contains('hidden')) document.body.style.overflow = '';
    if (currentView() === 'kp') renderKp();
  }

  /* ---------------- homework · 单元作业（主观题） ---------------- */
  var hwFilter = { type: '', only: false };
  var hwOpen = { id: null, revealed: false };
  function hwDone(id) { return !!(store.hw && store.hw[id]); }
  function hwPassed() { return HW.filter(function (h) { return hwDone(h.id); }).length; }
  function hwPick() {
    return HW.filter(function (h) {
      if (hwFilter.type === '名词解释' && h.type !== '名词解释') return false;
      if (hwFilter.type === '简答' && h.type === '名词解释') return false;
      if (hwFilter.only && hwDone(h.id)) return false;
      return true;
    });
  }
  function renderHw() {
    var list = hwPick();
    var groups = {}, order = [];
    list.forEach(function (h) {
      if (!groups[h.sec]) { groups[h.sec] = []; order.push(h.sec); }
      groups[h.sec].push(h);
    });
    var body = order.map(function (sec) {
      var g = groups[sec];
      var ok = g.filter(function (h) { return hwDone(h.id); }).length;
      var rows = g.map(function (h) {
        var d = hwDone(h.id);
        return '<button class="hw-row' + (d ? ' done' : '') + '" data-hw="' + h.id + '">' +
          '<span class="hwr-main">' +
            '<b>' + esc(h.stem) + '</b>' +
            '<span class="kpr-meta">' + esc(h.type) + ' · ' + h.points + ' 分' + (d ? ' · 已过' : '') + '</span>' +
          '</span>' +
          '<span class="kpr-mark">' + (d ? '✓' : '·') + '</span></button>';
      }).join('');
      return '<div class="kp-group">' +
        '<div class="section-title" style="margin:18px 0 8px"><h2>' + esc(sec) + '</h2>' +
        '<span style="font-size:12px;color:var(--muted)">' + ok + '/' + g.length + ' 已过</span></div>' +
        '<div class="kp-list">' + rows + '</div></div>';
    }).join('');

    $('#view-hw').innerHTML =
      '<div class="section-title" style="margin-top:6px"><h2>单元作业 · ' + HW.length + '</h2>' +
      '<span style="font-size:12px;color:var(--muted)">已过 ' + hwPassed() + ' / ' + HW.length + '</span></div>' +
      '<p class="hint" style="margin:0 0 6px">主观题：先自己想一遍、写几句要点，再对参考答案。名词解释按术语拆开，每条单独刷。</p>' +
      '<div class="filterbar"><div class="hscroll">' +
      '<button class="chip active">单元作业 · ' + HW.length + '</button>' +
      '<button class="chip" id="goLibFromHw">测验题 · 280</button>' +
      '</div></div>' +
      '<div class="filterbar">' +
      '<div class="hscroll">' +
      ['全部', '名词解释', '简答'].map(function (t) {
        var v = t === '全部' ? '' : t;
        return '<button class="chip' + (hwFilter.type === v ? ' active' : '') + '" data-hwt="' + v + '">' + (t === '简答' ? '简答论述' : t) + '</button>';
      }).join('') +
      '<button class="chip' + (hwFilter.only ? ' active' : '') + '" data-hwo="1">只看没过</button>' +
      '</div></div>' +
      (list.length ? body : '<p class="hint" style="margin:16px 0">没有符合条件的题目。</p>');

    $$('[data-hwt]', $('#view-hw')).forEach(function (b) {
      b.onclick = function () { hwFilter.type = b.dataset.hwt; renderHw(); };
    });
    $$('[data-hwo]', $('#view-hw')).forEach(function (b) {
      b.onclick = function () { hwFilter.only = !hwFilter.only; renderHw(); };
    });
    $$('[data-hw]', $('#view-hw')).forEach(function (b) {
      b.onclick = function () { openHw(b.dataset.hw); };
    });
    $('#goLibFromHw').onclick = function () { setView('library'); };
  }

  function hwAnswerHTML(h) {
    var lines = String(h.answer || '').split('\n').filter(function (x) { return x.trim(); });
    if (!lines.length) return '<p class="hint">参考答案暂缺。</p>';
    if (h.type === '名词解释') return '<p class="hw-def">' + esc(lines.join(' ')) + '</p>';
    return '<ol class="hw-list">' + lines.map(function (l) {
      return '<li>' + esc(l.replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '')) + '</li>';
    }).join('') + '</ol>';
  }

  function openHw(id) {
    var h = hwById.get(id); if (!h) return;
    hwOpen = { id: id, revealed: false };
    var d = hwDone(id);
    var same = HW.filter(function (x) { return x.sec === h.sec; });
    var idx = same.findIndex(function (x) { return x.id === id; });
    var nextId = idx >= 0 && idx < same.length - 1 ? same[idx + 1].id : null;

    $('#hwsheetCard').innerHTML =
      '<button class="icon-btn detail-close" data-close-hw>×</button>' +
      '<div class="qmeta"><span class="tag">' + esc(h.sec) + '</span>' +
      '<span class="tag">' + esc(h.type) + '</span>' +
      '<span class="tag">' + h.points + ' 分</span>' +
      (d ? '<span class="tag" style="color:var(--good)">已过</span>' : '') + '</div>' +
      '<h2 class="qstem" style="font-size:19px">' + esc(h.stem) + '</h2>' +
      '<div class="hw-draft"><span>先默写要点（不写也行）</span>' +
      '<textarea id="hwDraft" rows="3" placeholder="写几个关键词，再对答案…">' + esc(store.hwd[id] || '') + '</textarea></div>' +
      '<button class="btn primary wide" id="hwReveal">看参考答案</button>' +
      '<div id="hwAns" class="hw-ans hidden"></div>' +
      '<div class="kp-foot hidden" id="hwFoot">' +
        '<button class="btn primary wide" id="hwOk">这题记住了</button>' +
        '<button class="btn ghost wide" id="hwAgain">还要再练</button>' +
        (nextId ? '<button class="btn ghost wide" id="hwNext">下一题 ›</button>' : '') +
      '</div>';

    $('#hwsheet').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $$('[data-close-hw]').forEach(function (b) { b.onclick = closeHw; });
    $('#hwDraft').oninput = function () {
      store.hwd[id] = this.value;
      save();
    };
    $('#hwReveal').onclick = function () { revealHw(); };
    function revealHw() {
      hwOpen.revealed = true;
      $('#hwAns').innerHTML = hwAnswerHTML(h);
      $('#hwAns').classList.remove('hidden');
      $('#hwReveal').classList.add('hidden');
      $('#hwFoot').classList.remove('hidden');
    }
    $('#hwOk').onclick = function () {
      store.hw[id] = Date.now(); save(); toast('记为已过');
      closeHw();
    };
    $('#hwAgain').onclick = function () {
      delete store.hw[id]; save(); toast('记到「还要练」');
      closeHw();
    };
    if (nextId) $('#hwNext').onclick = function () { openHw(nextId); };
  }

  function closeHw() {
    var sheet = $('#hwsheet');
    if (sheet) sheet.classList.add('hidden');
    var det = $('#detail');
    if (!S && det && det.classList.contains('hidden')) document.body.style.overflow = '';
    renderHw();
  }

  /* ---------------- library ---------------- */
  var libFilter = { chapter: '', type: '', status: '', q: '' };
  function renderLibrary() {
    var html = '<div class="section-title" style="margin-top:6px"><h2>题库 · 280</h2><span style="font-size:12px;color:var(--muted)">点击查看答案</span></div>' +
      '<div class="filterbar"><div class="hscroll">' +
      '<button class="chip active">测验题 · 280</button>' +
      '<button class="chip" id="goHwFromLib">单元作业 · ' + HW.length + '</button>' +
      '</div></div>' +
      '<div class="filterbar">' +
      '<div class="searchbox"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
      '<input id="libSearch" type="search" placeholder="搜索题干 / 选项关键词…" value="' + esc(libFilter.q) + '"></div>' +
      '<div class="hscroll" id="libChapters"></div>' +
      '<div class="hscroll" id="libTypes"></div>' +
      '<div class="hscroll" id="libStatus"></div>' +
      '</div><div id="libList"></div>';

    $('#view-library').innerHTML = html;
    $('#libChapters').innerHTML = '<button class="chip' + (!libFilter.chapter ? ' active' : '') + '" data-ch="">全部章节</button>' +
      CHAPTERS.map(function (c) {
        return '<button class="chip' + (libFilter.chapter === c.id ? ' active' : '') + '" data-ch="' + esc(c.id) + '">' + esc(c.id) + '</button>';
      }).join('');
    $('#libTypes').innerHTML = '<button class="chip' + (!libFilter.type ? ' active' : '') + '" data-ty="">全部题型</button>' +
      TYPES.map(function (t) {
        return '<button class="chip' + (libFilter.type === t ? ' active' : '') + '" data-ty="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('');
    var stats = ['', 'undone', 'wrong', 'ok', 'fav'];
    var labels = { '': '全部', undone: '未做', wrong: '错过', ok: '已掌握', fav: '收藏' };
    $('#libStatus').innerHTML = stats.map(function (s) {
      return '<button class="chip' + (libFilter.status === s ? ' active' : '') + '" data-st="' + s + '">' + labels[s] + '</button>';
    }).join('');

    function paint() {
      var kw = libFilter.q.trim().toLowerCase();
      var list = Q.filter(function (q) {
        if (libFilter.chapter && q.chapter !== libFilter.chapter) return false;
        if (libFilter.type && q.type !== libFilter.type) return false;
        var a = store.ans[q.no];
        if (libFilter.status === 'undone' && a) return false;
        if (libFilter.status === 'wrong' && !(a && !a.ok)) return false;
        if (libFilter.status === 'ok' && !(a && a.ok)) return false;
        if (libFilter.status === 'fav' && !isFav(q.no)) return false;
        if (kw) {
          var hay = q.stem + ' ' + q.options.map(function (o) { return o.text; }).join(' ') + ' ' + q.answer;
          if (hay.toLowerCase().indexOf(kw) < 0) return false;
        }
        return true;
      });
      $('#libList').innerHTML = list.length ? list.map(function (q) {
        var a = store.ans[q.no];
        var mark = a ? (a.ok ? '<span class="qmark dot-ok">✓</span>' : '<span class="qmark dot-bad">✗</span>') : '<span class="qmark" style="color:var(--muted)">·</span>';
        return '<button class="qrow" data-detail="' + q.no + '"><span class="qno">' + q.no + '</span>' +
          '<span class="qmain"><span class="qtext">' + stemHTML(q.stem) + '</span>' +
          '<span class="qtags">' + typeTag(q) + '<span class="tag">' + esc(q.chapter) + '</span>' + (isFav(q.no) ? '<span class="tag" style="color:var(--warn)">★</span>' : '') + '</span></span>' + mark + '</button>';
      }).join('') : '<div class="empty">没有符合条件的题目<br>换一组筛选试试</div>';
      $$('[data-detail]', $('#libList')).forEach(function (b) {
        b.onclick = function () { openDetail(+b.dataset.detail); };
      });
    }
    paint();

    $('#libSearch').addEventListener('input', function () { libFilter.q = this.value; paint(); });
    $('#goHwFromLib').onclick = function () { setView('hw'); };
    $('#libChapters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ch]'); if (!b) return;
      libFilter.chapter = b.dataset.ch;
      $$('.chip', $('#libChapters')).forEach(function (x) { x.classList.toggle('active', x === b); });
      paint();
    });
    $('#libTypes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ty]'); if (!b) return;
      libFilter.type = b.dataset.ty;
      $$('.chip', $('#libTypes')).forEach(function (x) { x.classList.toggle('active', x === b); });
      paint();
    });
    $('#libStatus').addEventListener('click', function (e) {
      var b = e.target.closest('[data-st]'); if (!b) return;
      libFilter.status = b.dataset.st;
      $$('.chip', $('#libStatus')).forEach(function (x) { x.classList.toggle('active', x === b); });
      paint();
    });
  }

  /* ---------------- wrong / fav ---------------- */
  function listView(target, list, emptyText, opts) {
    opts = opts || {};
    var head = '<div class="section-title" style="margin-top:6px"><h2>' + opts.title + ' · ' + list.length + '</h2>' +
      (list.length ? '<button id="listPractice" class="chip">全部练一遍</button>' : '') + '</div>';
    var body;
    if (!list.length) {
      body = '<div class="empty">' + emptyText + '</div>';
    } else {
      body = list.map(function (q) {
        var a = store.ans[q.no];
        var sub = opts.showWrong && a ? '错 ' + (a.wrong || 0) + ' 次 · ' + new Date(a.ts).toLocaleDateString('zh-CN') : '';
        return '<button class="qrow" data-detail="' + q.no + '"><span class="qno">' + q.no + '</span>' +
          '<span class="qmain"><span class="qtext">' + stemHTML(q.stem) + '</span>' +
          '<span class="qtags">' + typeTag(q) + '<span class="tag">' + esc(q.chapter) + '</span>' + (sub ? '<span class="tag" style="color:var(--bad)">' + sub + '</span>' : '') + '</span></span>' +
          '<span class="qmark">›</span></button>';
      }).join('');
    }
    $(target).innerHTML = head + body;
    $$('[data-detail]', $(target)).forEach(function (b) {
      b.onclick = function () { openDetail(+b.dataset.detail); };
    });
    var btn = $('#listPractice', $(target));
    if (btn) btn.onclick = function () {
      startSession({ nums: shuffle(list.map(function (q) { return q.no; })), mode: 'practice', label: opts.title });
    };
  }
  function renderWrong() {
    listView('#view-wrong', wrongList(), '还没有错题。去练习几组，答错的会自动收进来。<br>再答对一次就会移出。', { title: '错题本', showWrong: true });
  }
  function renderFav() {
    var list = store.fav.map(function (n) { return byNo.get(n); }).filter(Boolean);
    listView('#view-fav', list, '还没有收藏。<br>答题时点右上角 ☆，或在题目详情里收藏。', { title: '收藏' });
  }

  /* ---------------- stats ---------------- */
  function renderStats() {
    var ans = answeredCount(), mas = masteredCount();
    var dn = 0, dok = 0;
    Object.keys(store.days).forEach(function (k) { dn += store.days[k].n; dok += store.days[k].ok; });
    var acc = dn ? Math.round(dok / dn * 100) : 0;

    var days = [];
    for (var i = 13; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      days.push({ k: todayKey(d), label: (d.getMonth() + 1) + '/' + d.getDate(), n: dayStats(todayKey(d)).n });
    }
    var max = Math.max(1, Math.max.apply(null, days.map(function (x) { return x.n; })));
    var chart = days.map(function (x) {
      var h = Math.round(x.n / max * 100);
      return '<div class="col" title="' + x.k + '：' + x.n + ' 题"><i class="' + (x.n ? '' : 'zero') + '" style="height:' + Math.max(2, h) + '%"></i><u>' + x.label + '</u></div>';
    }).join('');

    var rows = CHAPTERS.map(function (c) {
      var done = 0, right = 0;
      c.qs.forEach(function (q) { var a = store.ans[q.no]; if (a) { done++; if (a.ok) right++; } });
      var p = Math.round(right / c.qs.length * 100);
      return '<div class="ct-row"><div class="n">' + esc(c.name) + '<small>' + done + '/' + c.qs.length + ' 已做 · 答对 ' + right + '</small></div>' +
        '<div class="p">' + p + '%</div><div class="b"><i style="width:' + p + '%"></i></div></div>';
    }).join('');

    $('#view-stats').innerHTML =
      '<div class="section-title" style="margin-top:6px"><h2>学习统计</h2></div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><b>' + ans + '<em>/280</em></b><span>已做题目</span></div>' +
      '<div class="stat"><b>' + mas + '</b><span>答对过（掌握）</span></div>' +
      '<div class="stat"><b>' + acc + '%</b><span>累计正确率</span></div>' +
      '<div class="stat"><b>' + streak() + '</b><span>连续打卡天数</span></div>' +
      '</div>' +
      '<div class="section-title"><h2>最近 14 天</h2><span style="font-size:12px;color:var(--muted)">每日答题数</span></div>' +
      '<div class="chart">' + chart + '</div>' +
      '<div class="section-title"><h2>章节掌握度</h2></div>' +
      '<div class="chap-table">' + rows + '</div>' +
      '<div class="section-title"><h2>考点进度</h2><button id="goKpFromStats" style="font-size:12.5px;color:var(--accent-ink)">去背考点 →</button></div>' +
      '<div class="kp-tip">已背 <b>' + kpMasteredCount() + ' / ' + KP.length + '</b> 个考点；考点来自《环境微生物学知识点整理》第一篇 + 第二篇，' +
      '每个考点都挂了对应题目，背完可以「练这组」当场检验。</div>' +
      '<div class="section-title"><h2>设置与数据</h2></div>' +
      '<div class="card" style="padding:4px 16px">' +
      '<label class="switch-row"><span>深色模式</span><input type="checkbox" id="setDark"' + (store.set.theme === 'dark' ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span>每日目标</span><span style="display:flex;align-items:center;gap:8px"><input id="setGoal" type="number" min="5" max="280" step="5" value="' + store.goal + '" style="width:74px;height:34px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);text-align:center;font:inherit"></span></label>' +
      '<div class="switch-row" style="border-bottom:0"><span>备份 / 恢复</span><span style="display:flex;gap:8px"><button class="chip" id="btnExport">导出</button><button class="chip" id="btnImport">导入</button></span></div>' +
      '</div>' +
      '<div style="display:flex;gap:10px;margin-top:14px"><button class="btn wide" id="btnReset" style="color:var(--bad)">清空全部进度</button></div>' +
      '<div class="section-title"><h2>关于题库</h2></div>' +
      '<div class="card" style="padding:14px 16px;font-size:12.5px;line-height:1.75;color:var(--muted)">' +
      '题目来源：中国大学 MOOC · 河海大学《环境微生物学》SPOC 单元测验，四份同学导出合并去重，共 280 题。<br>' +
      'A＝我方导出的 133 题；B＝同学二 158 题；C＝同学三 158 题；D＝同学四 158 题。标记「＊补答」表示四份来源都没有答案，按课件补答。<br>' +
      '选项字母已按每题自己的选项顺序重新核对；平台抽题会打乱选项，所以记答案时以「内容」为准，别背字母。' +
      '</div>' +
      '<p class="hint">本工具完全离线运行，数据只在本机浏览器；换设备可用「导出 / 导入」迁移。</p>';

    $('#goKpFromStats') && ($('#goKpFromStats').onclick = function () { setView('kp'); });
    $('#setDark').onchange = function () {
      store.set.theme = this.checked ? 'dark' : 'light'; save(); applyTheme();
    };
    $('#setGoal').onchange = function () {
      var v = Math.max(5, Math.min(280, parseInt(this.value, 10) || 30));
      store.goal = v; this.value = v; save(); renderChrome();
    };
    $('#btnExport').onclick = exportData;
    $('#btnImport').onclick = importData;
    $('#btnReset').onclick = function () {
      if (!confirm('确定清空全部答题记录、错题、收藏和笔记？此操作不可撤销。')) return;
      if (!confirm('再确认一次：清空后无法恢复。')) return;
      store = defaults(); save(); applyTheme(); renderChrome(); renderStats(); toast('已清空');
    };
  }
  function exportData() {
    var blob = new Blob([JSON.stringify(store, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '环境微生物学-进度-' + todayKey() + '.json';
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
    toast('已导出备份');
  }
  function importData() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var s = JSON.parse(r.result);
          if (!s || !s.ans) throw 0;
          if (!confirm('导入将覆盖当前进度，继续？')) return;
          store = Object.assign(defaults(), s);
          store.set = Object.assign(defaults().set, s.set || {});
          save(); applyTheme(); renderChrome(); renderStats(); toast('导入成功');
        } catch (e) { alert('文件格式不对，导入失败。'); }
      };
      r.readAsText(f);
    };
    inp.click();
  }

  /* ---------------- detail ---------------- */
  function openDetail(no) {
    var q = byNo.get(no); if (!q) return;
    var a = store.ans[no];
    var opts = q.type === '判断题'
      ? [{ key: '对', text: '正确' }, { key: '错', text: '错误' }]
      : q.options;
    var oh = opts.map(function (o) {
      var right = q.type === '判断题' ? o.key === q.answer : answerKeys(q).indexOf(o.key) >= 0;
      return '<div class="opt locked' + (right ? ' correct' : '') + '" style="cursor:default"><span class="okey">' + esc(o.key) + '</span><span class="otext">' + esc(o.text) + '</span></div>';
    }).join('');
    var note = store.notes[no] || '';
    $('#detailCard').innerHTML =
      '<button class="icon-btn detail-close" data-close-detail>×</button>' +
      '<div class="qmeta">' + typeTag(q) + '<span class="tag">' + esc(q.chapter + '　' + q.chapterName) + '</span><span class="tag">#' + q.no + '</span>' +
      (a ? '<span class="tag" style="color:var(--' + (a.ok ? 'good' : 'bad') + ')">' + (a.ok ? '已掌握' : '错 ' + (a.wrong || 1) + ' 次') + '</span>' : '') + '</div>' +
      '<h2 class="qstem" style="font-size:17.5px">' + stemHTML(q.stem) + '</h2>' +
      (q.type === '填空题' ? '' : '<div class="opts">' + oh + '</div>') +
      '<div class="answer-panel" style="margin-top:16px"><div class="ap-head"><b>参考答案</b></div>' +
      '<div class="ap-answer">' + answerRich(q) + '</div><div class="ap-src">' + sourceText(q) + '</div>' +
      explainHTML(q) + '</div>' +
      kpChip(q) +
      '<div class="note-box"><label>我的笔记</label><textarea id="detailNote" placeholder="记下易错点……">' + esc(note) + '</textarea></div>' +
      '<div style="display:flex;gap:10px;margin-top:16px">' +
      '<button class="btn wide" id="detailFav">' + (isFav(no) ? '★ 取消收藏' : '☆ 收藏') + '</button>' +
      '<button class="btn primary wide" id="detailPractice">练这道题</button></div>';
    $('#detail').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $('#detailNote').addEventListener('input', function () { store.notes[no] = this.value; save(); });
    $('#detailFav').onclick = function () { toggleFav(no); openDetail(no); };
    $('#detailPractice').onclick = function () {
      closeDetail();
      startSession({ nums: [no], mode: 'practice', label: '单题练习' });
    };
    $$('[data-close-detail]').forEach(function (b) { b.onclick = closeDetail; });
    $$('[data-kp]', $('#detailCard')).forEach(function (b) {
      b.onclick = function () { var id = b.dataset.kp; closeDetail(); openKp(id); };
    });
  }
  function closeDetail() {
    $('#detail').classList.add('hidden');
    if (!S) document.body.style.overflow = '';
  }

  /* ---------------- bindings ---------------- */
  function bindGlobal() {
    $$('#tabbar .tab').forEach(function (t) {
      t.onclick = function () { if (S && !S.done) { exitConfirm(); return; } setView(t.dataset.view); };
    });
    $('#btnDark').onclick = function () {
      store.set.theme = store.set.theme === 'dark' ? 'light' : 'dark'; save(); applyTheme();
      if (currentView() === 'stats') renderStats();
    };
    $('#btnToday').onclick = function () { setView('stats'); };
    $('#btnResumeTop') && ($('#btnResumeTop').onclick = function () { resumeSess(); });
    $('#detail').addEventListener('click', function (e) { if (e.target === $('#detail')) closeDetail(); });
    $('#kpsheet').addEventListener('click', function (e) { if (e.target === $('#kpsheet')) closeKp(); });
    $('#hwsheet').addEventListener('click', function (e) { if (e.target === $('#hwsheet')) closeHw(); });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        if (!$('#kpsheet').classList.contains('hidden')) { closeKp(); return; }
        if (!$('#hwsheet').classList.contains('hidden')) { closeHw(); return; }
        if (!$('#detail').classList.contains('hidden')) { closeDetail(); return; }
        if (!$('#setup').classList.contains('hidden')) { $('#setup').classList.add('hidden'); return; }
        if (S) exitConfirm();
        return;
      }
      if (!S) return;
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (S.done) return;
        if (S.mode === 'recite') { if (!S.revealed) { S.revealed = true; renderSession(); scrollToAnswer(); } else next(); return; }
        else if (S.submitted) next();
        else if (S.sel && S.sel.size) submit();
        else toast('先选一个答案，再按 Enter');
        return;
      }
      if (e.key === 'ArrowLeft') { prev(); return; }
      if (e.key === 'f' || e.key === 'F') { if (!S.done) { toggleFav(cur().no); renderSession(); } return; }
      if (/^[1-9]$/.test(e.key) && S && !S.done && !S.submitted && S.mode === 'practice') {
        var q = cur();
        var idx = +e.key - 1;
        var opts = q.type === '判断题' ? [{ key: '对' }, { key: '错' }] : q.options;
        if (opts[idx]) choose(opts[idx].key);
      }
    });

    var lastY = 0;
    window.addEventListener('scroll', function () {
      var y = window.scrollY;
      $('.topbar').classList.toggle('scrolled', y > 4);
      lastY = y;
    }, { passive: true });
  }

  /* ---------------- init ---------------- */
  function init() {
    applyTheme();
    renderChrome();
    bindGlobal();
    bindSetup();
    bindSession();
    var h = (location.hash || '').replace('#', '');
    var VIEWS = ['home', 'library', 'kp', 'hw', 'wrong', 'fav', 'stats'];
    setView(VIEWS.indexOf(h) >= 0 ? h : 'home');
    window.addEventListener('hashchange', function () {
      var v = (location.hash || '').replace('#', '') || 'home';
      if (VIEWS.indexOf(v) >= 0) setView(v);
    });
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
  }
  document.addEventListener('DOMContentLoaded', init);
})();