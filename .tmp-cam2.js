/* 用「仰角 + 方位角」为参数，解析反解机位/朝向/视场，使 label 落位与参考图一致 */
const RAD = Math.PI / 180;
const W = 1080, H = 710;
const aspect = W / H;
const LABEL_R = 0.335;

/* 参考图测量（NDC） */
const NX = -0.71;        // label 中心 x
const NY = 0.39;         // label 中心 y
const BOX_W = 0.80;      // label 宽度
const BOX_H = 0.465;     // label 高度

function basis(f) {
  let r = { x: -f.z, y: 0, z: f.x };
  const rl = Math.hypot(r.x, r.z);
  r = { x: r.x / rl, y: 0, z: r.z / rl };
  const u = {
    x: r.y * f.z - r.z * f.y,
    y: r.z * f.x - r.x * f.z,
    z: r.x * f.y - r.y * f.x,
  };
  return { r, u };
}
const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });

function project(C, f, hFov, p) {
  const { r, u } = basis(f);
  const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
  const tanV = Math.tan((vFov * RAD) / 2);
  const tanH = tanV * aspect;
  const v = sub(p, C);
  const z = dot(v, f);
  return { x: dot(v, r) / z / tanH, y: dot(v, u) / z / tanV, z };
}

/* 让 O 落在 (nx, ny) 的朝向 */
function aim(C, hFov, O, nx, ny) {
  let f = norm(sub(O, C));
  for (let i = 0; i < 24; i++) {
    const { r, u } = basis(f);
    const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
    const tanV = Math.tan((vFov * RAD) / 2);
    const tanH = tanV * aspect;
    const v = sub(O, C);
    const z = dot(v, f);
    const errX = (dot(v, r) / z / tanH) - nx;
    const errY = (dot(v, u) / z / tanV) - ny;
    if (Math.abs(errX) < 1e-6 && Math.abs(errY) < 1e-6) break;
    const T = add(add(O, mul(r, errX * tanH * z)), mul(u, errY * tanV * z));
    f = norm(sub(T, C));
  }
  return f;
}

function labelBox(C, f, hFov, r = LABEL_R) {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    const p = project(C, f, hFov, { x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r });
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function rimCross(C, f, hFov) {
  let right = null, bottom = null, prev = null;
  for (let i = 0; i <= 1440; i++) {
    const a = (i / 1440) * Math.PI * 2;
    const p = project(C, f, hFov, { x: Math.cos(a), y: 0, z: Math.sin(a) });
    if (prev) {
      if ((prev.x - 1) * (p.x - 1) <= 0 && Math.abs(p.x - prev.x) > 1e-9) {
        const t = (1 - prev.x) / (p.x - prev.x);
        const y = prev.y + (p.y - prev.y) * t;
        if (right === null || y > right) right = y;
      }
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

const O = { x: 0, y: 0, z: 0 };

function solve(theta, phi, hFov) {
  const d = { x: Math.sin(theta * RAD), z: Math.cos(theta * RAD) };
  // 先给个距离，二分出 label 宽度
  let lo = 0.6, hi = 6, best = null;
  for (let it = 0; it < 42; it++) {
    const dist = (lo + hi) / 2;
    const C = { x: d.x * dist * Math.cos(phi * RAD), y: dist * Math.sin(phi * RAD), z: d.z * dist * Math.cos(phi * RAD) };
    const f = aim(C, hFov, O, NX, NY);
    const box = labelBox(C, f, hFov);
    if (box.w < BOX_W) hi = dist; else lo = dist;
    best = { C, f, box, dist };
  }
  return best;
}

let rows = [];
for (let theta = 8; theta <= 74; theta += 2) {
  for (let phi = 12; phi <= 32; phi += 1) {
    for (const hFov of [46, 50, 54, 58, 62]) {
      const s = solve(theta, phi, hFov);
      const eh = Math.abs(s.box.h - BOX_H);
      const eC = Math.hypot(s.box.cx - NX, s.box.cy - NY);
      const cr = rimCross(s.C, s.f, hFov);
      const okRim = cr.right !== null && cr.bottom !== null;
      const score = eh * 1.0 + eC * 0.5 + (okRim ? 0 : 3);
      rows.push({ theta, phi, hFov, dist: s.dist, eh, eC, score, cr, box: s.box, C: s.C });
    }
  }
}
rows.sort((a, b) => a.score - b.score);
for (const r of rows.slice(0, 12)) {
  console.log(
    `θ=${r.theta} φ=${r.phi} hFov=${r.hFov} dist=${r.dist.toFixed(2)} h=${r.C.y.toFixed(3)}`,
    `| boxW=${r.box.w.toFixed(2)} boxH=${r.box.h.toFixed(3)} (Δh=${r.eh.toFixed(3)}) c=(${r.box.cx.toFixed(2)},${r.box.cy.toFixed(2)})`,
    `| rim right=${r.cr.right === null ? '—' : r.cr.right.toFixed(2)} bottom=${r.cr.bottom === null ? '—' : r.cr.bottom.toFixed(2)}`,
  );
}
