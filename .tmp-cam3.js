/* 相机反解 v2：机位用 (方位角 θ, 仰角 φ, 距离 d)；朝向用 (yaw, pitch) 相对盘心的偏移
   用交替二分把 label 中心钉到参考图位置，再二分距离把 label 宽度钉到参考图尺寸 */
const RAD = Math.PI / 180;
const W = 1080, H = 710;
const aspect = W / H;
const LABEL_R = 0.335;

const NX = -0.71, NY = 0.39, BOX_W = 0.80, BOX_H = 0.465;

const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

function basis(f) {
  const rl = Math.hypot(f.z, f.x);
  const r = { x: -f.z / rl, y: 0, z: f.x / rl };
  const u = {
    x: r.y * f.z - r.z * f.y,
    y: r.z * f.x - r.x * f.z,
    z: r.x * f.y - r.y * f.x,
  };
  return { r, u };
}

function camAt(theta, phi, dist) {
  const cp = Math.cos(phi * RAD);
  return {
    x: Math.sin(theta * RAD) * dist * cp,
    y: Math.sin(phi * RAD) * dist,
    z: Math.cos(theta * RAD) * dist * cp,
  };
}

function forwardFor(C, yaw, pitch) {
  const base = norm(sub({ x: 0, y: 0, z: 0 }, C));
  const { r, u } = basis(base);
  return norm({
    x: base.x + r.x * Math.tan(yaw) + u.x * Math.tan(pitch),
    y: base.y + r.y * Math.tan(yaw) + u.y * Math.tan(pitch),
    z: base.z + r.z * Math.tan(yaw) + u.z * Math.tan(pitch),
  });
}

function proj(C, f, hFov, p) {
  const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
  const tanV = Math.tan((vFov * RAD) / 2);
  const tanH = tanV * aspect;
  const { r, u } = basis(f);
  const v = sub(p, C);
  const z = dot(v, f);
  return { x: dot(v, r) / z / tanH, y: dot(v, u) / z / tanV, z };
}

function labelStats(C, f, hFov, r = LABEL_R) {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2;
    const p = proj(C, f, hFov, { x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r });
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

/* 用 yaw/pitch 把 label 中心（盘心）钉到 (NX, NY) */
function aim(C, hFov) {
  let yaw = 0, pitch = 0;
  const O = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < 40; k++) {
    const n = proj(C, forwardFor(C, yaw, pitch), hFov, O);
    const ex = n.x - NX, ey = n.y - NY;
    if (Math.abs(ex) < 1e-7 && Math.abs(ey) < 1e-7) break;
    const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
    const tanV = Math.tan((vFov * RAD) / 2);
    const tanH = tanV * aspect;
    yaw += Math.atan(ex * tanH);
    pitch += Math.atan(ey * tanV);
    // 防止幅度过大
    yaw = Math.max(-1.2, Math.min(1.2, yaw));
    pitch = Math.max(-0.9, Math.min(0.9, pitch));
  }
  return forwardFor(C, yaw, pitch);
}

function rimCross(C, f, hFov) {
  let right = null, bottom = null, prev = null;
  for (let i = 0; i <= 1440; i++) {
    const a = (i / 1440) * Math.PI * 2;
    const p = proj(C, f, hFov, { x: Math.cos(a), y: 0, z: Math.sin(a) });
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

/* 二分距离：label 宽度随距离单调递减 */
function fitDist(theta, phi, hFov) {
  let lo = 0.35, hi = 8;
  for (let i = 0; i < 44; i++) {
    const dist = (lo + hi) / 2;
    const C = camAt(theta, phi, dist);
    const f = aim(C, hFov);
    if (labelStats(C, f, hFov).w > BOX_W) lo = dist; else hi = dist;
  }
  const dist = (lo + hi) / 2;
  const C = camAt(theta, phi, dist);
  const f = aim(C, hFov);
  return { dist, C, f, box: labelStats(C, f, hFov) };
}

const rows = [];
for (let theta = 6; theta <= 80; theta += 1) {
  for (let phi = 10; phi <= 36; phi += 0.5) {
    for (const hFov of [42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74]) {
      const s = fitDist(theta, phi, hFov);
      const cr = rimCross(s.C, s.f, hFov);
      const dh = Math.abs(s.box.h - BOX_H);
      const okRim = cr.right !== null && cr.bottom !== null;
      const score =
        dh * 3 +
        (okRim ? 0 : 6) +
        (cr.right === null ? 0 : Math.abs(cr.right - 0.21)) +
        (cr.bottom === null ? 0 : Math.abs(cr.bottom + 0.3));
      rows.push({ theta, phi, hFov, dist: s.dist, C: s.C, box: s.box, cr, score, okRim });
    }
  }
}
rows.sort((a, b) => a.score - b.score);
for (const r of rows.slice(0, 14)) {
  console.log(
    `θ=${r.theta} φ=${r.phi} hFov=${r.hFov} d=${r.dist.toFixed(2)} h=${r.C.y.toFixed(3)}`,
    `| label ${r.box.w.toFixed(2)}x${r.box.h.toFixed(3)}`,
    `| rim R=${r.cr.right === null ? '—' : r.cr.right.toFixed(2)} B=${r.cr.bottom === null ? '—' : r.cr.bottom.toFixed(2)}`,
    `| score ${r.score.toFixed(3)}`,
  );
}

/* --- 调试：看外缘到底落在哪 --- */
{
  const theta = 20, phi = 22, hFov = 54;
  const s = fitDist(theta, phi, hFov);
  let minX = 9e9, maxX = -9e9, minY = 9e9, maxY = -9e9, behind = 0;
  for (let i = 0; i < 1440; i++) {
    const a = (i / 1440) * Math.PI * 2;
    const p = proj(s.C, s.f, hFov, { x: Math.cos(a), y: 0, z: Math.sin(a) });
    if (p.z <= 0) behind++;
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  console.log('DEBUG d=' + s.dist.toFixed(2), 'cam', JSON.stringify(s.C, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
  console.log('rim ndc box', { minX: +minX.toFixed(2), maxX: +maxX.toFixed(2), minY: +minY.toFixed(2), maxY: +maxY.toFixed(2), behind });
  console.log('label box', JSON.stringify(s.box, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
}
