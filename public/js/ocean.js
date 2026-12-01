/*
  夜海畫布：從岸邊望出去的海平線。上方是星空與破曉金光，下方是由遠而近變深的海，
  水面一條金色光路從海平線延伸過來；小船沿著光路往外划，在水深之處撒網。
  app.js 透過 Ocean.scene 告訴畫布目前在哪一幕、航行進度、下網經過的秒數。
*/
(function () {
  'use strict';

  var HORIZON = 0.36;   // 海平線在畫面高度的位置（與 app.js、app.css 一致）

  var scene = {
    screen: 'cover',   // cover | sail | fishing | result | closed
    progress: 0,       // 0 ~ 1
    dragging: false,
    fishingT: -1,      // 下網經過秒數；-1 = 不在下網
    boatEl: null
  };

  var stage, canvas, ctx, W = 390, H = 844, dpr = 1, HY = 304;
  var stars = [], glints = [], waves = [], wakes = [], fish = [], sparks = [];
  var colors = null, reduced = false;
  var lastProgress = 0, surge = 0;

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  }

  function readColors() {
    colors = {
      topA: cssVar('--sea-top-shallow', '#082644'), topB: cssVar('--sea-top-deep', '#031122'),
      midA: cssVar('--sea-mid-shallow', '#104370'), midB: cssVar('--sea-mid-deep', '#072447'),
      botA: cssVar('--sea-bottom-shallow', '#1e78b5'), botB: cssVar('--sea-bottom-deep', '#0c3663'),
      gold: cssVar('--gold', '#f4d03f')
    };
  }

  function mix(h1, h2, t) {
    var a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    var r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
    var g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
    var bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  // 固定種子，讓星星與波光每次位置相同、不會閃爍跳動
  function seeded(seed) {
    return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  }

  function resize() {
    var r = stage.getBoundingClientRect();
    W = r.width || 390; H = r.height || 844; HY = H * HORIZON;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var rnd = seeded(11);
    stars.length = 0;
    for (var i = 0; i < 34; i++) {
      stars.push({ x: rnd() * W, y: H * 0.03 + rnd() * (HY - H * 0.09), r: rnd() * 1.1 + 0.4,
        phase: rnd() * 6.28, speed: 0.6 + rnd() * 1.4 });
    }
    // 光路上的波光：z 是離海平線的遠近（0 遠 → 1 近）
    glints.length = 0;
    for (var g = 0; g < 70; g++) {
      var z = Math.pow(rnd(), 0.8);
      glints.push({ z: z, u: (rnd() - 0.5) * 2, len: 0.4 + rnd() * 0.8, phase: rnd() * 6.28, speed: 1.2 + rnd() * 2.2 });
    }
    waves.length = 0;
    for (var w = 0; w < 9; w++) waves.push({ z: w / 9, seed: rnd() * 6.28 });
  }

  function resetFish() {
    fish.length = 0;
    for (var i = 0; i < 14; i++) {
      fish.push({ angle: (Math.PI * 2 * i) / 14 + Math.random() * 0.4, dist: 120 + Math.random() * 110,
        size: 7 + Math.random() * 4, speed: 0.012 + Math.random() * 0.01, wobble: Math.random() * 6.28 });
    }
  }

  // 金色火花：輕輕散開後往下落回水面，不往上噴
  function spark(x, y, n) {
    for (var i = 0; i < n; i++) {
      sparks.push({ x: x + (Math.random() - 0.5) * 50, y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 1.6, vy: -Math.random() * 1.2,
        r: Math.random() * 1.8 + 0.8, a: 0.9, decay: 0.018 + Math.random() * 0.02 });
    }
  }

  function glowFish(x, y, angle, size, alpha) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = alpha;
    var g = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 2.2);
    g.addColorStop(0, 'rgba(255,244,184,.95)'); g.addColorStop(0.5, 'rgba(244,208,63,.42)'); g.addColorStop(1, 'rgba(244,208,63,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, size * 2.2, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#FFF9DF';
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.quadraticCurveTo(0, -size * 0.55, -size * 0.9, 0);
    ctx.quadraticCurveTo(0, size * 0.55, size, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-size * 0.8, 0); ctx.lineTo(-size * 1.45, -size * 0.45); ctx.lineTo(-size * 1.45, size * 0.45);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // 撒網：在水面上張開的圓網，因為是斜看水面，壓扁成橢圓
  function drawNet(cx, cy, r, alpha, spin) {
    if (r < 4) return;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, 0.3); ctx.rotate(spin); ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.save(); ctx.clip();
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, 'rgba(244,208,63,.14)'); g.addColorStop(1, 'rgba(244,208,63,.03)');
    ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(252,243,207,.5)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (var k = -r * 2; k <= r * 2; k += 16) {
      ctx.moveTo(k - r, -r); ctx.lineTo(k + r, r);
      ctx.moveTo(k + r, -r); ctx.lineTo(k - r, r);
    }
    ctx.stroke(); ctx.restore();
    ctx.strokeStyle = 'rgba(244,208,63,.9)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.stroke();
    ctx.fillStyle = colors.gold;
    for (var w = 0; w < 20; w++) {
      var b = (w / 20) * 6.283;
      ctx.beginPath(); ctx.ellipse(Math.cos(b) * r, Math.sin(b) * r, 2.6, 7, 0, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }

  var prevTs = 0;
  var callbacks = { onFlash: null, onReveal: null };
  var flashed = false, revealed = false;

  // 船底吃水線的中心與縮放比例
  function boatAnchor() {
    var br = scene.boatEl.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    return { x: br.left - sr.left + br.width / 2, y: br.top - sr.top + br.height * 0.85, s: Math.max(br.width / 140, 0.2) };
  }

  // 海上的透視：z 由 0（海平線）到 1（腳邊），回傳畫面上的 y
  function seaY(z) { return HY + (H - HY) * Math.pow(z, 2.1); }

  function drawSky(p, sec) {
    var sky = ctx.createLinearGradient(0, 0, 0, HY);
    sky.addColorStop(0, '#020914');
    sky.addColorStop(0.65, mix(colors.topA, colors.topB, p * 0.6));
    sky.addColorStop(1, mix(colors.midA, colors.midB, p * 0.4));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HY + 1);

    stars.forEach(function (s) {
      var tw = reduced ? 0.7 : 0.45 + Math.sin(sec * s.speed + s.phase) * 0.35;
      ctx.fillStyle = 'rgba(252,243,207,' + (tw * (1 - p * 0.35)) + ')';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
    });
  }

  function drawSea(p) {
    var sea = ctx.createLinearGradient(0, HY, 0, H);
    sea.addColorStop(0, mix(colors.botA, colors.botB, p));
    sea.addColorStop(0.35, mix(colors.midA, colors.midB, p));
    sea.addColorStop(1, mix(colors.topA, colors.topB, p));
    ctx.fillStyle = sea; ctx.fillRect(0, HY, W, H - HY);
  }

  // 破曉金光：落在海平線正中，越往深處越亮
  function drawDawn(p, k) {
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = k;
    var dawn = ctx.createRadialGradient(W / 2, HY, 4, W / 2, HY, W * 0.9);
    dawn.addColorStop(0, 'rgba(244,208,63,' + (0.34 + p * 0.26) + ')');
    dawn.addColorStop(0.35, 'rgba(244,208,63,' + (0.1 + p * 0.1) + ')');
    dawn.addColorStop(1, 'rgba(244,208,63,0)');
    ctx.fillStyle = dawn; ctx.fillRect(0, 0, W, H);
    var line = ctx.createLinearGradient(W * 0.1, 0, W * 0.9, 0);
    line.addColorStop(0, 'rgba(252,243,207,0)');
    line.addColorStop(0.5, 'rgba(252,243,207,' + (0.55 + p * 0.35) + ')');
    line.addColorStop(1, 'rgba(252,243,207,0)');
    ctx.fillStyle = line; ctx.fillRect(W * 0.1, HY - 0.75, W * 0.8, 1.5);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // 水面金光路：從海平線往鏡頭展開，上面是一閃一閃的波光
  function drawLightPath(p, sec) {
    ctx.globalCompositeOperation = 'screen';
    var spread = W * 0.62;
    var path = ctx.createLinearGradient(0, HY, 0, H);
    path.addColorStop(0, 'rgba(249,224,118,' + (0.3 + p * 0.15) + ')');
    path.addColorStop(1, 'rgba(244,208,63,0)');
    ctx.fillStyle = path;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 10, HY); ctx.lineTo(W / 2 + 10, HY);
    ctx.lineTo(W / 2 + spread / 2, H); ctx.lineTo(W / 2 - spread / 2, H); ctx.closePath();
    ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1;

    glints.forEach(function (g) {
      var z = (g.z + (reduced ? 0 : sec * 0.012 + surge * 0.04)) % 1;
      var y = seaY(z), half = 10 + spread / 2 * z;
      var x = W / 2 + g.u * half * (0.35 + 0.65 * Math.abs(g.u));
      var a = reduced ? 0.5 : Math.max(0, Math.sin(sec * g.speed + g.phase));
      a *= (0.35 + 0.65 * (1 - Math.abs(g.u))) * (0.55 + p * 0.35);
      if (a < 0.04) return;
      var len = (3 + 26 * z) * g.len;
      ctx.strokeStyle = 'rgba(255,236,160,' + a + ')';
      ctx.lineWidth = 0.8 + z * 1.6;
      ctx.beginPath(); ctx.moveTo(x - len / 2, y); ctx.lineTo(x + len / 2, y); ctx.stroke();
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  // 海浪：遠處細密、近處寬，往鏡頭方向慢慢推過來；划船時推得快一點
  function drawWaves(p, sec, dt) {
    waves.forEach(function (w) {
      if (!reduced) w.z = (w.z + dt * (0.03 + surge * 0.5)) % 1;
      var y0 = seaY(w.z), amp = 1 + w.z * 7;
      ctx.strokeStyle = 'rgba(148,204,240,' + (0.05 + w.z * 0.1) + ')';
      ctx.lineWidth = 0.6 + w.z * 1.4;
      ctx.beginPath();
      for (var x = 0; x <= W; x += 12) {
        var off = Math.sin(x * (0.05 - w.z * 0.035) + sec * 1.2 + w.seed) * amp;
        if (x === 0) ctx.moveTo(x, y0 + off); else ctx.lineTo(x, y0 + off);
      }
      ctx.stroke();
    });
  }

  // 岸邊：左下角一小段暗色岬角，三盞港口燈火，倒影拉長在水面上；只在划船時出現
  function drawShore(alpha, sec) {
    if (alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha;
    var top = H * 0.935;
    ctx.fillStyle = '#020914';
    ctx.beginPath();
    ctx.moveTo(0, top - 6);
    ctx.quadraticCurveTo(W * 0.1, top - 10, W * 0.2, top + 4);
    ctx.quadraticCurveTo(W * 0.25, top + 14, W * 0.27, H);
    ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    [[0.05, -9], [0.11, -8], [0.17, -2]].forEach(function (l, i) {
      var x = W * l[0], y = top + l[1];
      var flick = reduced ? 1 : 0.85 + Math.sin(sec * 2.3 + i * 1.7) * 0.15;
      var g = ctx.createRadialGradient(x, y, 0, x, y, 16);
      g.addColorStop(0, 'rgba(255,214,140,' + 0.5 * flick + ')'); g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 16, 0, 6.283); ctx.fill();
      ctx.fillStyle = 'rgba(255,236,190,' + flick + ')';
      ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 6.283); ctx.fill();
    });
    ctx.restore();
  }

  function tick(ts) {
    if (!prevTs) prevTs = ts;
    var dt = Math.min((ts - prevTs) / 1000, 0.05);
    prevTs = ts;
    var sec = ts * 0.001;
    var onWater = scene.screen === 'sail' || scene.screen === 'fishing';
    var p = onWater ? scene.progress : (scene.screen === 'result' ? 1 : 0);

    // 划得越快，海浪與波光往鏡頭推得越快
    var dp = Math.max(0, scene.progress - lastProgress);
    lastProgress = scene.progress;
    surge += ((dt > 0 ? Math.min(dp / dt, 1) : 0) - surge) * 0.08;

    drawSky(p, sec);
    drawSea(p);
    drawDawn(p, onWater || scene.screen === 'result' ? 1 : 0.55);
    drawLightPath(p, sec);
    drawWaves(p, sec, dt);
    drawShore(onWater ? 0.9 - scene.progress * 0.4 : 0, sec);

    var bc = onWater ? boatAnchor() : { x: W / 2, y: H * 0.52, s: 0.4 };

    // 航跡：從船尾往兩側斜斜散開的 V 字水紋（往鏡頭方向漂）
    if (scene.screen === 'sail' && Math.random() < (scene.dragging || surge > 0.05 ? 0.55 : 0.1)) {
      for (var side = -1; side <= 1; side += 2) {
        wakes.push({ x: bc.x + side * 30 * bc.s, y: bc.y + 1, vx: side * (0.35 + Math.random() * 0.2), vy: 0.28,
          len: 10 * bc.s + 4, a: 0.42 });
      }
    }
    ctx.lineCap = 'round';
    for (var w = wakes.length - 1; w >= 0; w--) {
      var wk = wakes[w];
      wk.x += wk.vx; wk.y += wk.vy; wk.len += 0.12; wk.a -= 0.006;
      if (wk.a <= 0) { wakes.splice(w, 1); continue; }
      ctx.strokeStyle = 'rgba(214,234,248,' + wk.a + ')'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(wk.x - wk.len / 2, wk.y); ctx.lineTo(wk.x + wk.len / 2, wk.y); ctx.stroke();
    }
    ctx.lineCap = 'butt';

    // 魚群：在船四周的水裡發光，越深越亮
    if ((scene.screen === 'sail' && scene.progress > 0.3) || scene.screen === 'fishing') {
      var t = scene.fishingT;
      var alpha = scene.screen === 'fishing' ? 0.95 : Math.min((scene.progress - 0.3) / 0.5, 0.8);
      fish.forEach(function (f) {
        f.wobble += 0.08;
        if (scene.screen === 'fishing' && t > 0.45) { f.dist = Math.max(16, f.dist - 150 * dt); f.angle += f.speed * 2.4; }
        else f.angle += f.speed;
        var fx = bc.x + Math.cos(f.angle) * f.dist * bc.s * 1.6;
        var fy = bc.y + 6 * bc.s + Math.sin(f.angle) * f.dist * bc.s * 0.42;
        var fade = scene.screen === 'fishing' && t > 1.1 ? Math.max(0, 1 - (t - 1.1) / 0.25) : 1;
        var dir = Math.atan2(Math.cos(f.angle) * 0.42, -Math.sin(f.angle) * 1.6);
        glowFish(fx, fy, dir + Math.sin(f.wobble) * 0.2, f.size * (0.55 + bc.s * 0.7), alpha * fade * 0.9);
      });
    }

    // 下網（約 1.6 秒）：撒網 → 魚入網 → 收網 → 一條魚躍出水面 → 金光
    if (scene.screen === 'fishing') {
      var ft = scene.fishingT = scene.fishingT + dt;
      var near = 0.45 + 0.55 * bc.s;                 // 船越遠，網和漣漪越小
      var R = Math.min(W * 0.4, 150) * near, netR;
      if (ft < 0.45) netR = R * (1 - Math.pow(1 - ft / 0.45, 3));
      else if (ft < 1.0) netR = R + Math.sin(ft * 12) * 3;
      else netR = Math.max(10, R - (ft - 1.0) * 320 * near);
      if (!reduced && ft < 0.8) {
        for (var rp = 0; rp < 2; rp++) {
          var rt = (ft - rp * 0.16) / 0.6;
          if (rt <= 0 || rt >= 1) continue;
          var rr = (40 + rt * W * 0.5) * near;
          ctx.strokeStyle = 'rgba(252,243,207,' + (0.7 * (1 - rt)) + ')';
          ctx.lineWidth = 2 * (1 - rt) + 0.6;
          ctx.beginPath(); ctx.ellipse(bc.x, bc.y, rr, rr * 0.22, 0, 0, 6.283); ctx.stroke();
        }
      }
      drawNet(bc.x, bc.y + 4, netR, ft < 1.3 ? 1 : Math.max(0, 1 - (ft - 1.3) / 0.25), ft * 0.3);
      if (ft > 0.45 && ft < 1.0 && Math.random() < 0.5) spark(bc.x, bc.y, 1);
      if (ft >= 1.0) {
        var leap = Math.min((ft - 1.0) / 0.45, 1);
        var hop = 26 + bc.s * 30, span = 90 * (0.6 + bc.s);
        var lx = bc.x + span * (leap - 0.5) + 30, ly = bc.y + 6 - Math.sin(leap * Math.PI) * hop;
        var ang = Math.atan2(-Math.cos(leap * Math.PI) * Math.PI * hop, span);
        glowFish(lx, ly, ang, 11 + Math.sin(leap * Math.PI) * 4, 1);
        if (leap > 0.85 && leap < 1) spark(lx, bc.y, 2);
      }
      if (ft >= 1.3 && !flashed) { flashed = true; if (callbacks.onFlash) callbacks.onFlash(); }
      if (ft >= 1.6 && !revealed) { revealed = true; if (callbacks.onReveal) callbacks.onReveal(); }
    }

    for (var s = sparks.length - 1; s >= 0; s--) {
      var sp = sparks[s];
      sp.vy += 0.06; sp.x += sp.vx; sp.y += sp.vy; sp.a -= sp.decay;
      if (sp.a <= 0) { sparks.splice(s, 1); continue; }
      ctx.globalAlpha = sp.a; ctx.fillStyle = colors.gold;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;

    requestAnimationFrame(tick);
  }

  function startFishing(cb) {
    callbacks = cb || {};
    flashed = false; revealed = false;
    scene.fishingT = 0;
    scene.screen = 'fishing';
  }

  function init(opts) {
    stage = opts.stage; canvas = opts.canvas; scene.boatEl = opts.boat; reduced = !!opts.reduced;
    ctx = canvas.getContext('2d');
    readColors(); resize(); resetFish();
    window.addEventListener('resize', resize);
    requestAnimationFrame(tick);
  }

  window.Ocean = { init: init, scene: scene, resetFish: resetFish, startFishing: startFishing, spark: spark };
})();
