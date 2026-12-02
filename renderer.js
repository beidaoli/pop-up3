/* POP! / Material renderer
 * Canvas 2D 材质：共同的塑料膜 + 熔接边缘 + 可变形鼓包 + 破裂后的褶皱。
 * 静态气泡层会被缓存；按压只变换鼓包，揉捏时整个膜和气泡共享同一坐标映射。
 */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const color = (rgb, a = 1) => `rgba(${rgb.map(n => Math.round(clamp(n, 0, 255))).join(',')},${clamp(a, 0, 1)})`;
  const tint = (rgb, n) => rgb.map(c => clamp(c + n, 0, 255));
  const WHITE = [252, 255, 251];
  const random = seed => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const sprites = new WeakMap();
  const films = new WeakMap();

  function project(scene, x, y) {
    const {width: W, height: H, bounds, fold = 0, twist = 0} = scene;
    const cx = W / 2, cy = H / 2, f = fold;
    const u = (x - cx) / Math.max(1, bounds.r - bounds.l), v = (y - cy) / Math.max(1, bounds.b - bounds.t);
    const px = (x - cx) * (1 - .72 * f) + f * (27 * Math.sin(v * 11 + u * 7 + twist * .6) + 15 * Math.sin(u * 21 - v * 8));
    const py = (y - cy) * (1 - .68 * f) + f * (26 * Math.sin(u * 12 - v * 6 + twist) + 13 * Math.cos(v * 19 + u * 8));
    const z = f * (44 * Math.sin(u * 13 + v * 7 + twist) + 26 * Math.cos(v * 17 - u * 8));
    const angle = (scene.rotation||0)*(1-f) + f * (twist * .72 + 1.4 * Math.sin(Math.hypot(u, v) * 3.3) + .8 * v);
    const cs = Math.cos(angle), sn = Math.sin(angle), persp = 1 + z * .0018;
    let qx = (px * cs - py * sn) * persp, qy = (px * sn + py * cs) * persp;
    const dist = Math.hypot(qx, qy), limit = Math.min(W, H) * (.47 - .095 * f);
    if (f > .48 && dist > limit) {
      const k = mix(1, (limit + (dist - limit) * .14) / dist, clamp((f - .48) / .18, 0, 1));
      qx *= k; qy *= k;
    }
    return {x: cx + qx + Math.sin(y * .039) * 1.05 * (1 - f), y: cy + qy + Math.sin(x * .031) * 1.05 * (1 - f), z};
  }

  function geometry(scene, bubble) {
    const p = project(scene, bubble.x, bubble.y), x = project(scene, bubble.x + 4, bubble.y), y = project(scene, bubble.x, bubble.y + 4);
    let a = (x.x - p.x) / 4, b = (x.y - p.y) / 4, c = (y.x - p.x) / 4, d = (y.y - p.y) / 4;
    const sx = Math.max(1, Math.hypot(a, b) / 1.12), sy = Math.max(1, Math.hypot(c, d) / 1.12);
    return {x: p.x, y: p.y, z: p.z, a: a / sx, b: b / sx, c: c / sy, d: d / sy};
  }

  function path(ctx, points, close = true) {
    ctx.beginPath();
    if (!points.length) return;
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    if (close) ctx.closePath();
  }

  function line(ctx, points, stroke, width = .7) {
    path(ctx, points, false); ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke();
  }

  // All shapes share a unit outline; welded edge, dome and collapsed membrane match.
  function outline(bubble, shape, scale = 1) {
    if (shape === 'heart') {
      const points = [];
      for (let i = 0; i < 80; i++) {
        const t = i / 80 * TAU;
        const x = Math.pow(Math.sin(t), 3);
        const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 - .08;
        points.push({x: x * bubble.radius * scale, y: y * bubble.radius * scale});
      }
      return points;
    }
    const points = [], rim = bubble.rim || [];
    for (let i = 0; i < 96; i++) {
      const a = i / 96 * TAU, z = i / 96 * 24, k = Math.floor(z), t = z - k;
      const r0 = rim[k % rim.length] || 1, r1 = rim[(k + 1) % rim.length] || 1;
      const rr = bubble.radius * scale * (1 + (mix(r0, r1, t * t * (3 - 2 * t)) - 1) * .67);
      const power=shape==='pillow'?.58:1;
      const x=Math.sign(Math.cos(a))*Math.pow(Math.abs(Math.cos(a)),power)*rr*(shape==='pillow'?.97:1);
      const y=Math.sign(Math.sin(a))*Math.pow(Math.abs(Math.sin(a)),power)*rr*(shape==='oval'?.73:shape==='pillow'?.82:(.965+(bubble.seed||.5)*.035));
      points.push({x,y});
    }
    return points;
  }

  function contourPart(ctx, points, from, length, stroke, width) {
    const n = points.length, pts = [];
    const first = Math.floor(from * n), last = first + Math.max(2, Math.floor(length * n));
    for (let i = first; i <= last; i++) pts.push(points[(i + n * 4) % n]);
    line(ctx, pts, stroke, width);
  }

  function makeSprite(radius, paint) {
    const extent = radius * 1.19 + 3, scale = 2.25;
    const c = document.createElement('canvas');
    c.width = c.height = Math.ceil(extent * 2 * scale);
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2); ctx.scale(scale, scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    paint(ctx);
    return {canvas: c, size: c.width / scale};
  }

  function drawSprite(ctx, sprite) {
    ctx.drawImage(sprite.canvas, -sprite.size / 2, -sprite.size / 2, sprite.size, sprite.size);
  }

  function material(paper) {
    const tone = paper.tone || [229, 241, 234], table = paper.table || [129, 159, 151];
    const luminance = (table[0] * .21 + table[1] * .72 + table[2] * .07) / 255;
    return {tone, table, dark: table.map(v => v * .40), haze: clamp(paper.haze ?? .2, 0, 1), shine: clamp(paper.shine ?? .75, 0, 1), luminance};
  }

  function paintSeam(ctx, bubble, paper, m) {
    const r = bubble.radius, o = outline(bubble, paper.shape, 1.035), i = outline(bubble, paper.shape, .976);
    const rnd = random(Math.floor(bubble.seed * 4294967295) + 1031);
    // A cloudy heat-seal catches light in patches; it is not a pair of drawn hoops.
    path(ctx, o); ctx.fillStyle = color(m.tone, .07 + .08 * m.haze); ctx.fill();
    ctx.strokeStyle = color(WHITE, .055 + m.shine * .055); ctx.lineWidth = r * .13; ctx.stroke();
    const phase = rnd() * .75, variation = .65 + rnd() * .45;
    for (let j = 0; j < 22; j++) {
      const lit = Math.pow(.5 + .5 * Math.cos(j / 22 * TAU + 2.3 + phase), 3);
      const alpha = (.025 + lit * .27 + rnd() * .05) * variation;
      ctx.shadowColor = color(WHITE, alpha * .6); ctx.shadowBlur = 1.1;
      contourPart(ctx, o, j / 22, .05, color(WHITE, alpha), .75 + rnd() * r * .028);
    }
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    contourPart(ctx, i, .06 + rnd() * .06, .11 + rnd() * .05, color(WHITE, .16 + m.shine * .14), 1.0);
    contourPart(ctx, i, .60, .16, color(m.dark, .10), .65);
    for (let j = 0; j < 10; j++) {
      const k = Math.floor(rnd() * o.length), p = o[k], a = i[k], wobble = (rnd() - .5) * r * .08;
      line(ctx, [{x: a.x, y: a.y}, {x: p.x * 1.025 + wobble, y: p.y * 1.025 - wobble}], color(WHITE, .07 + rnd() * .19), .4 + rnd() * .35);
    }
  }

  function paintDome(ctx, bubble, paper, m) {
    const r = bubble.radius, rnd = random(Math.floor(bubble.seed * 4294967295) + 229);
    const o = outline(bubble, paper.shape, .968);
    path(ctx, o); ctx.save(); ctx.clip();
    // A nearly clear center, a soft pressure gradient, and thin rim refraction.
    const fill = ctx.createRadialGradient(-r * .27, -r * .30, r * .05, r * .04, r * .03, r * 1.04);
    fill.addColorStop(0, color(WHITE, .11 + m.haze * .13));
    fill.addColorStop(.39, color(m.tone, .065 + m.haze * .23));
    fill.addColorStop(.73, color(m.dark, .035));
    fill.addColorStop(.88, color(m.dark, .13 + m.haze * .035));
    fill.addColorStop(.964, color(WHITE, .07 + m.shine * .085));
    fill.addColorStop(1, color(WHITE, .08));
    ctx.fillStyle = fill; ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    const milk = ctx.createLinearGradient(-r, -r * .8, r * .75, r);
    milk.addColorStop(0, color(WHITE, .11 + m.haze * .09));
    milk.addColorStop(.31, color(WHITE, .035));
    milk.addColorStop(.65, color(m.tone, 0));
    milk.addColorStop(.94, color(WHITE, .08 + m.haze * .06));
    ctx.fillStyle = milk; ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
    // Only short, varying stretches of the inflated edge reflect the light source.
    contourPart(ctx, o, .46 + rnd() * .08, .055 + rnd() * .07, color(WHITE, .26 + m.shine * .19), .72 + rnd() * .5);
    contourPart(ctx, o, .68 + rnd() * .06, .035 + rnd() * .045, color(WHITE, .19 + m.shine * .15), .74);
    contourPart(ctx, o, .07 + rnd() * .10, .065 + rnd() * .065, color(WHITE, .25 + m.shine * .20), .85 + rnd() * .35);
    contourPart(ctx, o, .29, .06 + rnd() * .04, color(m.dark, .10), .65);
    ctx.save(); path(ctx, o); ctx.clip();
    if (paper.shape === 'heart') {
      // Broad but crinkled highlight on one heart lobe, with its pressed seam visible.
      const side = rnd() > .5 ? 1 : -1, x = r * .53 * side;
      const pts = [{x, y: -r * .69}, {x: x + r * .11 * side, y: -r * .41}, {x: x + r * .03, y: -r * .13}, {x: x - r * .10 * side, y: -r * .24}, {x: x - r * .03, y: -r * .52}];
      path(ctx, pts); const hg = ctx.createLinearGradient(x - r * .1, -r * .6, x + r * .08, -r * .1);
      hg.addColorStop(0, color(WHITE, .14)); hg.addColorStop(.45, color(WHITE, .63 + m.shine * .2)); hg.addColorStop(1, color(WHITE, .07));
      ctx.fillStyle = hg; ctx.fill();
      line(ctx, [{x: x - r * .03, y: -r * .56}, {x: x + r * .015, y: -r * .36}, {x: x - r * .045, y: -r * .22}], color(WHITE, .66), .9);
    }
    const anchor = -.75 * Math.PI + (rnd() - .5) * .64;
    const patches = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < patches; j++) {
      const a = anchor + (rnd() - .5) * .52, near = .74 + rnd() * .13, span = .12 + rnd() * .24;
      const outer = near + .035 + rnd() * .045;
      const p1 = {x: Math.cos(a) * r * near, y: Math.sin(a) * r * near};
      const p2 = {x: Math.cos(a + span) * r * near, y: Math.sin(a + span) * r * near};
      const bend = {x: Math.cos(a + span * .47) * r * outer, y: Math.sin(a + span * .47) * r * outer};
      const inner = {x: Math.cos(a + span * .6) * r * (near - .045 - rnd() * .035), y: Math.sin(a + span * .6) * r * (near - .045 - rnd() * .035)};
      // A tapered curved reflection, like a tiny softbox reflected in flexible film.
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.quadraticCurveTo(bend.x, bend.y, p2.x, p2.y); ctx.quadraticCurveTo(inner.x, inner.y, p1.x, p1.y); ctx.closePath();
      const light = ctx.createLinearGradient(p1.x, p1.y, p2.x + .01, p2.y + .01);
      light.addColorStop(0, color(WHITE, .08)); light.addColorStop(.45, color(WHITE, (.43 + rnd() * .3) * (.6 + .4 * m.shine))); light.addColorStop(1, color(WHITE, .12));
      ctx.fillStyle = light; ctx.fill();
      if (rnd() > .45) {
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.quadraticCurveTo(bend.x, bend.y, p2.x, p2.y);
        ctx.strokeStyle = color(WHITE, .46 + rnd() * .17); ctx.lineWidth = .55; ctx.stroke();
      }
    }
    // Stretch wrinkles travel only a short way into the inflated membrane.
    for (let j = 0; j < 5; j++) {
      const a = rnd() * TAU, outer = r * (.88 + rnd() * .05), inner = outer - r * (.06 + rnd() * .17);
      const p = {x: Math.cos(a) * outer, y: Math.sin(a) * outer};
      const mid = {x: Math.cos(a + .06) * (outer + inner) / 2, y: Math.sin(a + .06) * (outer + inner) / 2};
      const q = {x: Math.cos(a + .035) * inner, y: Math.sin(a + .035) * inner};
      line(ctx, [p, mid, q], color(WHITE, .11 + rnd() * .24), .48 + rnd() * .34);
    }
    // A faint, long softbox trace varies between cells without painting a white disk.
    if (rnd() > .4 && paper.shape !== 'heart') {
      const x = r * (.18 + rnd() * .25);
      const g = ctx.createLinearGradient(x - r * .06, -r * .6, x + r * .1, r * .5);
      g.addColorStop(0, color(WHITE, 0)); g.addColorStop(.5, color(WHITE, .07 + m.haze * .08)); g.addColorStop(1, color(WHITE, 0));
      ctx.beginPath(); ctx.moveTo(x, -r * .65); ctx.bezierCurveTo(x + r * .15, -r * .15, x - r * .1, r * .3, x - r * .06, r * .58);
      ctx.strokeStyle = g; ctx.lineWidth = r * .13; ctx.stroke();
    }
    ctx.restore();
  }

  function paintCollapsed(ctx, bubble, paper, m) {
    const r = bubble.radius, rnd = random(Math.floor(bubble.seed * 4294967295) + 813);
    const o = outline(bubble, paper.shape, .96);
    path(ctx, o); const g = ctx.createRadialGradient(-r * .25, -r * .1, 0, r * .1, r * .1, r);
    g.addColorStop(0, color(m.dark, .13)); g.addColorStop(.51, color(m.tone, .065)); g.addColorStop(1, color(WHITE, .13 + m.haze * .11));
    ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.clip();
    const hubs = Array.from({length: 4}, () => ({x: (rnd() - .5) * r * 1.0, y: (rnd() - .5) * r * .95}));
    for (let j = 0; j < 8; j++) {
      const a = j / 8 * TAU + rnd() * .5;
      const p = {x: Math.cos(a) * r * (.68 + rnd() * .28), y: Math.sin(a) * r * (.68 + rnd() * .28)};
      const h = hubs[j % 4], k = {x: mix(h.x, p.x, .56) + (rnd() - .5) * r * .39, y: mix(h.y, p.y, .56) + (rnd() - .5) * r * .39};
      const c1 = {x: mix(h.x, k.x, .55) + (rnd() - .5) * r * .18, y: mix(h.y, k.y, .55) + (rnd() - .5) * r * .18};
      const c2 = {x: mix(k.x, p.x, .53) + (rnd() - .5) * r * .16, y: mix(k.y, p.y, .53) + (rnd() - .5) * r * .16};
      const width = r * (.035 + rnd() * .065), nx = Math.sin(a) * width, ny = -Math.cos(a) * width;
      // A pleat is a thin bent ribbon with a bright side and a soft shaded side.
      // Its two ends taper into the film instead of meeting as sharp glass spokes.
      ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.quadraticCurveTo(c1.x, c1.y, k.x, k.y); ctx.quadraticCurveTo(c2.x, c2.y, p.x, p.y);
      ctx.quadraticCurveTo(c2.x + nx * .55, c2.y + ny * .55, k.x + nx, k.y + ny); ctx.quadraticCurveTo(c1.x + nx * .5, c1.y + ny * .5, h.x, h.y); ctx.closePath();
      const fold = ctx.createLinearGradient(h.x, h.y, p.x + .01, p.y + .01);
      fold.addColorStop(0, color(WHITE, .035)); fold.addColorStop(.36, color(WHITE, .17 + rnd() * .17)); fold.addColorStop(.68, color(m.tone, .12)); fold.addColorStop(1, color(WHITE, .05));
      ctx.fillStyle = fold; ctx.fill();
      ctx.beginPath(); ctx.moveTo(h.x + .65, h.y + .8); ctx.quadraticCurveTo(c1.x + .65, c1.y + .8, k.x + .65, k.y + .8); ctx.quadraticCurveTo(c2.x + .65, c2.y + .8, p.x + .65, p.y + .8);
      ctx.strokeStyle = color(m.dark, .13 + rnd() * .10); ctx.lineWidth = .65 + rnd() * .48; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.quadraticCurveTo(c1.x, c1.y, k.x, k.y); ctx.quadraticCurveTo(c2.x, c2.y, p.x, p.y);
      const reflection = ctx.createLinearGradient(h.x, h.y, p.x + .01, p.y + .01);
      reflection.addColorStop(0, color(WHITE, .05)); reflection.addColorStop(.31, color(WHITE, .32 + rnd() * .30)); reflection.addColorStop(.74, color(WHITE, .21 + rnd() * .25)); reflection.addColorStop(1, color(WHITE, .10));
      ctx.strokeStyle = reflection; ctx.lineWidth = .72 + rnd() * 1.04; ctx.stroke();
    }
    ctx.restore();
    contourPart(ctx, o, .05, .13 + rnd() * .12, color(WHITE, .37), 1.1);
    contourPart(ctx, o, .51, .12 + rnd() * .10, color(WHITE, .28), .9);
  }

  function cacheBubble(bubble, paper) {
    let cache = sprites.get(bubble);
    if (!cache || cache.paper !== paper || cache.radius !== bubble.radius) {
      const m = material(paper);
      cache = {paper, radius: bubble.radius, m,
        seam: makeSprite(bubble.radius, c => paintSeam(c, bubble, paper, m)),
        dome: makeSprite(bubble.radius, c => paintDome(c, bubble, paper, m)), collapsed: null};
      sprites.set(bubble, cache);
    }
    if ((bubble.popped || bubble.visualAir < .78 || bubble.air < .78) && !cache.collapsed) cache.collapsed = makeSprite(bubble.radius, c => paintCollapsed(c, bubble, paper, cache.m));
    return cache;
  }

  function drawBubble(ctx, scene, bubble, g) {
    const cache = cacheBubble(bubble, scene.paper), r = bubble.radius, p = clamp(bubble.squash || 0, 0, 1);
    ctx.save(); ctx.translate(g.x, g.y); ctx.transform(g.a, g.b, g.c, g.d, 0, 0); ctx.rotate(bubble.angle || 0);
    const air = bubble.visualAir ?? 1, deflating=bubble.popped&&bubble.slowLeak&&air>.14;
    drawSprite(ctx, cache.seam);
    // 气量变化只改变鼓包高度和反光；焊接边位置固定。
    if (bubble.popped || air < .79) {
      const bounce = bubble.popAge < 110 ? Math.sin(Math.PI * bubble.popAge / 110) * .045 : 0;
      ctx.save();ctx.scale(1+bounce,1-bounce);
      ctx.globalAlpha=bubble.popped&&!deflating?1:clamp((.79-air)/.62,0,1);
      if(cache.collapsed)drawSprite(ctx,cache.collapsed);ctx.restore();
    }
    if ((!bubble.popped||deflating) && air > .14) {
      ctx.save();
      const bulge=clamp(air-1,0,1.15),flat=clamp(1-air,0,1);
      ctx.globalAlpha=clamp((air-.10)/.69,0,1);
      ctx.translate(p*r*.035,p*r*.075-bulge*r*.045);
      ctx.scale(1-p*.12-flat*.13+bulge*.045,1-p*.30-flat*.37+bulge*.09);ctx.rotate(-p*.08);
      drawSprite(ctx,cache.dome);
      if(bulge>.07){
        const contour=outline(bubble,scene.paper.shape,.90);
        contourPart(ctx,contour,.48,.18,color(WHITE,bulge*.55),1+bulge*.8);
        contourPart(ctx,contour,.03,.18,color(cache.m.dark,bulge*.23),1.4);
      }
      if (p > .13) {
        const rnd = random(Math.floor(bubble.seed * 4294967295) + 5);
        for (let j = 0; j < 5; j++) {
          const a = rnd() * TAU, ra = r * (.86 + rnd() * .08), ri = r * (.45 - p * .18);
          line(ctx, [{x: Math.cos(a) * ra, y: Math.sin(a) * ra}, {x: Math.cos(a + .05) * ri, y: Math.sin(a + .05) * ri}], color(WHITE, p * .37), .75);
        }
      }
      if (bubble.special && bubble.revealed) {
        ctx.beginPath(); ctx.ellipse(r * .09, r * .05, r * .12, r * .085, -.35, .15, Math.PI * 1.7);
        ctx.strokeStyle = color(cache.m.dark, .31); ctx.lineWidth = .9; ctx.stroke();
        ctx.translate(-.5, -.6); ctx.strokeStyle = color(WHITE, .56); ctx.lineWidth = .75; ctx.stroke();
      }
      ctx.restore();
    }
    if (bubble.highlight) {
      const contour = outline(bubble, scene.paper.shape, 1.10);
      path(ctx, contour); ctx.strokeStyle = color(WHITE, .92); ctx.lineWidth = 1.8; ctx.setLineDash([2, 4]); ctx.stroke();
    }
    ctx.restore();
  }

  function filmData(scene) {
    const b = scene.bounds, key = `${scene.width}/${scene.height}/${b.l}/${b.r}/${b.t}/${b.b}`;
    let data = films.get(scene.bubbles);
    if (data && data.key === key) return data;
    const rnd = random(Math.floor((scene.bubbles[0]?.seed || .31) * 4294967295) + 723);
    const edge = [], nx = 36, ny = 28, wiggle=scene.edgeWiggle||2, tear=scene.cut==='torn'?1:0;
    for (let i = 0; i <= nx; i++) edge.push({x: mix(b.l, b.r, i / nx), y: b.t + (rnd()-.5)*wiggle + Math.sin(i*.94)*(1+tear*3)});
    for (let i = 1; i <= ny; i++) edge.push({x: b.r + (rnd()-.5)*wiggle + Math.sin(i*.82)*(1+tear*3), y: mix(b.t, b.b, i / ny)});
    for (let i = 1; i <= nx; i++) edge.push({x: mix(b.r, b.l, i / nx), y: b.b + (rnd()-.5)*wiggle + Math.sin(i*1.12)*(1+tear*3)});
    for (let i = 1; i < ny; i++) edge.push({x: b.l + (rnd()-.5)*wiggle + Math.sin(i*.97)*(1+tear*3), y: mix(b.b, b.t, i / ny)});
    const creases = [];
    // Connect the neighborhoods of inflated pockets into a common wrinkled film.
    for (const bubble of scene.bubbles) {
      const count = scene.paper.shape === 'heart' ? 5 : 4;
      for (let i = 0; i < count; i++) {
        const a = rnd() * TAU, r = bubble.radius * (1.01 + rnd() * .07), len = bubble.radius * (.11 + rnd() * .23);
        const p = {x: bubble.x + Math.cos(a) * r, y: bubble.y + Math.sin(a) * r};
        const end = {x: p.x + Math.cos(a + (rnd() - .5) * .9) * len, y: p.y + Math.sin(a + (rnd() - .5) * .9) * len};
        creases.push({points: [p, {x: mix(p.x, end.x, .5) + (rnd() - .5) * 3, y: mix(p.y, end.y, .5) + (rnd() - .5) * 3}, end], alpha: .11 + rnd() * .19, width: .4 + rnd() * .5});
      }
    }
    // Longer crumpled cut-edge creases are what make the sheet feel flexible.
    for (let i = 0; i < 38; i++) {
      const side = i % 4, t = rnd();
      const x = side < 2 ? mix(b.l, b.r, t) : side === 2 ? b.l : b.r;
      const y = side < 2 ? side === 0 ? b.t : b.b : mix(b.t, b.b, t);
      const dx = (side === 2 ? 1 : side === 3 ? -1 : rnd() - .5) * (8 + rnd() * 17);
      const dy = (side === 0 ? 1 : side === 1 ? -1 : rnd() - .5) * (8 + rnd() * 17);
      creases.push({points: [{x, y}, {x: x + dx * .45 + (rnd() - .5) * 7, y: y + dy * .45}, {x: x + dx, y: y + dy}], alpha: .24 + rnd() * .20, width: .6 + rnd() * .5});
    }
    const mesh = [], mx = 18, my = 16;
    for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) mesh.push([
      {x: mix(b.l, b.r, i / mx), y: mix(b.t, b.b, j / my)}, {x: mix(b.l, b.r, (i + 1) / mx), y: mix(b.t, b.b, j / my)},
      {x: mix(b.l, b.r, (i + 1) / mx), y: mix(b.t, b.b, (j + 1) / my)}, {x: mix(b.l, b.r, i / mx), y: mix(b.t, b.b, (j + 1) / my)}
    ]);
    data = {key, edge, creases, mesh}; films.set(scene.bubbles, data); return data;
  }

  const grain = document.createElement('canvas'); grain.width = grain.height = 96;
  {
    const c = grain.getContext('2d'), pixels = c.createImageData(96, 96), rnd = random(588);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const v = rnd() < .5 ? 0 : 255;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v; pixels.data[i + 3] = Math.floor(rnd() * 9);
    }
    c.putImageData(pixels, 0, 0);
  }

  // 台面是独立缓存的一张画布；纹理会从半透明膜下透出来。
  const surfaces = new WeakMap();
  function background(ctx, scene, m) {
    const W=scene.width,H=scene.height, surface=scene.surface||{rgb:m.table,end:tint(m.table,12),pattern:'plain'};
    let cached=surfaces.get(scene.bubbles);
    if(!cached||cached.width!==W||cached.height!==H){
      const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');
      const rnd=random(Math.floor((scene.bubbles[0]?.seed||.3)*4294967295)+819);
      const gradient=g.createLinearGradient(0,0,W*.77,H);
      gradient.addColorStop(0,color(surface.end));gradient.addColorStop(.60,color(surface.rgb));gradient.addColorStop(1,color(tint(surface.rgb,-11)));
      g.fillStyle=gradient;g.fillRect(0,0,W,H);
      const pattern=surface.pattern;
      if(pattern==='grid'){
        for(let i=0;i<W;i+=21){g.strokeStyle=color(m.dark,i%105===0?.16:.075);g.lineWidth=.65;g.beginPath();g.moveTo(i,0);g.lineTo(i,H);g.stroke();}
        for(let i=0;i<H;i+=21){g.strokeStyle=color(m.dark,i%105===0?.16:.075);g.beginPath();g.moveTo(0,i);g.lineTo(W,i);g.stroke();}
      }else if(pattern==='stripe'){
        g.save();g.translate(W/2,H/2);g.rotate(-.23);for(let i=-W;i<W;i+=28){g.fillStyle=color(WHITE,.10);g.fillRect(i,-H,12,H*2);}g.restore();
      }else if(pattern==='glow'){
        const glow=g.createRadialGradient(W*.27,H*.16,0,W*.27,H*.16,W*.8);glow.addColorStop(0,color(WHITE,.37));glow.addColorStop(1,color(WHITE,0));g.fillStyle=glow;g.fillRect(0,0,W,H);
      }else if(pattern==='woven'){
        for(let x=0;x<W;x+=3){g.fillStyle=color(m.dark,.06+rnd()*.07);g.fillRect(x,0,1,H);}
        for(let y=0;y<H;y+=3){g.fillStyle=color(WHITE,.08+rnd()*.10);g.fillRect(0,y,W,1);}
      }else if(pattern==='fiber'){
        for(let i=0;i<1800;i++){const x=rnd()*W,y=rnd()*H;line(g,[{x,y},{x:x+(rnd()-.5)*12,y:y+(rnd()-.5)*4}],color(rnd()>.45?WHITE:m.dark,.045+rnd()*.07),.5);}
      }else if(pattern==='speckle'){
        for(let i=0;i<320;i++){const x=rnd()*W,y=rnd()*H,r=1+rnd()*4;g.beginPath();g.moveTo(x-r,y);g.lineTo(x+r*.5,y-r*.8);g.lineTo(x+r,y+r*.5);g.lineTo(x,y+r*.8);g.closePath();g.fillStyle=color(rnd()>.6?WHITE:rnd()>.5?[145,119,112]:m.dark,.08+rnd()*.17);g.fill();}
      }
      g.fillStyle=g.createPattern(grain,'repeat');g.fillRect(0,0,W,H);
      cached=c;surfaces.set(scene.bubbles,cached);
    }
    ctx.drawImage(cached,0,0,W,H);
  }

  function drawTransfers(ctx,scene,m){
    for(const b of scene.bubbles){
      if(!b.donor||b.link===null||b.transferGlow<=0)continue;
      const target=scene.bubbles[b.link],a=geometry(scene,b),z=geometry(scene,target),dx=z.x-a.x,dy=z.y-a.y;
      const t=1-b.transferGlow;
      // 短暂的细亮薄膜褶皱，从变瘪处向鼓起的邻居移动。
      const mid={x:mix(a.x,z.x,.45),y:mix(a.y,z.y,.45)};
      ctx.save();ctx.globalAlpha=Math.sin(Math.PI*clamp(t+.10,0,1))*.8;
      line(ctx,[{x:a.x+dx*.27,y:a.y+dy*.27},mid,{x:a.x+dx*.72,y:a.y+dy*.72}],color(WHITE,.75),1.5);
      ctx.beginPath();ctx.ellipse(mix(a.x,z.x,t),mix(a.y,z.y,t),2.8,1.6,Math.atan2(dy,dx),0,TAU);ctx.fillStyle=color(WHITE,.85);ctx.fill();ctx.restore();
    }
  }
  function drawFilm(ctx, scene, data, m) {
    const outline = data.edge.map(p => project(scene, p.x, p.y));
    ctx.save(); path(ctx, outline);
    ctx.shadowColor = color(m.dark, .32); ctx.shadowOffsetY = 4 + scene.fold * 9; ctx.shadowBlur = 7 + scene.fold * 20;
    const g = ctx.createLinearGradient(scene.bounds.l, scene.bounds.t, scene.bounds.r, scene.bounds.b);
    g.addColorStop(0, color(m.tone, .12 + m.haze * .16)); g.addColorStop(.28, color(m.tone, .09 + m.haze * .20)); g.addColorStop(.49, color(WHITE, .10 + m.haze * .14)); g.addColorStop(.74, color(m.tone, .04 + m.haze * .1)); g.addColorStop(1, color(m.tone, .15 + m.haze * .16));
    ctx.fillStyle = g; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0; ctx.shadowBlur = 0;
    ctx.lineWidth = .85; ctx.strokeStyle = color(WHITE, .42); ctx.stroke(); ctx.clip();
    const sheen = ctx.createLinearGradient(scene.width * .04, scene.height * .83, scene.width * .91, scene.height * .12);
    sheen.addColorStop(0, color(WHITE, 0)); sheen.addColorStop(.27, color(WHITE, .015)); sheen.addColorStop(.35, color(WHITE, .095)); sheen.addColorStop(.40, color(WHITE, .012)); sheen.addColorStop(.57, color(WHITE, 0)); sheen.addColorStop(.71, color(WHITE, .065)); sheen.addColorStop(.77, color(WHITE, 0)); sheen.addColorStop(1, color(WHITE, .04));
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, scene.width, scene.height);
    ctx.restore();
    for (let i = 0; i < outline.length; i += 3) line(ctx, [outline[i], outline[(i + 1) % outline.length]], color(WHITE, .28), 1.35);
  }

  function drawCreases(ctx, scene, data, m, clip = true) {
    ctx.save();
    if (clip) {path(ctx, data.edge.map(p => project(scene, p.x, p.y))); ctx.clip();}
    for (const crease of data.creases) {
      const pts = crease.points.map(p => project(scene, p.x, p.y));
      line(ctx, pts.map(p => ({x: p.x + .65, y: p.y + .75})), color(m.dark, crease.alpha * .36), crease.width * .7);
      line(ctx, pts, color(WHITE, crease.alpha), crease.width);
    }
    ctx.restore();
  }

  function drawFold(ctx, scene, points, m) {
    const slope = (points[0].z + points[3].z - points[1].z - points[2].z) / 68 + (points[0].z + points[1].z - points[2].z - points[3].z) / 108;
    const f = scene.fold, shine = clamp(.06 + slope * .15, .015, .43) * f;
    const g = ctx.createLinearGradient(points[0].x, points[0].y, points[2].x + .01, points[2].y + .01);
    g.addColorStop(0, color(m.tone, (.09 + m.haze * .08) * f)); g.addColorStop(.48, color(WHITE, shine)); g.addColorStop(1, color(m.dark, clamp(-slope * .14, .015, .27) * f));
    path(ctx, points); ctx.fillStyle = g; ctx.fill();
    if (Math.abs(slope) > .54) line(ctx, [points[0], points[1]], color(WHITE, clamp(Math.abs(slope) * .14, 0, .38) * f), .7);
  }

  function draw(ctx, scene) {
    const data = filmData(scene), m = material(scene.paper);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    background(ctx, scene, m); drawFilm(ctx, scene, data, m);
    if (scene.fold < .025) {
      drawCreases(ctx, scene, data, m);
      for (const bubble of scene.bubbles) drawBubble(ctx, scene, bubble, geometry(scene, bubble));
    } else {
      const items = data.mesh.map(patch => {
        const points = patch.map(p => project(scene, p.x, p.y));
        return {points, z: points.reduce((s, p) => s + p.z, 0) / 4};
      });
      for (const bubble of scene.bubbles) {const g = geometry(scene, bubble); items.push({bubble, g, z: g.z + 6});}
      items.sort((a, b) => a.z - b.z);
      for (const item of items) if (item.bubble) drawBubble(ctx, scene, item.bubble, item.g); else drawFold(ctx, scene, item.points, m);
      drawCreases(ctx, scene, data, m, false);
    }
    drawTransfers(ctx,scene,m);
    ctx.restore();
  }

  window.POPDraw = Object.freeze({draw, geometry, project});
})();
