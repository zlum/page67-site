/*
 * Page67's sand on the website: a band of falling sand along the bottom of the window that visitors dig away
 * with the mouse or a finger. A big "67" made of sand appears at the top middle of the window on load, hangs, and
 * falls into the bank; each section's number does the same once when it is scrolled into view. The canvas covers
 * the whole window (it never takes pointer events), so a number can fall all the way down.
 *
 * A cut-down port of the app's SandWorld rules (page67 repo: app/.../sand/SandWorld.kt, docs/PLAN-site-sand.md):
 * one byte per cell, 0 = air, 1..6 = ordinary colours, 7 = dark fleck, 8 = quartz fleck, bit 0x80 = frozen
 * (held in the air). A grain falls straight down, else one cell diagonally down. Nothing is drawn or stepped
 * once the sand is still: the frame loop stops until something wakes it (a dig, a drop, a resize).
 *
 * No library and no build step; the page's markup and CSS are in src/template.html.
 */
(function () {
  "use strict";

  var CONFIG = {
    cell: 1.5,                  // CSS px per grain, as the app's 1.5 dp; rounded to whole device pixels (cellSize())
    fillMin: 0.48,              // the first bank's height, as a share of the band (--sand-h), lowest ...
    fillMax: 0.74,              // ... and highest along its waves
    stepsPerSecond: 280,        // steps per second: the app's top speed of 420 dp/s, one cell per step at 1.5 px cells
    maxStepsPerFrame: 8,
    // Grain speeds as SandWorld's, in 1/SPEED_MAX of a cell per step (SandEngine.newWorld at 280 steps/s):
    startSpeed: 585,            // a released number's grains start at 60 dp/s ...
    acceleration: 70,           // ... and gain 2000 dp/s², up to one cell per step
    surfaceSpeed: 585,          // a dug or slid grain at the surface starts at 60 dp/s ...
    collapseSpeed: 4096,        // ... one under surfaceLayers grains or more at top speed (collapseSpeedDp)
    surfaceLayers: 10,
    startJitter: 0.6,           // a released or surface grain waits a random part of its first move, up to this share
    edgeDropChance: 0.05,       // a grain on the edge of a moving stream sometimes moves one cell more
    brushPx: 22,                // brush radius for the mouse ...
    touchBrushPx: 30,           // ... and for a finger (the app: 42 dp)
    brushHardness: 0.74,        // share of the radius cleared for sure; the rim is cleared at random (ragged edge)
    particleChance: 0.3,        // share of dug grains that fly off
    particleLifeMs: 450,
    particleSpeed: [60, 240],   // px/s, random direction
    particleLift: 140,          // px/s upwards on top
    particleGravity: 1800,      // px/s²
    maxParticles: 1500,
    holdMs: 700,                // a dropped number hangs this long before it falls (the app's numberHoldMillis)
    firstDropMs: 900,           // the "67" appears this long after the page is shown
    dropGapMs: 2600,            // at least this long between two numbers (one has fallen before the next appears)
    numberPx: 288,              // height of a dropped number's font, wide screens ...
    numberPxNarrow: 216,        // ... and narrow ones (<= 760 px, as in the page's CSS)
    numberMaxWidth: 0.8,        // a number is at most this share of the window wide (the app's numberMaxWidthFraction)
    numberCenter: 0.17,         // its middle hangs this far down the window (the app's numberCenterFraction)
    hintDelayMs: 2600,          // the "Drag to dig" hint shows this long after load ...
    hintMs: 9000,               // ... for this long, unless the visitor digs first
    numberFont: 'Roboto, "Helvetica Neue", Arial, sans-serif', // the app's Typeface SANS_SERIF bold (Roboto)
    // The app's sand on the Paper theme in its New look: SandColors.Default + SandLook.New + SandShading
    palette: [0xE2C48A, 0xD9B87A, 0xCFAE6E, 0xE8CF9C, 0xC9A463, 0xDDBF85],
    rim: 0x30705028,            // ARGB shadow in air under sand; half its alpha beside sand
    darkest: 0.72,              // brightness of the darkest level ...
    lightest: 1.22,             // ... and of the lightest (lit crests)
    depthFine: [36, 33, 29, 25, 21, 18, 15, 13, 12], // fine level by the sand right above, 0..8 grains, then flat
    shadowTint: 0x6B5E6E,       // levels below neutral lean towards cool umber (hue only) ...
    shadowStrength: 0.25,
    highlightTint: 0xFFF1CC,    // ... levels above it brighten towards warm straw
    glintColor: 0xFFF4D6,       // a sparkling grain is mixed this far towards a warm near-white
    glintMix: 0.4,
    fleckShare: 0.02,           // dark mineral flecks: the darkest grain colour mixed towards fleckTarget
    fleckTarget: 0x3A332E,
    fleckMix: 0.55,
    quartzShare: 0.005,         // bright quartz flecks: the lightest grain colour mixed towards quartzTarget
    quartzTarget: 0xF4F6F8,
    quartzMix: 0.8,
    motionMax: 120,             // shimmer energy (SandWorld's MOTION_MAX): a grain gains motionGain per move ...
    motionGain: 4,
    motionDecay: 10,            // ... and loses this per render, so it fades out after the grain stops
    shimmerBoostFine: 6,        // fine levels a grain at full energy brightens (1.5 levels)
    sparkleChance: 0.18,        // share of grains at full energy that sparkle in a frame ...
    sparkleBoostFine: 8,        // ... brightening this much more, with the glint colour
    streakCells: 4,             // a grain falling at top speed trails a fading streak this long (6 dp), shorter when slower ...
    streakOpacity: 0.45,        // ... this opaque right above it
  };

  // Grains of whole device pixels, so they all look the same size: 1.5 CSS px is 2.25 device px at 150 %
  function cellSize() {
    var dpr = window.devicePixelRatio || 1;
    return Math.max(1, Math.round(CONFIG.cell * dpr)) / dpr;
  }
  CONFIG.cell = cellSize();

  var FROZEN = 0x80;
  var SPEED_MAX = 4096;
  var KEY_OFF = "page67-sand";
  var KEY_DUG = "page67-sand-dug";

  var root = document.documentElement;
  var box = document.querySelector(".sand-box");
  var toggle = document.querySelector(".sand-toggle");
  if (!box || !toggle) return;
  var canvas = box.querySelector("canvas");
  var hint = box.querySelector(".sand-hint");
  var brush = document.querySelector(".sand-brush");
  var ctx = canvas.getContext("2d");
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) root.classList.add("sand-static");

  // ---- Colours: SandShading's table, every variant at every fine level, packed for a Uint32 view of ImageData

  var LEVELS = 12, NEUTRAL = 6, SUB = 4, FINE = (LEVELS - 1) * SUB + 1, DEPTH_MAX = 8;
  var littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  function pack(r, g, b, a) {
    return littleEndian ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }
  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
  function rgbOf(c) { return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; }
  function luma(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  function mix(a, b, t) { // SandColors.mixArgb on RGB
    var x = rgbOf(a), y = rgbOf(b), out = 0;
    for (var k = 0; k < 3; k++) out = (out << 8) | clamp255(Math.trunc(x[k] + (y[k] - x[k]) * t));
    return out;
  }
  function withLuma(r, g, b, target) { // shifted evenly on all channels to the target luma
    var shift = target - luma(r, g, b);
    return [clamp255(Math.round(r + shift)), clamp255(Math.round(g + shift)), clamp255(Math.round(b + shift))];
  }
  // SandShading.scale: a colour at brightness f, with the look's shadow and highlight tints
  function scale(c, f, neutral) {
    var v = rgbOf(c), darkest = CONFIG.darkest;
    function ch(x, target) { return clamp255(Math.trunc(f <= 1 ? x * f : x + (target - x) * (f - 1) * 1.6)); }
    var r = ch(v[0], 255), g = ch(v[1], 255), b = ch(v[2], 255);
    if (f < neutral && CONFIG.shadowStrength > 0) {
      var t = Math.min(1, Math.max(0, CONFIG.shadowStrength * (neutral - f) / (neutral - darkest)));
      var s = rgbOf(CONFIG.shadowTint);
      return withLuma(r + (s[0] - r) * t, g + (s[1] - g) * t, b + (s[2] - b) * t, luma(r, g, b));
    }
    if (f > 1) {
      var h = rgbOf(CONFIG.highlightTint);
      return withLuma(ch(v[0], h[0]), ch(v[1], h[1]), ch(v[2], h[2]), luma(r, g, b));
    }
    return [r, g, b];
  }
  function byLuma(a, b) { var x = rgbOf(a), y = rgbOf(b); return luma(x[0], x[1], x[2]) - luma(y[0], y[1], y[2]); }
  var sorted = CONFIG.palette.slice().sort(byLuma);
  var base = CONFIG.palette.concat([
    mix(sorted[0], CONFIG.fleckTarget, CONFIG.fleckMix),                    // 7: dark fleck
    mix(sorted[sorted.length - 1], CONFIG.quartzTarget, CONFIG.quartzMix),  // 8: quartz
  ]);
  var colors = new Uint32Array((base.length + 1) * FINE);
  var glints = new Uint32Array((base.length + 1) * FINE);
  var neutralF = CONFIG.darkest + (CONFIG.lightest - CONFIG.darkest) * (NEUTRAL * SUB) / (FINE - 1);
  for (var v = 1; v <= base.length; v++) {
    for (var fine = 0; fine < FINE; fine++) {
      var rgb = scale(base[v - 1], CONFIG.darkest + (CONFIG.lightest - CONFIG.darkest) * fine / (FINE - 1), neutralF);
      colors[v * FINE + fine] = pack(rgb[0], rgb[1], rgb[2], 255);
      var gl = rgbOf(mix((rgb[0] << 16) | (rgb[1] << 8) | rgb[2], CONFIG.glintColor, CONFIG.glintMix));
      glints[v * FINE + fine] = pack(gl[0], gl[1], gl[2], 255);
    }
  }
  function colorFine(v, fine) { return colors[v * FINE + (fine < 0 ? 0 : fine >= FINE ? FINE - 1 : fine)]; }
  var rimRgb = rgbOf(CONFIG.rim), rimAlpha = CONFIG.rim >>> 24;
  var rimColor = pack(rimRgb[0], rimRgb[1], rimRgb[2], rimAlpha);
  var sideRimColor = pack(rimRgb[0], rimRgb[1], rimRgb[2], rimAlpha >> 1);
  // A streak's colour: the grain's own at fading alpha, by grain variant, distance (1..streakCells) and energy
  var streakAlpha = Math.round(CONFIG.streakOpacity * 255);

  function randomGrain() {
    var r = Math.random();
    if (r < CONFIG.fleckShare) return 7;
    if (r < CONFIG.fleckShare + CONFIG.quartzShare) return 8;
    return 1 + Math.floor(Math.random() * 6);
  }

  // ---- The world

  var W = 0, H = 0, capCells = 0;
  var grid = null, energy = null;
  var speed = null, travel = null; // per cell: a moving grain's speed and the part of a cell it has travelled
  var top = null;          // per column: row of the highest loose grain, H when none (for the "is this sand?" test)
  var bankTop = null;      // per column: top row of the unbroken sand standing on the bottom, H when none
  var rowCount = null;     // grains per row, so steps and renders skip the empty air above the bank
  var drawnFrom = 0;       // first row the last render drew
  var image = null, pixels = null;
  var particles = [];
  var active = false;      // the last step moved something
  var dirty = false;       // the picture must be redrawn
  var shimmering = 0;      // grains still shimmering after the last render
  var raf = 0, lastTime = 0, stepDebt = 0, stepCount = 0;
  var started = false, running = false;

  function measure() {
    var probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;height:var(--sand-h)";
    box.appendChild(probe);
    var cap = probe.offsetHeight;
    box.removeChild(probe);
    return { width: box.clientWidth, height: box.clientHeight, cap: cap };
  }

  // Builds the grid for the window's size. On a resize every grain keeps its place on the screen, measured from the
  // bottom left (the bank stands on the bottom edge), also when the zoom changes the cell size. Columns that leave
  // on the right are gone; new ones on the right continue the bank at the height of the old right edge. A hanging
  // number keeps hanging.
  function build() {
    var oldCell = CONFIG.cell, cell = cellSize();
    CONFIG.cell = cell;
    var m = measure();
    var nw = Math.max(1, Math.ceil(m.width / cell));
    var nh = Math.max(1, Math.ceil(m.height / cell));
    capCells = Math.round(m.cap / cell);
    if (grid && cell === oldCell && nw === W && nh === H) return;
    var ng = new Uint8Array(nw * nh);
    var ns = new Uint16Array(nw * nh), nt = new Uint16Array(nw * nh), ne = new Uint8Array(nw * nh);
    if (!grid) {
      fill(ng, nw, nh);
    } else {
      var edge = 0; // height of the old right edge's bank, in CSS px
      for (var ey = H - 1; ey >= 0 && grid[ey * W + W - 1] !== 0; ey--) edge += oldCell;
      for (var x = 0; x < nw; x++) {
        var ox = Math.floor((x + 0.5) * cell / oldCell);
        if (ox >= W) {
          var hh = Math.min(nh, Math.max(0, Math.round(edge / cell + (Math.random() - 0.5) * 2)));
          for (var y = nh - hh; y < nh; y++) ng[y * nw + x] = randomGrain();
          continue;
        }
        for (var ny = nh - 1; ny >= 0; ny--) {
          var oy = H - 1 - Math.floor((nh - 1 - ny + 0.5) * cell / oldCell);
          if (oy < 0) break;
          var o = oy * W + ox, n = ny * nw + x;
          ng[n] = grid[o];
          if (cell === oldCell) { ns[n] = speed[o]; nt[n] = travel[o]; ne[n] = energy[o]; }
        }
      }
    }
    W = nw; H = nh; grid = ng; speed = ns; travel = nt; energy = ne;
    rowCount = new Int32Array(H);
    for (var i = 0; i < grid.length; i++) if (grid[i] !== 0) rowCount[(i / W) | 0]++;
    drawnFrom = 0;
    top = new Int32Array(W).fill(H);
    bankTop = new Int32Array(W).fill(H);
    canvas.width = W; canvas.height = H;
    canvas.style.width = W * cell + "px";
    canvas.style.height = H * cell + "px";
    image = ctx.createImageData(W, H);
    pixels = new Uint32Array(image.data.buffer);
    wake();
  }

  // The first bank: uneven, a few long waves
  function fill(g, w, h) {
    var waves = [];
    for (var i = 0; i < 3; i++) waves.push([Math.random() * Math.PI * 2, (i + 1) * (0.6 + Math.random() * 0.8)]);
    for (var x = 0; x < w; x++) {
      var s = 0;
      for (var j = 0; j < waves.length; j++) s += Math.sin(waves[j][0] + x / w * Math.PI * 2 * waves[j][1]) / (j + 1);
      var share = CONFIG.fillMin + (CONFIG.fillMax - CONFIG.fillMin) * (0.5 + s / 3.6);
      var hh = Math.min(h, Math.round(capCells * share));
      for (var y = h - hh; y < h; y++) g[y * w + x] = randomGrain();
    }
  }

  // One step of SandWorld's rules, bottom-up, so a grain moves at most once. A grain falls straight down, or
  // diagonally when the cell below is taken and one below-left or below-right is free. It gathers speed and moves only
  // once a whole cell of travel is gathered. Blocked by a grain that is still falling, it keeps its speed and waits;
  // on still sand it comes to rest. A grain on the edge of a stream sometimes moves one cell more.
  function step() {
    var moved = false, frame = stepCount++;
    var MAX = SPEED_MAX, layers = CONFIG.surfaceLayers;
    for (var y = H - 2; y >= 0; y--) {
      if (rowCount[y] === 0) continue;
      var leftToRight = ((y + frame) & 1) === 0;
      var row = y * W;
      for (var k = 0; k < W; k++) {
        var x = leftToRight ? k : W - 1 - k;
        var i = row + x, c = grid[i];
        if (c === 0 || (c & FROZEN)) continue;
        var below = i + W, dir;
        if (grid[below] === 0) {
          dir = 0;
        } else {
          var left = x > 0 && grid[below - 1] === 0, right = x < W - 1 && grid[below + 1] === 0;
          if (left && right) dir = Math.random() < 0.5 ? 1 : -1;
          else if (left) dir = -1;
          else if (right) dir = 1;
          else {
            if (speed[i] !== 0) {
              if (speed[below] !== 0) { moved = true; continue; } // behind a falling grain: wait
              speed[i] = 0; travel[i] = 0;                          // on still sand: rest
            }
            continue;
          }
        }
        var sp = speed[i], tr = travel[i];
        if (sp === 0) {
          var d = 0;
          for (var above = i - W; d < layers && above >= 0 && grid[above] !== 0; above -= W) d++;
          if (d >= layers) sp = CONFIG.collapseSpeed;
          else {
            // Near the top: a surface grain eases into motion (deeper ones less), so slopes trickle for a while
            sp = CONFIG.surfaceSpeed + ((CONFIG.collapseSpeed - CONFIG.surfaceSpeed) * d / layers | 0);
            tr = Math.random() * CONFIG.startJitter * MAX | 0;
          }
        } else {
          sp = Math.min(MAX, sp + CONFIG.acceleration);
        }
        tr += sp;
        moved = true;
        if (tr < MAX) { speed[i] = sp; travel[i] = tr; continue; }
        tr -= MAX;
        var dest = below + dir, gain = CONFIG.motionGain;
        if (y + 2 < H && Math.random() < CONFIG.edgeDropChance &&
            ((x > 0 && grid[i - 1] === 0) || (x < W - 1 && grid[i + 1] === 0) || (y > 0 && grid[i - W] === 0))) {
          var under = dest + W, nx = x + dir;
          if (grid[under] === 0) { dest = under; gain *= 2; }
          else if (dir !== 0 && nx + dir >= 0 && nx + dir < W && grid[under + dir] === 0) { dest = under + dir; gain *= 2; }
        }
        grid[dest] = c; grid[i] = 0;
        var e = energy[i] + gain;
        energy[dest] = e > CONFIG.motionMax ? CONFIG.motionMax : e;
        energy[i] = 0;
        var landed = dest >= (H - 1) * W; // the bottom row never moves
        speed[dest] = landed ? 0 : sp; travel[dest] = landed ? 0 : tr;
        speed[i] = 0; travel[i] = 0;
        rowCount[y]--; rowCount[(dest / W) | 0]++;
      }
    }
    return moved;
  }

  function render() {
    // Rows above the highest grain and flying grain are air: neither cleared nor drawn, unless the last frame drew there
    var from = 0;
    while (from < H && rowCount[from] === 0) from++;
    for (var k = 0; k < particles.length; k++) {
      var py = Math.floor(particles[k].y / CONFIG.cell);
      if (py < from) from = Math.max(0, py);
    }
    from = Math.max(0, from - 1 - CONFIG.streakCells); // the rim and a falling grain's streak above the highest grain
    var clearFrom = Math.min(from, drawnFrom);
    pixels.fill(0, clearFrom * W);
    shimmering = 0;
    var depthFine = CONFIG.depthFine, boost = CONFIG.shimmerBoostFine, MAXE = CONFIG.motionMax;
    var S = CONFIG.streakCells, decay = CONFIG.motionDecay;
    for (var x = 0; x < W; x++) {
      var depth = -1, run = from;
      top[x] = H;
      for (var y = from; y < H; y++) {
        var i = y * W + x, c = grid[i];
        if (c === 0) {
          depth = -1;
          // SandWorld.render: a shadow under sand, a fainter one beside it
          if (y > 0 && grid[i - W] !== 0) pixels[i] = rimColor;
          else if ((x > 0 && grid[i - 1] !== 0) || (x < W - 1 && grid[i + 1] !== 0)) pixels[i] = sideRimColor;
          continue;
        }
        if (!(c & FROZEN) && top[x] === H) top[x] = y;
        if (depth < 0) run = y;
        depth++;
        var d = depth < DEPTH_MAX ? depth : DEPTH_MAX;
        var f = depthFine[d];
        if (d > 0 && x > 0 && y > 0 && grid[i - W - 1] === 0) f += SUB;  // lit from the upper left
        if (x < W - 1 && grid[i + 1] === 0) f -= SUB;                     // shaded on the right
        var v = c & 15, e = energy[i], glint = false;
        if (e) {
          f += Math.round(e * boost / MAXE);
          if (Math.random() * MAXE < CONFIG.sparkleChance * e) { f += CONFIG.sparkleBoostFine; glint = true; }
          energy[i] = e > decay ? e - decay : 0; shimmering++;
        }
        // A falling grain trails a streak of its colour in the air above it, fading upwards, shorter when slower
        if (depth === 0 && speed[i] !== 0) {
          var len = Math.round(S * speed[i] / SPEED_MAX);
          if (len > 0) {
            var rgbS = colors[v * FINE + depthFine[0]];
            for (var k = 1; k <= len && y - k >= 0 && grid[i - k * W] === 0; k++) {
              var a = Math.round(streakAlpha * (len - k + 1) / len);
              var j = i - k * W;
              if (a > (pixels[j] >>> 24 & 255) || !littleEndian) {
                pixels[j] = littleEndian ? ((rgbS & 0x00FFFFFF) | (a << 24)) >>> 0 : ((rgbS & 0xFFFFFF00) | a) >>> 0;
              }
            }
          }
        }
        f = f < 0 ? 0 : f >= FINE ? FINE - 1 : f;
        pixels[i] = glint ? glints[v * FINE + f] : colors[v * FINE + f];
      }
      bankTop[x] = depth >= 0 ? run : H;
    }
    drawParticles();
    ctx.putImageData(image, 0, 0, 0, clearFrom, W, H - clearFrom);
    drawnFrom = from;
    dirty = false;
  }

  // ---- Flying grains (screen px inside the canvas, drawn as single cells over the sand)

  function spawnParticle(x, y, c) {
    if (particles.length >= CONFIG.maxParticles) return;
    var a = Math.random() * Math.PI * 2;
    var sp = CONFIG.particleSpeed[0] + Math.random() * (CONFIG.particleSpeed[1] - CONFIG.particleSpeed[0]);
    particles.push({
      x: (x + 0.5) * CONFIG.cell, y: (y + 0.5) * CONFIG.cell,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - CONFIG.particleLift,
      life: CONFIG.particleLifeMs, color: colorFine(c & 15, CONFIG.depthFine[0]),
    });
  }

  function moveParticles(dt) {
    var s = dt / 1000, n = 0;
    for (var k = 0; k < particles.length; k++) {
      var p = particles[k];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy += CONFIG.particleGravity * s;
      p.x += p.vx * s; p.y += p.vy * s;
      particles[n++] = p;
    }
    particles.length = n;
  }

  function drawParticles() {
    for (var k = 0; k < particles.length; k++) {
      var p = particles[k];
      var x = Math.floor(p.x / CONFIG.cell), y = Math.floor(p.y / CONFIG.cell);
      if (x >= 0 && x < W && y >= 0 && y < H) pixels[y * W + x] = p.color;
    }
  }

  // ---- Frame loop: runs only while something moves, shimmers or flies

  function wake() {
    if (!running) return;
    active = true; dirty = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(t) {
    raf = 0;
    var dt = lastTime ? Math.min(t - lastTime, 50) : 16;
    lastTime = t;
    if (active) {
      stepDebt += dt * CONFIG.stepsPerSecond / 1000;
      var n = Math.min(Math.floor(stepDebt), CONFIG.maxStepsPerFrame);
      stepDebt = Math.min(stepDebt - n, 1);
      for (var k = 0; k < n; k++) {
        active = step();
        if (active) dirty = true; else break;
      }
    }
    if (particles.length) { moveParticles(dt); dirty = true; }
    if (dirty || shimmering) render();
    if (active || particles.length || shimmering) raf = requestAnimationFrame(frame);
    else { lastTime = 0; stepDebt = 0; }
  }

  // ---- Digging

  function eraseCircle(cx, cy, r) {
    var hard = r * CONFIG.brushHardness, removed = 0;
    var y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
    var x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var i = y * W + x, c = grid[i];
        if (c === 0) continue;
        var dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > r) continue;
        if (dist > hard && Math.random() > (r - dist) / (r - hard)) continue;
        grid[i] = 0; energy[i] = 0; speed[i] = 0; travel[i] = 0; removed++; rowCount[y]--;
        if (Math.random() < CONFIG.particleChance) spawnParticle(x, y, c);
      }
    }
    return removed;
  }

  function eraseLine(a, b, r) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / (r * 0.5)));
    var removed = 0;
    for (var k = 1; k <= n; k++) removed += eraseCircle(a.x + dx * k / n, a.y + dy * k / n, r);
    return removed;
  }

  function toCell(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return { x: (clientX - rect.left) / CONFIG.cell, y: (clientY - rect.top) / CONFIG.cell };
  }

  // Sand lies under this point: a loose grain at or above it in its column or a neighbouring one.
  function overSand(clientX, clientY) {
    if (!running || !root.classList.contains("sand")) return false;
    var p = toCell(clientX, clientY);
    if (p.x < 0 || p.x >= W || p.y < 0 || p.y >= H) return false;
    var x = Math.floor(p.x), y = Math.floor(p.y);
    for (var c = x - 1; c <= x + 1; c++) if (c >= 0 && c < W && top[c] <= y + 1) return true;
    return false;
  }

  var dig = null;           // { id, last, r } while a pointer digs
  var swallowClick = false; // the gesture began on sand: the click it ends with is not the page's

  function onToggle(target) {
    return target && target.closest && target.closest(".sand-toggle");
  }

  function dug() {
    if (hint && hint.classList.contains("show")) hint.classList.remove("show");
    hintDone = true;
    try { localStorage.setItem(KEY_DUG, "1"); } catch (e) { /* private mode */ }
  }

  window.addEventListener("pointerdown", function (e) {
    swallowClick = false;
    if (dig || (e.pointerType === "mouse" && e.button !== 0) || onToggle(e.target)) return;
    if (!overSand(e.clientX, e.clientY)) return;
    e.preventDefault(); // no text selection, focus or image drag under the sand
    swallowClick = true;
    var r = (e.pointerType === "mouse" ? CONFIG.brushPx : CONFIG.touchBrushPx) / CONFIG.cell;
    var p = toCell(e.clientX, e.clientY);
    dig = { id: e.pointerId, last: p, r: r, touch: e.pointerType !== "mouse" };
    if (eraseCircle(p.x, p.y, r)) { dug(); wake(); }
  }, true);

  window.addEventListener("pointermove", function (e) {
    if (dig && e.pointerId === dig.id) {
      var p = toCell(e.clientX, e.clientY);
      if (eraseLine(dig.last, p, dig.r)) { dug(); wake(); }
      dig.last = p;
    }
    if (e.pointerType === "mouse") hover(e);
  }, true);

  function endDig(e) {
    if (!dig || e.pointerId !== dig.id) return;
    dig = null;
    setTimeout(function () { swallowClick = false; }, 0); // a click, if any, comes before this
  }
  window.addEventListener("pointerup", endDig, true);
  window.addEventListener("pointercancel", endDig, true);

  // A finger on sand digs instead of scrolling the page.
  window.addEventListener("touchstart", function (e) {
    if (dig && dig.touch) e.preventDefault();
  }, { capture: true, passive: false });
  window.addEventListener("touchmove", function (e) {
    if (dig && dig.touch) e.preventDefault();
  }, { capture: true, passive: false });

  window.addEventListener("click", function (e) {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener("contextmenu", function (e) {
    if (dig) e.preventDefault();
  }, true);

  // The brush ring follows the mouse over the sand, in place of the cursor.
  var brushShown = false;
  function hover(e) {
    var show = !!brush && (dig || (!onToggle(e.target) && overSand(e.clientX, e.clientY)));
    if (show) {
      brush.style.transform = "translate(" + (e.clientX - CONFIG.brushPx) + "px," + (e.clientY - CONFIG.brushPx) + "px)";
    }
    if (show !== brushShown) {
      brushShown = show;
      root.classList.toggle("sand-hover", show);
    }
  }
  document.addEventListener("mouseleave", function () {
    if (brushShown) { brushShown = false; root.classList.remove("sand-hover"); }
  });

  // ---- Numbers made of sand

  var queue = [], dropTimer = 0, lastDrop = 0;
  var sections = [], shown = null, droppedFor = null; // section in view now; the one whose number dropped last

  function rasterize(text) {
    var px = window.innerWidth <= 760 ? CONFIG.numberPxNarrow : CONFIG.numberPx;
    var oc = document.createElement("canvas");
    var c2 = oc.getContext("2d");
    var font = "700 " + px + "px " + CONFIG.numberFont;
    c2.font = font;
    var fit = W * CONFIG.cell * CONFIG.numberMaxWidth / c2.measureText(text).width;
    if (fit < 1) { px = Math.floor(px * fit); font = "700 " + px + "px " + CONFIG.numberFont; c2.font = font; }
    var w = Math.ceil(c2.measureText(text).width) + 8, h = Math.ceil(px * 1.3);
    oc.width = w; oc.height = h;
    c2.font = font;
    c2.textBaseline = "middle";
    c2.fillStyle = "#000";
    c2.fillText(text, 4, h / 2);
    var data = c2.getImageData(0, 0, w, h).data;
    var cell = CONFIG.cell, cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
    var bits = [], minX = cols, maxX = -1, minY = rows, maxY = -1;
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        var sx = Math.min(w - 1, Math.floor((x + 0.5) * cell)), sy = Math.min(h - 1, Math.floor((y + 0.5) * cell));
        if (data[(sy * w + sx) * 4 + 3] > 110) {
          bits.push(x, y);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    for (var k = 0; k < bits.length; k += 2) { bits[k] -= minX; bits[k + 1] -= minY; }
    return { w: maxX - minX + 1, h: maxY - minY + 1, bits: bits };
  }

  // Hangs a number at the top middle of the window; it falls when released, as in the app. False when it does not fit.
  function drop(text) {
    var m = rasterize(text);
    if (!m.bits.length || m.w > W || m.h > H) return false;
    var x0 = Math.max(0, Math.round((W - m.w) / 2));
    var y0 = Math.max(0, Math.round(H * CONFIG.numberCenter - m.h / 2));
    for (var k = 0; k < m.bits.length; k += 2) {
      var y = y0 + m.bits[k + 1], i = y * W + x0 + m.bits[k];
      if (grid[i] === 0) { grid[i] = FROZEN | randomGrain(); rowCount[y]++; }
    }
    wake();
    setTimeout(release, CONFIG.holdMs);
    return true;
  }

  function release() {
    if (!grid) return;
    // SandWorld.releaseFrozen: every grain starts at startSpeed, after a random part of its first move
    for (var i = 0; i < grid.length; i++) {
      if (!(grid[i] & FROZEN)) continue;
      grid[i] &= ~FROZEN;
      speed[i] = CONFIG.startSpeed;
      travel[i] = Math.random() * CONFIG.startJitter * SPEED_MAX | 0;
    }
    wake();
  }

  // Numbers wait their turn: dropGapMs apart, so one has fallen before the next appears. Queued text (the "67") goes
  // first. A section is not queued as a number: when a drop's turn comes, the section in view then drops its number if
  // it is not the one that dropped last. So every change of section drops a number, and after a fast scroll the
  // visitor sees only the number of the section they stopped on.
  function enqueue(text) {
    if (text) queue.push(text);
    pump();
  }

  function pump() {
    if (dropTimer || !running || !(queue.length || sectionWaiting())) return;
    var wait = Math.max(0, lastDrop + CONFIG.dropGapMs - Date.now());
    dropTimer = setTimeout(function () {
      dropTimer = 0;
      if (!running) return;
      var text = null;
      if (queue.length) text = queue.shift();
      else if (sectionWaiting()) { droppedFor = shown; text = String(sections.indexOf(shown) + 1); }
      if (text && drop(text)) lastDrop = Date.now();
      pump();
    }, wait);
  }

  function sectionWaiting() { return shown !== null && shown !== droppedFor; }

  // The section in view: the last one whose top has reached the upper 60% of the window and that is still on screen.
  // Above the first section (the hero) there is none, so coming back down to section 1 drops its number again.
  function sectionInView() {
    var line = window.innerHeight * 0.6, current = null;
    for (var k = 0; k < sections.length; k++) {
      var r = sections[k].getBoundingClientRect();
      if (r.top <= line && r.bottom > 0) current = sections[k];
    }
    return current;
  }

  // The number's font is a system one (CONFIG.numberFont); nothing to wait for
  function fontReady() { return Promise.resolve(); }

  // Each section drops its number once, when it comes into view.
  function watchSections() {
    sections = Array.prototype.slice.call(document.querySelectorAll("main > section"));
    if (!sections.length) return;
    var queued = false;
    function look() {
      queued = false;
      var now = sectionInView();
      if (now === shown) return;
      shown = now;
      if (shown === null) droppedFor = null;
      pump();
    }
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(look);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    look();
  }

  // ---- Hint, hide / show

  var hintDone = false;
  try { hintDone = localStorage.getItem(KEY_DUG) === "1"; } catch (e) { /* private mode */ }

  function showHint() {
    if (hintDone || !hint || !running) return;
    hint.classList.add("show");
    setTimeout(function () { hint.classList.remove("show"); }, CONFIG.hintMs);
  }

  function setLabel(on) {
    var label = toggle.getAttribute(on ? "data-hide" : "data-show");
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
    toggle.setAttribute("aria-pressed", on ? "false" : "true");
  }

  function start() {
    if (reduced) return;
    running = true;
    build();
    render();
    if (!started) {
      started = true;
      fontReady().then(function () {
        setTimeout(function () { enqueue("67"); watchSections(); }, CONFIG.firstDropMs);
      });
      setTimeout(showHint, CONFIG.hintDelayMs);
    } else {
      pump();
    }
  }

  function stop() {
    running = false;
    dig = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0; lastTime = 0;
    if (dropTimer) { clearTimeout(dropTimer); dropTimer = 0; }
    if (brushShown) { brushShown = false; root.classList.remove("sand-hover"); }
    if (hint) hint.classList.remove("show");
  }

  toggle.addEventListener("click", function () {
    var on = !root.classList.contains("sand");
    root.classList.toggle("sand", on);
    try { localStorage.setItem(KEY_OFF, on ? "on" : "off"); } catch (e) { /* private mode */ }
    setLabel(on);
    if (on) start(); else stop();
  });

  var resizeQueued = false;
  window.addEventListener("resize", function () {
    if (resizeQueued || !running) return;
    resizeQueued = true;
    requestAnimationFrame(function () {
      resizeQueued = false;
      if (!running) return;
      build();
      render();
    });
  });

  var on = root.classList.contains("sand");
  setLabel(on);
  if (on) start();
})();
