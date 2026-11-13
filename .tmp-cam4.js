/* 候选机位对照表：打印 label 尺寸、外缘穿框、唱臂关键点 */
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
  const C = {
    x: Math.sin(theta * RAD) * dist * cp,
    y: Math.sin(phi * RAD) * dist,
    z: Math.cos(theta * RAD) * dist * cp,
  };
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
  return { C, f, vFov, tanV, tanH, proj: (p) => projWith(f, p) };
}

function box(rig, r) {
  let minX = 9e9, maxX = -9e9, minY = 9e9, maxY = -9e9;
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2;
    const p = rig.proj({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r });
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

function cross(rig) {
  let right = null, bottom = null, prev = null;
  for (let i = 0; i <= 1440; i++) {
    const a = (i / 1440) * Math.PI * 2;
    const p = rig.proj({ x: Math.cos(a), y: 0, z: Math.sin(a) });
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

const PIVOT_AZ = 152, PIVOT_D = 1.22, ARM_L = 1.02;
const PIV = { x: Math.sin(PIVOT_AZ * RAD) * PIVOT_D, z: Math.cos(PIVOT_AZ * RAD) * PIVOT_D };
function stylus(rr) {
  const a = (PIVOT_D * PIVOT_D - rr * rr + ARM_L * ARM_L) / (2 * PIVOT_D);
  const hh = Math.sqrt(Math.max(0, ARM_L * ARM_L - a * a));
  const u = { x: -PIV.x / PIVOT_D, z: -PIV.z / PIVOT_D };
  const perp = { x: -u.z, z: u.x };
  const c1 = { x: PIV.x + u.x * a + perp.x * hh, z: PIV.z + u.z * a + perp.z * hh };
  const c2 = { x: PIV.x + u.x * a - perp.x * hh, z: PIV.z + u.z * a - perp.z * hh };
  return c1.z < c2.z ? c1 : c2;
}

function row(theta, phi, dist, hFov) {
  const rig = makeRig(theta, phi, dist, hFov, -0.71, 0.39);
  const lb = box(rig, 0.335), cr = cross(rig);
  const px = (p) => `${((p.x + 1) / 2 * W).toFixed(0)},${((1 - p.y) / 2 * H).toFixed(0)}`;
  const pv = rig.proj({ x: PIV.x, y: 0.02, z: PIV.z });
  const so = rig.proj({ ...stylus(0.925), y: 0.012 });
  const si = rig.proj({ ...stylus(0.43), y: 0.012 });
  console.log(
    `θ${theta} φ${phi} d${dist} fov${hFov} | label ${lb.w.toFixed(2)}x${lb.h.toFixed(2)} [${((lb.minX + 1) / 2 * W).toFixed(0)}..${((lb.maxX + 1) / 2 * W).toFixed(0)}]`,
    `| rim R=${cr.right === null ? '—' : cr.right.toFixed(2)} B=${cr.bottom === null ? '—' : cr.bottom.toFixed(2)}`,
    `| pivot ${px(pv)} outer ${px(so)} inner ${px(si)}`,
  );
}

for (const [t, p, d, f] of [
  [35, 18, 1.55, 58], [35, 20, 1.5, 58], [40, 22, 1.45, 62],
  [45, 20, 1.4, 62], [50, 22, 1.35, 66], [55, 24, 1.3, 70],
  [60, 20, 1.45, 62], [30, 24, 1.5, 60], [25, 22, 1.6, 56],
  [65, 22, 1.35, 66], [70, 18, 1.5, 58],
]) row(t, p, d, f);
