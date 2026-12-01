/*
  前台流程：讀取開關 → 首頁／尚未開放 → 離岸划船 → 下網 → 經文卡
  每次都重新隨機抽，結果不保存；重新整理就回到首頁。
*/
(function () {
  'use strict';

  var STATUS_TIMEOUT_MS = 4000;
  var POLL_MS = 20000;
  var DEEP_AT = 0.97;               // 進度到這裡就算抵達水深之處（幾乎划到海平線）
  var HORIZON = 0.36;               // 海平線在舞台高度的位置（與 ocean.js、app.css 一致）
  var SITE_TITLE = '2026-2027跨年禱告會・進到水深之處';
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    stage: $('stage'), ocean: $('ocean'), dawn: $('dawnFlash'), toast: $('toast'),
    cover: $('screenCover'), sail: $('screenSail'), fishing: $('screenFishing'), result: $('screenResult'), closed: $('screenClosed'),
    start: $('btnStart'),
    stageLabel: $('stageLabel'), fill: $('progressFill'),
    target: $('deepTarget'), surface: $('dragSurface'), boat: $('boat'), halo: $('lanternHalo'),
    oarL: $('oarLeft'), hint: $('sailHint'), hintText: $('hintText'),
    fishingText: $('fishingText'),
    verseText: $('verseText'), verseRef: $('verseRef'),
    save: $('btnSave'), share: $('btnShare'), copy: $('btnCopy'), replay: $('btnReplay'),
    closedMessage: $('closedMessage'),
    modal: $('saveModal'), modalHint: $('saveHint'), modalFrame: $('saveFrame'), external: $('btnExternal'), modalClose: $('btnCloseModal')
  };

  var state = {
    settings: { open: true, closedMessage: '' },
    screen: null,
    verse: null,          // 目前顯示的經文 { id, ref, text }
    progress: 0,
    dragging: false, startY: 0, startProgress: 0, moved: 0,
    reached: false,
    pollTimer: 0
  };

  /* ───────── 資料 ───────── */

  var versesPromise = null;
  function loadVerses() {
    if (!versesPromise) {
      versesPromise = fetch('/config/verses.json')
        .then(function (r) { if (!r.ok) throw new Error('verses ' + r.status); return r.json(); })
        .then(function (d) { return d.verses; })
        .catch(function (e) { versesPromise = null; throw e; });
    }
    return versesPromise;
  }

  // 讀不到開關時一律視為開放（現場卡住的代價比提早抽更大）
  function fetchStatus() {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, STATUS_TIMEOUT_MS);
    return fetch('/api/status', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
      .then(function (s) {
        return { open: s.open !== false, closedMessage: typeof s.closedMessage === 'string' ? s.closedMessage : '' };
      })
      .catch(function () { return { open: true, closedMessage: '' }; })
      .finally(function () { clearTimeout(timer); });
  }

  function randomIndex(n) {
    if (window.crypto && crypto.getRandomValues) {
      var buf = new Uint32Array(1), limit = Math.floor(4294967296 / n) * n;
      do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
      return buf[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  /* 每則經文有自己的小字型檔，只含那幾十個字 */
  var fontCache = {};
  function verseFamily(id) { return 'Deep Verse ' + id; }
  function loadVerseFont(id) {
    if (fontCache[id]) return fontCache[id];
    var p = Promise.resolve();
    if (window.FontFace && document.fonts) {
      var face = new FontFace(verseFamily(id), 'url(/fonts/v/' + String(id).padStart(3, '0') + '.woff2) format("woff2")', { weight: '600' });
      p = face.load().then(function (f) { document.fonts.add(f); }).catch(function () {});
    }
    fontCache[id] = p;
    return p;
  }

  /* ───────── 畫面 ───────── */

  function show(name) {
    state.screen = name;
    Ocean.scene.screen = name;
    [['cover', el.cover], ['sail', el.sail], ['fishing', el.fishing], ['result', el.result], ['closed', el.closed]]
      .forEach(function (p) { p[1].classList.toggle('is-active', p[0] === name); });
    el.boat.classList.toggle('is-visible', name === 'sail' || name === 'fishing');
    if (name === 'sail') el.boat.classList.remove('is-fading');
    if (name !== 'cover') el.cover.classList.remove('is-entering');
    if (name !== 'closed') stopPolling();
  }

  function showClosed() {
    el.closedMessage.textContent = state.settings.closedMessage || '禱告會倒數後開放領受經文，請稍候。';
    show('closed');
    startPolling();
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setTimeout(function () {
      fetchStatus().then(function (s) {
        state.settings = s;
        if (s.open) show('cover');
        else { if (s.closedMessage) el.closedMessage.textContent = s.closedMessage; startPolling(); }
      });
    }, POLL_MS + Math.round((Math.random() - 0.5) * 6000));
  }
  function stopPolling() { clearTimeout(state.pollTimer); state.pollTimer = 0; }

  function renderVerse(v) {
    state.verse = v;
    el.verseText.textContent = v.text;
    el.verseRef.textContent = v.ref;
    var len = v.text.length;
    el.verseText.classList.toggle('is-long', len > 60);
    el.verseText.classList.toggle('is-medium', len > 38 && len <= 60);
    var fam = '"' + verseFamily(v.id) + '", var(--font-serif)';
    el.verseText.style.fontFamily = fam;
    el.verseRef.style.fontFamily = fam;
  }

  function swapCaption(text) {
    if (REDUCED) { el.fishingText.textContent = text; return; }
    el.fishingText.style.opacity = '0';
    setTimeout(function () { el.fishingText.textContent = text; el.fishingText.style.opacity = '1'; }, 180);
  }

  // from：光的起點（相對於舞台的座標），經文卡從這一點展開
  function showResult(v, reveal, from) {
    renderVerse(v);
    el.result.classList.remove('is-revealing');
    show('result');
    if (reveal) {
      var card = el.result.querySelector('.blessing-card');
      var cr = card.getBoundingClientRect(), sr = el.stage.getBoundingClientRect();
      var fx = from ? from.x : sr.width / 2, fy = from ? from.y : cr.top - sr.top;
      card.style.setProperty('--rise-x', Math.round(fx - (cr.left - sr.left)) + 'px');
      card.style.setProperty('--rise-y', Math.round(fy - (cr.top - sr.top)) + 'px');
      void el.result.offsetWidth;
      el.result.classList.add('is-revealing');
    }
    Ocean.scene.progress = 1;
  }

  /* ───────── 划船 ───────── */

  function setProgress(val) {
    state.progress = Math.max(0, Math.min(1, val));
    Ocean.scene.progress = state.progress;
    var pct = Math.round(state.progress * 100);
    placeBoat();
    el.fill.style.width = pct + '%';
    el.stageLabel.textContent = pct < 25 ? '淺灘・預備啟航' : pct < 55 ? '近海・憑信前行' : pct < 82 ? '深海・破浪向前' : '水深之處・預備下網';
  }

  // 小船離岸：鏡頭留在岸邊，船沿著水面金光往外划，越遠越小、越靠近海平線
  // 吃水線在畫面上的位置用緩入緩出移動（起步不會猛衝），大小跟著與海平線的距離縮放
  function boatTop(p) {
    var H = el.stage.clientHeight, e = p * p * (3 - 2 * p);
    return H * HORIZON + H * (0.42 - 0.36 * e);       // 吃水線的位置：從海平線下 42% 一路划到 6%
  }
  // boatTop 的反函數：吃水線在 top 時是多少進度
  function progressAtTop(top) {
    var H = el.stage.clientHeight;
    var e = Math.max(0, Math.min(1, (0.42 - (top - H * HORIZON) / H) / 0.36));
    return 0.5 - Math.sin(Math.asin(1 - 2 * e) / 3);
  }
  function placeBoat() {
    var H = el.stage.clientHeight, top = boatTop(state.progress);
    el.boat.style.top = Math.round(top) + 'px';
    // 越遠越小，但到了海平線附近還保留約三分之一大，看得出是一艘船
    el.boat.style.setProperty('--boat-scale', (0.22 + 0.78 * (top - H * HORIZON) / (H * 0.42)).toFixed(3));
  }
  window.addEventListener('resize', function () { if (state.screen === 'sail' || state.screen === 'fishing') placeBoat(); });

  /*
    划船：
    - 手指拖：小船跟著手指走（手指往上移多少，船在畫面上就往前移多少），放開就停在那裡。
    - 點一下：一槳一槳自動划過去，每槳約 1.1 秒（入水推進、收槳滑行），約 2.2 秒抵達。
  */
  var STROKE_SEC = 1.1;
  var MAX_SPEED = REDUCED ? 1.1 : 0.89;               // 每秒最多前進的進度
  var row = { id: 0, auto: false, target: 0, phase: 0, last: 0 };

  function setOars(deg) { el.oarL.setAttribute('transform', 'rotate(' + deg + ' 36 101)'); }
  function restOars() { el.oarL.removeAttribute('transform'); }

  function rowLoop(ts) {
    if (state.reached || state.screen !== 'sail') { row.id = 0; return; }
    var dt = row.last ? Math.min((ts - row.last) / 1000, 0.05) : 0;
    row.last = ts;
    if (row.auto) {
      row.phase += dt * 6.283 / STROKE_SEC;
      var push = 0.25 + 0.75 * Math.max(0, Math.sin(row.phase));   // 入水推進、收槳滑行
      setProgress(state.progress + MAX_SPEED * push * dt);
      setOars(Math.sin(row.phase) * 18);
    } else {
      // 跟手：很快地貼上手指的位置（只做一點平滑，避免抖動）
      var gap = row.target - state.progress;
      if (Math.abs(gap) > 0.0005) {
        setProgress(state.progress + gap * Math.min(1, dt * 18));
        row.phase += Math.abs(gap) * 9;
        setOars(Math.sin(row.phase) * 18);
      } else if (!state.dragging) { restOars(); row.id = 0; return; }
    }
    if (state.progress >= DEEP_AT) { reachDeep(); row.id = 0; return; }
    row.id = requestAnimationFrame(rowLoop);
  }
  function startRowing() {
    if (!row.id) { row.last = 0; row.id = requestAnimationFrame(rowLoop); }
  }
  function stopRowing() { cancelAnimationFrame(row.id); row.id = 0; row.auto = false; }

  function glide() {
    if (state.reached) return;
    row.auto = true;
    el.hintText.textContent = '划向水深之處⋯';
    startRowing();
  }

  function openSail() {
    stopRowing(); row.target = 0; row.phase = 0;
    state.reached = false; state.dragging = false;
    el.dawn.classList.remove('is-on');
    el.hint.style.opacity = '1';
    el.hintText.textContent = '按住往前划，或點一下海面';
    el.fishingText.textContent = '在水深之處下網⋯';
    el.fishingText.style.opacity = '1';
    Ocean.resetFish();
    Ocean.scene.fishingT = -1;
    setProgress(0);
    show('sail');
  }

  function reachDeep() {
    if (state.reached) return;
    state.reached = true; state.dragging = false; Ocean.scene.dragging = false;
    stopRowing();
    setProgress(1);
    el.hint.style.opacity = '0';

    // 抵達水深之處的那一刻抽出經文；每次都重新抽，不保存
    var pick = loadVerses().then(function (list) {
      var p = list[randomIndex(list.length)];
      return { id: p.id, ref: p.ref, text: p.text };
    });

    pick.then(function (v) {
      loadVerseFont(v.id);
      show('fishing');
      var texts = [[0.45, '恩典豐盛！魚群正游入網中⋯'], [1.05, '領受神為你預備的新年祝福']];
      texts.forEach(function (pair) { setTimeout(function () { if (state.screen === 'fishing') swapCaption(pair[1]); }, pair[0] * 1000); });
      Ocean.startFishing({
        onFlash: function () { el.dawn.classList.add('is-on'); },
        onReveal: function () {
          var stageRect = el.stage.getBoundingClientRect(), b = el.boat.getBoundingClientRect();
          el.boat.classList.add('is-fading');
          showResult(v, true, { x: b.left + b.width / 2 - stageRect.left, y: b.top + b.height / 2 - stageRect.top });
          if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* 不支援 */ } }
          setTimeout(function () { el.dawn.classList.remove('is-on'); }, 260);
        }
      });
    }).catch(function () {
      state.reached = false;
      el.hint.style.opacity = '1';
      setProgress(0.6); row.target = 0.6;
      toast('網路不太穩，請再划一次');
    });
  }

  function dragBegin(y) {
    if (state.screen !== 'sail' || state.reached) return;
    row.auto = false;
    state.dragging = true; Ocean.scene.dragging = true;
    state.startY = y; state.startProgress = state.progress; state.moved = 0;
    state.startTop = boatTop(state.progress);
    row.target = state.progress;
  }
  function dragMove(y) {
    if (!state.dragging || state.reached) return;
    var dy = state.startY - y;
    state.moved = Math.max(state.moved, Math.abs(dy));
    // 小船跟著手指：手指往上移多少，吃水線就往海平線移多少
    row.target = progressAtTop(state.startTop - dy);
    startRowing();
  }
  function dragEnd() {
    if (!state.dragging) return;
    state.dragging = false; Ocean.scene.dragging = false;
    if (state.reached) return;
    if (state.moved < 8) glide();                     // 只是點一下：自動划過去
    else if (state.progress > 0.1) el.hintText.textContent = '繼續往前划，就快到水深之處了';
  }

  [el.surface, el.boat].forEach(function (t) {
    t.addEventListener('touchstart', function (e) { if (e.touches.length) dragBegin(e.touches[0].clientY); }, { passive: true });
    t.addEventListener('touchmove', function (e) { if (e.touches.length) { e.preventDefault(); dragMove(e.touches[0].clientY); } }, { passive: false });
    t.addEventListener('touchend', dragEnd);
    t.addEventListener('touchcancel', dragEnd);
    t.addEventListener('mousedown', function (e) { dragBegin(e.clientY); });
  });
  window.addEventListener('mousemove', function (e) { if (state.dragging) dragMove(e.clientY); });
  window.addEventListener('mouseup', function () { if (state.dragging) dragEnd(); });
  el.target.addEventListener('click', function () { if (state.screen === 'sail' && !state.reached) glide(); });

  /* ───────── 祝福圖卡（1080×1920） ───────── */

  var logoMark = new Image(); logoMark.src = '/assets/logo-mark.png';
  var logoFull = new Image(); logoFull.src = '/assets/logo-full.png';
  function imgReady(img) {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise(function (res) { img.onload = res; img.onerror = res; });
  }

  var NO_LINE_START = '，。、；：！？」』）〉》．,.;:!?)';
  function wrapCJK(c, text, maxW) {
    var lines = [], cur = '';
    Array.from(text).forEach(function (ch) {
      if (c.measureText(cur + ch).width > maxW && cur) {
        if (NO_LINE_START.indexOf(ch) >= 0) {
          var chars = Array.from(cur), last = chars.pop();
          lines.push(chars.join('')); cur = last + ch;
        } else { lines.push(cur); cur = ch; }
      } else cur += ch;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  function buildWallpaper(v) {
    var CW = 1080, CH = 1920;
    var off = document.createElement('canvas'); off.width = CW; off.height = CH;
    var c = off.getContext('2d');
    var serif = '"Deep Serif", "Noto Serif TC", serif';
    var vfont = '"' + verseFamily(v.id) + '", ' + serif;

    return Promise.all([loadVerseFont(v.id), imgReady(logoMark), imgReady(logoFull),
      document.fonts ? document.fonts.load('900 40px "Deep Serif"') : null]).then(function () {
      // 背景：夜海漸層、破曉光、氣泡、海浪（固定種子，每次相同）
      var bg = c.createLinearGradient(0, 0, 0, CH);
      bg.addColorStop(0, '#04152b'); bg.addColorStop(0.52, '#0a2d52'); bg.addColorStop(1, '#15578a');
      c.fillStyle = bg; c.fillRect(0, 0, CW, CH);
      var halo = c.createRadialGradient(CW / 2, CH * 0.5, 30, CW / 2, CH * 0.5, 640);
      halo.addColorStop(0, 'rgba(244,208,63,0.16)'); halo.addColorStop(1, 'rgba(244,208,63,0)');
      c.fillStyle = halo; c.fillRect(0, 0, CW, CH);
      var seed = 7;
      var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (var i = 0; i < 46; i++) {
        c.strokeStyle = 'rgba(185,224,248,' + (0.15 + rnd() * 0.25) + ')'; c.lineWidth = 1.5;
        c.beginPath(); c.arc(110 + rnd() * (CW - 220), 140 + rnd() * (CH - 280), rnd() * 4 + 1.5, 0, 6.283); c.stroke();
      }
      for (var w = 0; w < 4; w++) {
        c.strokeStyle = 'rgba(148,204,240,' + (0.14 - w * 0.025) + ')'; c.lineWidth = 3;
        c.beginPath();
        for (var x = 0; x <= CW; x += 20) { var y = 1700 + w * 38 + Math.sin(x * 0.008 + w) * 16; if (x === 0) c.moveTo(x, y); else c.lineTo(x, y); }
        c.stroke();
      }

      // 金色雙框
      c.strokeStyle = 'rgba(244,208,63,0.6)'; c.lineWidth = 3; roundRect(c, 72, 96, CW - 144, CH - 192, 40); c.stroke();
      c.strokeStyle = 'rgba(244,208,63,0.26)'; c.lineWidth = 1.5; roundRect(c, 94, 118, CW - 188, CH - 236, 30); c.stroke();

      // 教會 logo
      var lw = 420, lh = Math.round(lw * (logoFull.naturalHeight || 189) / (logoFull.naturalWidth || 720));
      c.fillStyle = '#ffffff'; roundRect(c, CW / 2 - lw / 2 - 30, 180, lw + 60, lh + 36, 22); c.fill();
      if (logoFull.naturalWidth) c.drawImage(logoFull, CW / 2 - lw / 2, 198, lw, lh);

      // 標題
      c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.fillStyle = '#F4D03F'; c.font = '600 36px ' + serif;
      c.fillText('2026-2027跨年禱告會', CW / 2, 400);
      c.fillStyle = '#FFFDF7'; c.font = '900 80px ' + serif;
      c.fillText('進到水深之處', CW / 2, 500);
      c.strokeStyle = 'rgba(244,208,63,0.6)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(CW / 2 - 150, 552); c.lineTo(CW / 2 + 150, 552); c.stroke();
      c.fillStyle = 'rgba(244,208,63,0.75)'; c.font = '600 22px ' + serif; c.fillText('❖', CW / 2, 560);

      // 經文
      var len = v.text.length;
      var fs = len > 60 ? 48 : (len > 38 ? 54 : 62);
      var lhgt = Math.round(fs * 1.75);
      c.font = '600 ' + fs + 'px ' + vfont;
      var lines = wrapCJK(c, v.text, CW - 280);
      // 平均每行長度，避免最後一行只剩一兩個字
      if (lines.length > 1) {
        var even = c.measureText(v.text).width / lines.length * 1.06 + fs;
        var balanced = wrapCJK(c, v.text, Math.min(CW - 280, even));
        if (balanced.length === lines.length) lines = balanced;
      }
      var blockH = (lines.length - 1) * lhgt;
      var centerY = 930;
      var yy = centerY - blockH / 2 + fs * 0.35;
      c.fillStyle = '#FFFDF7';
      lines.forEach(function (line) { c.fillText(line, CW / 2, yy); yy += lhgt; });

      // 出處
      var refY = Math.min(centerY + blockH / 2 + 120, 1380);
      c.font = '600 38px ' + vfont;
      var refW = c.measureText(v.ref).width + 90;
      c.fillStyle = 'rgba(244,208,63,0.16)'; c.strokeStyle = 'rgba(244,208,63,0.65)'; c.lineWidth = 2.5;
      roundRect(c, CW / 2 - refW / 2, refY - 38, refW, 76, 38); c.fill(); c.stroke();
      c.fillStyle = '#F4D03F'; c.fillText(v.ref, CW / 2, refY + 13);

      // 底部：標誌與祝福
      var badgeY = 1530;
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(CW / 2, badgeY, 44, 0, 6.283); c.fill();
      if (logoMark.naturalWidth) c.drawImage(logoMark, CW / 2 - 34, badgeY - 34, 68, 68);
      c.fillStyle = 'rgba(255,253,247,0.92)'; c.font = '600 36px ' + serif;
      c.fillText('願神在 2027 新的一年賜福與你', CW / 2, 1628);
      c.fillStyle = 'rgba(244,208,63,0.8)'; c.font = '600 28px ' + serif;
      c.fillText('「把船開到水深之處，下網打魚。」路加福音 5:4', CW / 2, 1690);

      return new Promise(function (res, rej) { off.toBlob(function (b) { b ? res(b) : rej(new Error('toBlob')); }, 'image/png'); });
    });
  }

  var wallCache = null;
  function wallpaperBlob() {
    var v = state.verse;
    if (wallCache && wallCache.id === v.id) return wallCache.p;
    var p = buildWallpaper(v);
    wallCache = { id: v.id, p: p };
    p.catch(function () { wallCache = null; });
    return p;
  }

  function fileName() { return '進到水深之處_' + state.verse.ref.replace(/\s+/g, '') + '.png'; }
  var inApp = /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(navigator.userAgent);
  var inLine = /Line\//i.test(navigator.userAgent);

  // 從 LINE 跳到外部瀏覽器時帶上這一則經文，外部瀏覽器直接顯示同一則，方便下載圖卡
  function externalUrl() {
    return location.origin + '/?openExternalBrowser=1&v=' + state.verse.id;
  }

  function blobToDataUrl(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
  }

  function onSave() {
    if (!state.verse) return;
    el.save.disabled = true;
    var saveLabel = el.save.lastChild.textContent;
    el.save.lastChild.textContent = ' 產生圖卡中⋯';
    wallpaperBlob().then(function (blob) {
      var url = URL.createObjectURL(blob);
      // App 內建瀏覽器長按 blob 圖片常常存不了，改用 data URL
      return (inApp ? blobToDataUrl(blob) : Promise.resolve(url)).then(function (src) { return { url: url, src: src }; });
    }).then(function (r) {
      var url = r.url;
      var img = new Image();
      img.className = 'save-img'; img.alt = '你的新年祝福經文圖卡'; img.src = r.src;
      el.modalFrame.replaceChildren(img);
      el.external.hidden = !inApp;
      if (inApp) el.external.href = externalUrl();
      el.modal.hidden = false;
      el.modalClose.focus();
      el.modalHint.innerHTML = inApp
        ? '請「長按下方圖片」儲存到相簿<br>存不了的話，請按下方按鈕改用瀏覽器開啟'
        : '祝福圖卡已下載！<br>手機上也可以「長按下方圖片」儲存到相簿';
      if (!inApp) {
        var a = document.createElement('a');
        a.href = url; a.download = fileName();
        document.body.appendChild(a); a.click(); a.remove();
      }
    }).catch(function () { toast('圖卡產生失敗，請直接截圖保存'); })
      .finally(function () { el.save.disabled = false; el.save.lastChild.textContent = saveLabel; });
  }
  function closeModal() { el.modal.hidden = true; el.save.focus(); }

  function verseMessage() {
    var v = state.verse;
    return '【' + SITE_TITLE + '】\n「' + v.text + '」\n— ' + v.ref + '\n\n願神在 2027 新的一年賜福與你！';
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    return legacyCopy(text);
  }
  function legacyCopy(text) {
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove(); ok ? res() : rej(new Error('copy'));
    });
  }

  function onCopy() {
    if (!state.verse) return;
    copyText(verseMessage()).then(function () { toast('已複製經文，可以貼上分享！'); })
      .catch(function () { toast('無法自動複製，請長按經文選取'); });
  }

  function onShare() {
    if (!state.verse) return;
    var text = verseMessage();
    // LINE 內建瀏覽器沒有系統分享，直接打開 LINE 的分享選單
    if (inLine) {
      location.href = 'https://line.me/R/share?text=' + encodeURIComponent(text + '\n' + location.origin);
      return;
    }
    if (!navigator.share) { onCopy(); return; }
    el.share.disabled = true;
    wallpaperBlob().then(function (blob) {
      var file = new File([blob], fileName(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], text: text });
      return navigator.share({ title: SITE_TITLE, text: text, url: location.origin });
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return;
      return navigator.share({ title: SITE_TITLE, text: text, url: location.origin })
        .catch(function (e2) { if (e2 && e2.name !== 'AbortError') onCopy(); });
    }).finally(function () { el.share.disabled = false; });
  }

  var toastTimer = 0;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('is-shown'); }, 2400);
  }

  /* ───────── 啟動 ───────── */

  function boot() {
    Ocean.init({ stage: el.stage, canvas: el.ocean, boat: el.boat, reduced: REDUCED });
    loadVerses().catch(function () {});

    fetchStatus().then(function (s) {
      state.settings = s;
      var params = new URLSearchParams(location.search);
      var passed = parseInt(params.get('v'), 10);
      if (params.has('v') || params.has('openExternalBrowser')) history.replaceState(null, '', '/');
      var openCover = function () {
        if (!s.open) { showClosed(); return; }
        if (!REDUCED) el.cover.classList.add('is-entering');
        show('cover');
      };
      if (passed > 0) {
        // 從 LINE 帶過來的經文：直接顯示同一則，讓使用者在外部瀏覽器下載圖卡
        loadVerses().then(function (list) {
          var hit = list.filter(function (x) { return x.id === passed; })[0];
          if (!hit) { openCover(); return; }
          var v = { id: hit.id, ref: hit.ref, text: hit.text };
          var ready = loadVerseFont(v.id);
          Promise.race([ready, new Promise(function (r) { setTimeout(r, 1200); })]).then(function () { showResult(v, true); });
        }).catch(openCover);
        return;
      }
      openCover();
    });

    el.start.addEventListener('click', openSail);
    el.replay.addEventListener('click', openSail);
    el.save.addEventListener('click', onSave);
    el.copy.addEventListener('click', onCopy);
    el.share.addEventListener('click', onShare);
    el.modalClose.addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !el.modal.hidden) closeModal(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
