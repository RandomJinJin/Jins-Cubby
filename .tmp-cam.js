/* 反解相机：让投影结果匹配参考图里的关键像素位置 */
const RAD = Math.PI / 180;
const W = 1080, H = 710;
const aspect = W / H;

const LABEL_R = 0.335;
const DISC_R = 1.0;

/* 目标（NDC，y 向上）—— 来自参考图测量 */
const TARGET = {
  labelLeft: -1.05,   // label 最左点（略出画）
  labelRight: -0.306, // label 最右点
  labelTop: 0.62,     // label 最高点
  labelBottom: 0.155, // label 最低点
  rimCrossRight: 0.211, // 外缘穿过画面右边界时的高度
  rimCrossBottom: -0.296, // 外缘穿过画面下边界时的 x
};

function makeCam(p, hFovDeg) {
  const az = p.az * RAD;
  const C = { x: Math.sin(az) * p.d, y: p.h, z: Math.cos(az) * p.d };
  const T = { x: p.tx, y: 0.045, z: p.tz };
  let f = { x: T.x - C.x, y: T.y - C.y, z: T.z - C.z };
  const fl = Math.hypot(f.x, f.y, f.z);
  f = { x: f.x / fl, y: f.y / fl, z: f.z / fl };
  let r = { x: -f.z, y: 0, z: f.x };
  const rl = Math.hypot(r.x, r.z);
  r = { x: r.x / rl, y: 0, z: r.z / rl };
  const u = {
    x: r.y * f.z - r.z * f.y,
    y: r.z * f.x - r.x * f.z,
    z: r.x * f.y - r.y * f.x,
  };
  const vFov = 2 * Math.atan(Math.tan((hFovDeg * RAD) / 2) / aspect) / RAD;
  const tanV = Math.tan((vFov * RAD) / 2);
  const tanH = tanV * aspect;
  const project = (px, py, pz) => {
    const v = { x: px - C.x, y: py - C.y, z: pz - C.z };
    const z = v.x * f.x + v.y * f.y + v.z * f.z;
    return {
      x: (v.x * r.x + v.y * r.y + v.z * r.z) / z / tanH,
      y: (v.x * u.x + v.y * u.y + v.z * u.z) / z / tanV,
      z,
    };
  };
  return { C, f, r, u, project, vFov };
}

/* 采样圆在盘面(y=0)上的投影包围盒 */
function ringBox(cam, radius, n = 720) {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  let xs = [], ys = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = cam.project(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    xs.push(p.x); ys.push(p.y);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, xs, ys };
}

/* 外缘穿出画面右边界/下边界的位置 */
function edgeCross(cam) {
  const n = 1440;
  let right = null, bottom = null;
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = cam.project(Math.cos(a) * DISC_R, 0, Math.sin(a) * DISC_R);
    if (prev) {
      // 右边界
      if ((prev.x - 1) * (p.x - 1) <= 0 && Math.abs(p.x - prev.x) > 1e-9) {
        const t = (1 - prev.x) / (p.x - prev.x);
        const y = prev.y + (p.y - prev.y) * t;
        if (!right || y > right) right = y;
      }
      // 下边界
      if ((prev.y + 1) * (p.y + 1) <= 0 && Math.abs(p.y - prev.y) > 1e-9) {
        const t = (-1 - prev.y) / (p.y - prev.y);
        const x = prev.x + (p.x - prev.x) * t;
        if (bottom === null || x > bottom) bottom = x;
      }
    }
    prev = p;
  }
  return { right, bottom };
}

function score(p, hFov) {
  const cam = makeCam(p, hFov);
  const lb = ringBox(cam, LABEL_R);
  const cr = edgeCross(cam);
  const errs = [
    (lb.minX - TARGET.labelLeft) * 1.0,
    (lb.maxX - TARGET.labelRight) * 1.0,
    (lb.maxY - TARGET.labelTop) * 1.0,
    (lb.minY - TARGET.labelBottom) * 1.4,
    cr.right === null ? 4 : (cr.right - TARGET.rimCrossRight) * 0.6,
    cr.bottom === null ? 4 : (cr.bottom - TARGET.rimCrossBottom) * 0.6,
  ];
  const cost = errs.reduce((s, e) => s + e * e, 0);
  return { cost, errs, cam, lb, cr };
}

function rnd(a, b) { return a + Math.random() * (b - a); }

let best = null;
const hFov = 54;
for (let rest = 0; rest < 900; rest++) {
  let p = {
    az: rnd(5, 70),
    d: rnd(0.6, 2.4),
    h: rnd(0.1, 1.0),
    tx: rnd(-0.9, 0.9),
    tz: rnd(-0.9, 1.2),
  };
  let step = { az: 6, d: 0.3, h: 0.15, tx: 0.25, tz: 0.25 };
  let cur = score(p, hFov).cost;
  for (let it = 0; it < 900; it++) {
    const q = {
      az: p.az + rnd(-step.az, step.az),
      d: Math.max(0.35, p.d + rnd(-step.d, step.d)),
      h: Math.max(0.04, p.h + rnd(-step.h, step.h)),
      tx: p.tx + rnd(-step.tx, step.tx),
      tz: p.tz + rnd(-step.tz, step.tz),
    };
    const c = score(q, hFov).cost;
    if (c < cur) { p = q; cur = c; }
    if (it % 120 === 119) {
      step = { az: step.az * 0.6, d: step.d * 0.6, h: step.h * 0.6, tx: step.tx * 0.6, tz: step.tz * 0.6 };
    }
  }
  if (!best || cur < best.cost) best = { ...p, cost: cur };
}

const r = score(best, hFov);
const elev = Math.atan2(best.h, best.d) / RAD;
console.log('BEST', JSON.stringify({
  az: +best.az.toFixed(1), d: +best.d.toFixed(3), h: +best.h.toFixed(3),
  tx: +best.tx.toFixed(3), tz: +best.tz.toFixed(3),
  cost: best.cost.toExponential(2), elev: +elev.toFixed(1),
}));
console.log('errs', r.errs.map((e) => +e.toFixed(4)));
console.log('label box', JSON.stringify({
  minX: +r.lb.minX.toFixed(3), maxX: +r.lb.maxX.toFixed(3),
  minY: +r.lb.minY.toFixed(3), maxY: +r.lb.maxY.toFixed(3),
}));
console.log('cross', JSON.stringify({ right: r.cr.right && +r.cr.right.toFixed(3), bottom: r.cr.bottom && +r.cr.bottom.toFixed(3) }));
console.log('vfov', r.cam.vFov.toFixed(1));

/* 唱臂关键点落位 */
const D = 1.22, L = 1.02, pivotAz = 152;
const P = { x: Math.sin(pivotAz * RAD) * D, z: Math.cos(pivotAz * RAD) * D };
const armPts = {};
armPts.pivot = r.cam.project(P.x, 0, P.z);
for (const [name, rr] of [['outer', 0.925], ['mid', 0.68], ['inner', 0.43]]) {
  const a = (D * D - rr * rr + L * L) / (2 * D);
  const hh = Math.sqrt(Math.max(0, L * L - a * a));
  const u = { x: -P.x / D, z: -P.z / D };
  const perp = { x: -u.z, z: u.x };
  const c1 = { x: P.x + u.x * a + perp.x * hh, z: P.z + u.z * a + perp.z * hh };
  const c2 = { x: P.x + u.x * a - perp.x * hh, z: P.z + u.z * a - perp.z * hh };
  const c = c1.z < c2.z ? c1 : c2;
  armPts[name] = r.cam.project(c.x, 0.012, c.z);
}
for (const k of Object.keys(armPts)) {
  const p = armPts[k];
  console.log('arm.' + k, 'ndc', p.x.toFixed(2), p.y.toFixed(2), 'px', ((p.x + 1) / 2 * W).toFixed(0), ((1 - p.y) / 2 * H).toFixed(0));
}
