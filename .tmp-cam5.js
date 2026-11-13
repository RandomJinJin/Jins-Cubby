/* 固定机位，扫唱臂转轴方位角，看唱臂在画面里的落位 */
const RAD = Math.PI / 180;
const W = 1080, H = 710;
const aspect = W / H;

const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function basis(f) {
  const rl = Math.hypot(f.z, f.x);
  const r = { x: -f.z / rl, y: 0, z: f.x / rl };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  return { r, u };
}
function makeRig(theta, phi, dist, hFov, nx, ny) {
  const cp = Math.cos(phi * RAD);
  const C = { x: Math.sin(theta * RAD) * dist * cp, y: Math.sin(phi * RAD) * dist, z: Math.cos(theta * RAD) * dist * cp };
  const vFov = 2 * Math.atan(Math.tan((hFov * RAD) / 2) / aspect) / RAD;
  const tanV = Math.tan((vFov * RAD) / 2);
  const tanH = tanV * aspect;
  const base = norm(sub({ x: 0, y: 0, z: 0 }, C));
  const b0 = basis(base);
  let yaw = 0, pitch = 0;
  const projWith = (f, p) => {
    const { r, u } = basis(f);
    const v = sub(p, C);
    const z = dot(v, f);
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
    if (Math.abs(ex) < 1e-8 && Math.abs(ey) < 1e-8) break;
    yaw += Math.atan(ex * tanH);
    pitch += Math.atan(ey * tanV);
  }
  const f = forward();
  return { C, f, vFov, proj: (p) => projWith(f, p) };
}

const THETA = 38, PHI = 21, DIST = 1.52, HFOV = 60;
const rig = makeRig(THETA, PHI, DIST, HFOV, -0.71, 0.39);
const px = (p) => `${(((p.x + 1) / 2) * W).toFixed(0)},${(((1 - p.y) / 2) * H).toFixed(0)}`;

console.log('cam', JSON.stringify(rig.C, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)), 'vfov', rig.vFov.toFixed(1));

function box(r) {
  let minX = 9e9, maxX = -9e9, minY = 9e9, maxY = -9e9;
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2;
    const p = rig.proj({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r });
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}
for (const r of [0.335, 0.43, 0.68, 0.925, 1.0]) {
  const b = box(r);
  console.log(`r=${r}  ndc x[${b.minX.toFixed(2)},${b.maxX.toFixed(2)}] y[${b.minY.toFixed(2)},${b.maxY.toFixed(2)}]  px x[${((b.minX + 1) / 2 * W).toFixed(0)},${((b.maxX + 1) / 2 * W).toFixed(0)}] y[${((1 - b.maxY) / 2 * H).toFixed(0)},${((1 - b.minY) / 2 * H).toFixed(0)}]`);
}

const ARM_L = 1.02, PIVOT_D = 1.22;
function stylus(azDeg, rr) {
  const P = { x: Math.sin(azDeg * RAD) * PIVOT_D, z: Math.cos(azDeg * RAD) * PIVOT_D };
  const a = (PIVOT_D * PIVOT_D - rr * rr + ARM_L * ARM_L) / (2 * PIVOT_D);
  const hh = Math.sqrt(Math.max(0, ARM_L * ARM_L - a * a));
  const u = { x: -P.x / PIVOT_D, z: -P.z / PIVOT_D };
  const perp = { x: -u.z, z: u.x };
  const c1 = { x: P.x + u.x * a + perp.x * hh, z: P.z + u.z * a + perp.z * hh };
  const c2 = { x: P.x + u.x * a - perp.x * hh, z: P.z + u.z * a - perp.z * hh };
  return { P, c: c1.z < c2.z ? c1 : c2 };
}

console.log('\n--- 转轴方位扫描 ---');
for (let az = 100; az <= 230; az += 10) {
  const o = stylus(az, 0.925), i = stylus(az, 0.43);
  const pv = rig.proj({ x: o.P.x, y: 0.02, z: o.P.z });
  const so = rig.proj({ ...o.c, y: 0.012 });
  const si = rig.proj({ ...i.c, y: 0.012 });
  console.log(`az=${az} pivot ${px(pv)} (ndc ${pv.x.toFixed(2)},${pv.y.toFixed(2)}) | outer ${px(so)} | inner ${px(si)}`);
}
