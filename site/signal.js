// One filament per tool call. The sweep is illustrative, never a latency scale.
const coral = [255, 101, 78], mint = [52, 242, 177];
const ink = (rgb, a = 1) => 'rgba(' + rgb.join(',') + ',' + a + ')';
const mix = (a, b, k) => a.map((n, i) => Math.round(n + k * (b[i] - n)));
const tau = 2 * Math.PI;
const clamp = value => Math.max(0, Math.min(1, value));

function gradient(ctx, x, y, u, v, colors) {
  const g = ctx.createLinearGradient(x, y, u, v);
  colors.forEach(([stop, color]) => g.addColorStop(stop, color));
  return g;
}

function halo(ctx, x, y, w, h, color, intensity) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w, h);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, ink(color, intensity));
  glow.addColorStop(.35, ink(color, intensity * .36));
  glow.addColorStop(1, ink(color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function face(ctx, path, fill, stroke, width = 1) {
  const shape = new Path2D(path);
  if (fill) { ctx.fillStyle = fill; ctx.fill(shape); }
  if (stroke) { ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke(shape); }
}

// A stack of beveled glass plates. The two incoming colors light opposite edges.
function glass(ctx, right, pulse, amount) {
  const top = 'M-107 -5 L-10 -54 Q0 -59 10 -54 L107 -5 Q117 0 107 5 L10 54 Q0 59 -10 54 L-107 5 Q-117 0 -107 -5Z';
  const bevel = 'M-112 0 L-112 13 Q-112 16 -107 19 L-10 68 Q0 73 10 68 L107 19 Q112 16 112 13 L112 0 Q112 2 107 5 L10 54 Q0 59 -10 54 L-107 5 Q-112 2 -112 0Z';
  const across = stops => gradient(ctx, -112, 0, 112, 0, stops);
  const rim = across([[0, '#fff'], [.12, ink(coral)], [.38, '#b3a5b5'], [.5, '#ecf7ff'], [.7, '#8fa9bb'], [.9, ink(right)], [1, '#fff']]);
  const edge = across([[0, '#c3c7d5'], [.018, ink(coral,.91)], [.05, '#682d34'], [.26, '#492f38'], [.474, '#323443'], [.497, '#9c9da9'], [.52, '#465160'], [.69, '#203448'], [.93, ink(right,.35)], [.98, ink(right,.94)], [1, '#ecffff']]);
  const surface = across([[0, ink(coral,.77)], [.09, '#793e42'], [.3, '#282535'], [.52, '#171e2d'], [.75, '#223344'], [.96, ink(right,.5)], [1, '#e8ffff']]);
  const light = gradient(ctx, 0, -55, 34, 45, [[0, '#b8c4de55'], [.36, '#9bacc720'], [.37, '#ccd5ff0a'], [.76, '#97bfff16'], [1, '#e2edff36']]);
  halo(ctx, 0, 83, 154, 35, [110,134,194], .16);
  for (let layer = 1; layer >= -1; layer--) {
    ctx.save();
    ctx.translate(0, layer * (42 + 5 * amount) - 7);
    halo(ctx, -72, 10, 96, 43, coral, .29 + pulse * .13);
    halo(ctx, 72, 10, 96, 43, right, .29 + pulse * .13);
    face(ctx, bevel, edge, rim, 1.1);
    ctx.save();
    ctx.translate(0, 11);
    face(ctx, 'M-110 2L-9 53Q0 58 9 53L110 2', null, '#edf2ff6e', .8);
    ctx.restore();
    face(ctx, top, surface, rim, 1.7);
    face(ctx, top, light);
    ctx.save();
    ctx.scale(.93, .92);
    face(ctx, top, null, '#ffffff45', .8);
    ctx.restore();
    if (layer === -1) {
      // Etched trace mark on the top plane.
      ctx.save();
      ctx.scale(1, .54);
      ctx.rotate(-Math.PI / 4);
      ctx.shadowColor = '#a8d1ff';
      ctx.shadowBlur = 12;
      face(ctx, 'M-44 0H-24L-12 -30L8 31L20 0H44', null, '#f4f9ff', 7);
      ctx.restore();
    } else {
      for (let i = -5; i <= 5; i++) {
        const x = i * 15;
        ctx.fillStyle = ink(i < 0 ? coral : right, .8);
        ctx.fillRect(x, 49 - Math.abs(x) * .5, 2, 1);
      }
    }
    halo(ctx, -105, 6, 23, 24, coral, .55 + pulse * .25);
    halo(ctx, 105, 6, 23, 24, right, .55 + pulse * .25);
    halo(ctx, 0, 60, 14, 22, [191,215,255], .24);
    ctx.restore();
  }
}

function stream(ctx, side, outer, inner, spread, color, count, time, intro, selected) {
  ctx.save();
  ctx.scale(side, 1);
  const length = outer - inner;
  const glow = gradient(ctx, inner, 0, outer, 0, [[0, ink(color, .7)], [.23, ink(color,.48)], [.75, ink(color,.27)], [1, ink(color,0)]]);
  halo(ctx, inner * .95, 0, length * .98, spread, color, .25);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const f = (i + .5) / count;
    const seed = Math.sin(373.13 * i + 7);
    const d = spread * (2 * f - 1);
    const y = p => {
      const wave = Math.sin(tau * p + time * .85 + 3.2 * f + side) * .17 + seed * .05;
      return d * (.17 + .88 * p * p * (3 - 2 * p)) + spread * Math.sin(p * Math.PI) * wave;
    };
    const x = p => inner + length * p;
    const pos = side < 0 ? 1 - intro : intro;
    const begin = side < 0 ? pos : 0, end = side < 0 ? 1 : pos;
    ctx.beginPath();
    for (let j = 0; j <= 34; j++) {
      const p = begin + (end - begin) * j / 34;
      ctx.lineTo(x(p), y(p));
    }
    ctx.strokeStyle = glow;
    ctx.lineWidth = i === selected || count < 4 ? 2 : .5 + .5 * Math.abs(seed);
    ctx.globalAlpha = i === selected || count < 4 ? .95 : .44 + .28 * seed;
    ctx.stroke();
    const t = (time * (.28 + .06 * seed) + i * .618) % 1;
    const p = side < 0 ? 1 - t : t;
    if (p < begin || p > end) continue;
    const tail = clamp(p - side * (i === selected ? .2 : .057));
    ctx.globalAlpha = Math.min(1, (1 - p) * 5) * (i === selected ? 1 : .67);
    ctx.strokeStyle = gradient(ctx, x(tail), 0, x(p), 0, [[0, ink(color, 0)], [1, ink(color)]]);
    ctx.beginPath();
    for (let j = 0; j <= 5; j++) {
      const q = tail + (p - tail) * j / 5;
      ctx.lineTo(x(q), y(q));
    }
    ctx.lineWidth = i === selected ? 2.5 : 1.2;
    ctx.stroke();
    ctx.fillStyle = i === selected ? '#fff' : ink(color);
    const r = i === selected ? 3 : 1 + seed * .54;
    ctx.beginPath();
    ctx.arc(x(p), y(p), r, 0, tau);
    ctx.fill();
  }
  ctx.restore();
}

export function signal(canvas, count) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = reduced, visible = true, audit = false, selected = 0;
  let prev = 0, time = reduced ? 3 : 0, progress = 0, frame;
  let w, h;

  function draw() {
    if (!w || !h) return;
    const compact = matchMedia("(max-width: 760px)").matches;
    const scale = Math.min(h / (compact ? 322 : 293), w / (compact ? 550 : 1010), 1.17);
    const right = mix(mint, coral, progress);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h * (compact ? .62 : .5));
    ctx.lineJoin = ctx.lineCap = 'round';
    const outer = compact ? w / 2 : w * .344;
    const spread = (compact ? 110 : 133) * scale;
    stream(ctx, -1, outer, scale * 88, spread, coral, count, time, clamp(time * 1.9), selected);
    stream(ctx, 1, outer, scale * 88, spread, right, count, time, clamp(time * 1.9 - 1), selected);
    ctx.scale(scale, scale);
    glass(ctx, right, (.5 + .5 * Math.sin(time * 2.6)), progress);
    ctx.restore();
  }

  function tick(now) {
    const dt = Math.min((now - prev) / 1000, .06);
    prev = now;
    if (!paused) time += dt;
    progress = clamp(progress + (audit ? 1 : -1) * dt * 2.8);
    draw();
    if (visible && !paused) frame = requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (paused) { time = Math.max(time, 1.1); progress = Number(audit); }
    if (visible) tick(performance.now());
  }
  new ResizeObserver(() => {
    w = canvas.clientWidth; h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    refresh();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); }).observe(canvas);
  return {
    get paused() { return paused; },
    toggle() { paused = !paused; refresh(); },
    update(on, index, total) { count = total; audit = on; selected = index; refresh(); }
  };
}
