/**
 * 黑胶的贴图。
 *
 * 全部用「唱片单位」绘制（半径 = 1，圆心在纹理中心），几何侧只负责把
 * 贴图贴到盘面上，因此年轮半径、沟槽、label 三者天然对齐。
 *
 * 2D 化之后只用得上 color 一张：盘面是一块平涂的墨，明暗交给几何色块，
 * 不再需要 roughness / normal 去「算」反光。
 */

import { DISC } from './timeline-model';

/** 确定性伪随机：每次构建的纹理完全一致，避免刷新就换一张脸 */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  // 之后一律按唱片单位书写
  ctx.setTransform(size / 2, 0, 0, size / 2, size / 2, 0);
  return [canvas, ctx];
}

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/* ---------------------------------------------------------------- 盘面颜色 */

function drawColor(ringRadii: number[]): HTMLCanvasElement {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(size);

  // 丝网印刷的墨版：整盘就是一块平涂的墨，没有渐变、没有噪点、没有拉丝。
  // 任何一点「不均匀」到了屏幕上都会读成写实，2D 化第一步就是把它们擦掉。
  ctx.fillStyle = '#151515';
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();

  // 年轮压痕：只剩一条极淡的细线，只负责交代位置，不承担明暗
  for (const r of ringRadii) {
    ctx.strokeStyle = 'rgba(245, 244, 241, 0.085)';
    ctx.lineWidth = 0.0022;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 导入区 / 导出区：两道线，盘面到此为止
  ctx.strokeStyle = 'rgba(245, 244, 241, 0.13)';
  ctx.lineWidth = 0.003;
  ctx.beginPath();
  ctx.arc(0, 0, 0.955, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 244, 241, 0.09)';
  ctx.lineWidth = 0.002;
  ctx.beginPath();
  ctx.arc(0, 0, 0.372, 0, Math.PI * 2);
  ctx.stroke();

  return canvas;
}

/* ------------------------------------------------------------- 盘面粗糙度 */

function drawRoughness(ringRadii: number[]): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);
  const rand = rng(778899);
  const between = (a: number, b: number) => a + rand() * (b - a);

  // 基值 0.30 左右，年轮处更亮一点，反光更「立」
  ctx.fillStyle = 'rgb(74, 74, 74)';
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();

  for (const r of ringRadii) {
    ctx.strokeStyle = 'rgb(52, 52, 52)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 大块的粗糙度起伏：反射会因此变得不均匀
  for (let i = 0; i < 42; i++) {
    const r = between(0.34, 1);
    const a = between(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const rad = between(0.05, 0.24);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const v = Math.round(between(60, 92));
    g.addColorStop(0, `rgba(${v}, ${v}, ${v}, 0.5)`);
    g.addColorStop(1, 'rgba(74, 74, 74, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中心 label 区域：纸面更粗糙
  ctx.fillStyle = 'rgb(168, 168, 168)';
  ctx.beginPath();
  ctx.arc(0, 0, DISC.label, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

/* --------------------------------------------------------------- 沟槽法线 */

/**
 * 同心沟槽的法线贴图。
 *
 * 沟槽是圆环，法线倾角随极角旋转，所以必须按像素烘焙，不能靠平铺。
 * 为省时间，斜率只跟半径有关：预先算一条 4096 长的斜率表，逐像素查表，
 * 再用 (dx, dy) / r 把倾斜方向转到切空间。
 */
function drawGrooveNormal(ringRadii: number[], size = 2048): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  const PITCH = 0.0062; // 沟槽间距（唱片单位）
  const AMP = 0.42; // 法线倾角强度
  const LUT = 4096;

  const slopes = new Float32Array(LUT);
  for (let i = 0; i < LUT; i++) {
    const r = (i + 0.5) / LUT;
    let slope = 0;

    if (r > DISC.label + 0.012 && r < DISC.radius - 0.012) {
      // 正弦截面的沟槽：斜率 = 余弦
      slope = AMP * Math.cos((r / PITCH) * Math.PI * 2);

      // 年轮所在的半径留出一小段「平滑带」，让年轮从沟槽里读得出来
      for (const ring of ringRadii) {
        const d = Math.abs(r - ring);
        if (d < 0.005) slope *= smoothstep(0.0008, 0.005, d);
      }

      // 盘缘与 label 附近渐隐，避免出现一圈生硬的断口
      slope *= smoothstep(DISC.label + 0.012, DISC.label + 0.05, r);
      slope *= 1 - smoothstep(DISC.radius - 0.045, DISC.radius - 0.012, r);
    }

    slopes[i] = slope;
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size / 2;
  const inv = 1 / half;

  for (let y = 0; y < size; y++) {
    const py = (y + 0.5 - half) * inv;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5 - half) * inv;
      const r = Math.sqrt(px * px + py * py);
      const p = (row + x) * 4;

      let nx = 0;
      let ny = 0;
      if (r > 0.001 && r < 0.9995) {
        const s = slopes[(r * (LUT - 1)) | 0];
        if (s !== 0) {
          nx = (-s * px) / r;
          ny = (-s * py) / r;
        }
      }

      const k = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      data[p] = ((nx * k * 0.5 + 0.5) * 255) | 0;
      data[p + 1] = ((ny * k * 0.5 + 0.5) * 255) | 0;
      data[p + 2] = ((k * 0.5 + 0.5) * 255) | 0;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/* ------------------------------------------------------------------ 中心标 */

export interface LabelTexture {
  canvas: HTMLCanvasElement;
  /** logo 画上去之后 resolve，用于贴图重传 */
  ready: Promise<void>;
}

/**
 * 中心 label：头像直接**铺满**整个圆。
 *
 * 没有纸纹、没有环形小字、没有小 logo——就是把 public/logo.png 按 cover 裁切
 * 填满 label 圆（超出圆的部分被裁掉），像一张印满整面的贴纸。
 * 图还没加载完时先铺一层纸色兜底，加载完再重绘。
 */
export function buildLabelTexture(): LabelTexture {
  const SIZE = 1024;
  const R = SIZE / 2;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  const circle = (r: number) => {
    ctx.beginPath();
    ctx.arc(R, R, r, 0, Math.PI * 2);
  };

  const paint = (logo: HTMLImageElement | null) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    // 兜底底色（图片没到位时不会露出黑洞）
    ctx.fillStyle = '#ece8e0';
    circle(R);
    ctx.fill();

    if (logo && logo.width && logo.height) {
      ctx.save();
      circle(R);
      ctx.clip();
      // cover：短边铺满，长边溢出后由圆形裁掉，保证不留白边
      const scale = Math.max((R * 2) / logo.width, (R * 2) / logo.height);
      const w = logo.width * scale;
      const h = logo.height * scale;
      ctx.drawImage(logo, R - w / 2, R - h / 2, w, h);
      ctx.restore();
      return;
    }

    // 图挂了：留一个中性字标，至少不是空白
    ctx.fillStyle = 'rgba(42, 38, 32, 0.32)';
    ctx.font = '600 120px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('JIN', R, R);
  };

  paint(null);

  const base = import.meta.env.BASE_URL ?? '/';
  const img = new Image();
  const ready = new Promise<void>((resolve) => {
    img.onload = () => {
      paint(img);
      resolve();
    };
    img.onerror = () => resolve();
  });
  img.src = `${base.replace(/\/$/, '')}/logo.png`;

  return { canvas, ready };
}


/* ------------------------------------------------------- 地面上的年份数字 */

/**
 * 展示字体只挑系统里最粗、最方的那几款：
 * Arial Black / Helvetica Neue Heavy 的骨架最方，Impact 兜底（窄一点，但够黑）。
 */
const YEAR_FONT =
  '"Arial Black", "Archivo Black", "Helvetica Neue", "Segoe UI Black", Impact, "PingFang SC", sans-serif';

/** 墨色：纯黑压在纸色背景上太生硬，退一档成灰黑 */
const YEAR_INK = '#3d3d3d';

export interface YearPlate {
  canvas: HTMLCanvasElement;
  /** 画面宽高比：几何侧按它算牌子的宽度 */
  aspect: number;
  /** 换一个年份重绘（同一张画布，比例不会变） */
  paint(year: number): void;
}

/**
 * 年份牌贴图：纯黑、极粗、无衬线，四周不留大边（画布就是字的墨迹框）。
 *
 * 版心按 "0000" 一次性定死 —— 数字字体是等宽的，四个字符
 * 之后换成年份也只是把新的四个数字画进同一块区域，牌面不会忽宽忽窄。
 */
export function buildYearPlate(year: number): YearPlate {
  const FONT_PX = 300;
  /** 字距（em）：收紧一点，四个数字咬得更紧，更像一块整体 */
  const TRACKING = -0.03;
  /** 上下各留 3px，防止反锯齿被裁掉 */
  const BLEED = 3;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  const font = `900 ${FONT_PX}px ${YEAR_FONT}`;
  ctx.font = font;

  const box = ctx.measureText('0000');
  const cap = Math.ceil(box.actualBoundingBoxAscent || FONT_PX * 0.73);
  canvas.width = Math.max(2, Math.ceil(box.width));
  canvas.height = cap + BLEED * 2;

  const paint = (value: number) => {
    // 改 canvas 尺寸会重置上下文状态，所以每次重绘都要重新声明一遍
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = font;
    ctx.fillStyle = YEAR_INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // letterSpacing 在旧浏览器里没有，写不进去就算了
    try {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${TRACKING}em`;
    } catch {
      /* 忽略 */
    }
    ctx.fillText(String(value), 0, cap + BLEED);
  };

  paint(year);

  return { canvas, aspect: canvas.width / canvas.height, paint };
}

/* --------------------------------------------------------------- 摄影棚环境 */

/** 一束柔光箱：把径向渐变按椭圆缩放后叠上去 */
function softbox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  intensity: number,
  color: [number, number, number] = [255, 250, 240],
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  const [r, gr, b] = color;
  g.addColorStop(0, `rgba(${r}, ${gr}, ${b}, ${intensity})`);
  g.addColorStop(0.45, `rgba(${r}, ${gr}, ${b}, ${intensity * 0.5})`);
  g.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 等距柱状投影的「摄影棚」：黑胶的全部反光都来自这张图。
 * 主光在左上、右侧一条长灯管当轮廓光、地平线一道细亮线勾盘缘。
 */
export function buildStudioEnv(): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#2a2a2d');
  sky.addColorStop(0.32, '#1a1a1c');
  sky.addColorStop(0.5, '#111112');
  sky.addColorStop(0.62, '#0b0b0c');
  sky.addColorStop(1, '#040405');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 主光：左上一大片柔光
  softbox(ctx, W * 0.24, H * 0.2, W * 0.26, H * 0.3, -0.28, 0.95);
  softbox(ctx, W * 0.1, H * 0.1, W * 0.12, H * 0.14, 0, 0.55, [255, 244, 228]);

  // 右侧长条灯管
  softbox(ctx, W * 0.66, H * 0.26, W * 0.035, H * 0.26, 0.06, 0.9, [255, 252, 246]);
  softbox(ctx, W * 0.74, H * 0.3, W * 0.02, H * 0.18, 0, 0.6, [240, 244, 255]);

  // 后方一盏弱一点，让远侧不至于死黑
  softbox(ctx, W * 0.47, H * 0.34, W * 0.14, H * 0.1, 0, 0.22);

  // 地平线细亮线：勾出盘缘的那一道
  const horizon = ctx.createLinearGradient(0, H * 0.46, 0, H * 0.55);
  horizon.addColorStop(0, 'rgba(255, 250, 240, 0)');
  horizon.addColorStop(0.5, 'rgba(255, 250, 240, 0.5)');
  horizon.addColorStop(1, 'rgba(255, 250, 240, 0)');
  ctx.fillStyle = horizon;
  ctx.fillRect(0, H * 0.46, W, H * 0.09);

  // 地面一侧的暖反光
  softbox(ctx, W * 0.3, H * 0.78, W * 0.3, H * 0.16, 0, 0.1, [255, 226, 190]);

  return canvas;
}

/* --------------------------------------------------- 唱片下面的接触阴影 */

/** 盘体与台面之间的接地阴影，叠在台面上让唱片「坐实」 */
export function buildContactShadow(): HTMLCanvasElement {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size);

  const g = ctx.createRadialGradient(0, 0, 0.55, 0, 0, 1.5);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  g.addColorStop(0.78, 'rgba(0, 0, 0, 0.07)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-1.5, -1.5, 3, 3);

  return canvas;
}

export interface RecordMaps {
  color: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  normal: HTMLCanvasElement;
}

export function buildRecordMaps(ringRadii: number[]): RecordMaps {
  return {
    color: drawColor(ringRadii),
    roughness: drawRoughness(ringRadii),
    normal: drawGrooveNormal(ringRadii),
  };
}
