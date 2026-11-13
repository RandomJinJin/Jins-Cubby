/* 目标：label 中心 (-0.72,0.37) 宽 0.75；外缘最低点 y≈-0.97；外缘最右点 x≈0.94 */
const RAD = Math.PI / 180;
const W = 1080, H = 710, aspect = W / H;

const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function basis(f) {
  const rl = Math.hypot(f.z, f.x);
  const r = { x: -f.z / rl, y: 0, z: f.x / rl };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  return { r, u };
}
function rig(theta, phi, dist, hFov, nx, ny) {
  const cp = Math.cos(phi * RAD);
  const C = { x: Math.sin(theta * RAD) * dist * cp, y: Math.sin(phi * RAD) * dist, z: Math.cos(theta * RAD) * dist * cp };
  const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
  const tanV = Math.tan((vFov * RAD) / 2), tanH = tanV * aspect;
  const base = norm(sub({ x: 0, y: 0, z: 0 }, C));
  const b0 = basis(base);
  let yaw = 0, pitch = 0;
  const projWith = (f, p) => {
    const { r, u } = basis(f);
    const v = sub(p, C); const z = dot(v, f);
    return { x: dot(v, r) / z / tanH, y: dot(v, u) / z / tanV, z };
  };
  const forward = () => norm({
    x: base.x + b0.r.x * Math.tan(yaw) + b0.u.x * Math.tan(pitch),
    y: base.y + b0.r.y * Math.tan(yaw) + b0.u.y * Math.tan(pitch),
    z: base.z + b0.r.z * Math.tan(yaw) + b0.u.z * Math.tan(pitch),
  });
  for (let k = 0; k < 60; k++) {
    const n = projWith(forward(), { x: 0, y: 0, z: 0 });
    const ex = n.x - nx, ey = n.y - ny;
    if (Math.abs(ex) < 1e-9 && Math.abs(ey) < 1e-9) break;
    yaw += Math.atan(ex * tanH); pitch += Math.atan(ey * tanV);
  }
  const f = forward();
  return { C, f, vFov, proj: (p) => projWith(f, p) };
}
function discStats(r, radius) {
  let minX = 9e9, maxX = -9e9, minY = 9e9, maxY = -9e9;
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    const p = r.proj({ x: Math.cos(a) * radius, y: 0, z: Math.sin(a) * radius });
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

const rows = [];
for (let theta = 10; theta <= 70; theta += 1) {
  for (let phi = 10; phi <= 32; phi += 0.5) {
    for (const hFov of [40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80]) {
      // 二分距离让 label 宽度 = 0.75
      let lo = 0.5, hi = 9;
      for (let i = 0; i < 40; i++) {
        const d = (lo + hi) / 2;
        const g = rig(theta, phi, d, hFov, -0.72, 0.37);
        if (discStats(g, 0.335).w > 0.75) lo = d; else hi = d;
      }
      const d = (lo + hi) / 2;
      const g = rig(theta, phi, d, hFov, -0.72, 0.37);
      const lb = discStats(g, 0.335), rim = discStats(g, 1);
      const score = Math.abs(rim.minY + 0.97) * 1.0 + Math.abs(rim.maxX - 0.94) * 1.0 + Math.abs(lb.h - 0.46) * 1.2;
      rows.push({ theta, phi, hFov, d, lb, rim, score });
    }
  }
}
rows.sort((a, b) => a.score - b.score);
for (const r of rows.slice(0, 10)) {
  console.log(
    `θ${r.theta} φ${r.phi} fov${r.hFov} d=${r.d.toFixed(2)} h=${(r.d * Math.sin(r.phi * RAD)).toFixed(3)}`,
    `| label ${r.lb.w.toFixed(2)}x${r.lb.h.toFixed(2)}`,
    `| rim x[${r.rim.minX.toFixed(2)},${r.rim.maxX.toFixed(2)}] y[${r.rim.minY.toFixed(2)},${r.rim.maxY.toFixed(2)}]`,
    `| ${r.score.toFixed(3)}`,
  );
}
