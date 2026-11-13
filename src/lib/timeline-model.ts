/**
 * 时间线模型：把 config/timeline.ts 的内容换算成唱片几何。
 *
 * 这一层是纯数据，不依赖 three，也不依赖 DOM：
 * - Astro 在服务端用它渲染右侧文案与隐藏的年份按钮；
 * - 客户端脚本用同一份结果驱动唱片、唱针与交互。
 *
 * 坐标约定：唱片半径 = 1，圆心在原点，唱片顶面在 y = 0。
 * 年份**按配置文件的书写顺序由内向外排列**：第一条（最早的年份）在最里圈，
 * 最后一条在最外圈。想改顺序只改 config/timeline.ts 的数组顺序即可。
 */

import type { TimelineItem, TimelineYear } from '../config/timeline';

/** 唱片几何参数（单位：唱片半径） */
export const DISC = {
  /** 盘面半径 */
  radius: 1,
  /** 盘体厚度，约为直径的 3.4% */
  thickness: 0.068,
  /** 中心 label 半径 */
  label: 0.335,
  /** 最内圈（配置里第一个年份，2023）的年轮半径 */
  ringInner: 0.43,
  /** 最外圈（配置里最后一个年份）的年轮半径 */
  ringOuter: 0.925,
} as const;

export interface TimelineSlide {
  /** 在整条时间线里的序号，0 = 最早 */
  index: number;
  /** 所属年份序号 */
  yearIndex: number;
  year: number;
  item: TimelineItem;
  /** 归一化进度 0..1 */
  progress: number;
}

export interface YearRing {
  index: number;
  year: number;
  /** 唱针落点半径 */
  radius: number;
  /** 可拾取的环形区间（相邻年轮的中点为界） */
  hitInner: number;
  hitOuter: number;
  /** 该年第一条与最后一条的序号 */
  first: number;
  last: number;
  /** 该年条目数 */
  count: number;
  /** 该年第一条的进度 */
  progress: number;
}

export interface TimelineModel {
  slides: TimelineSlide[];
  rings: YearRing[];
  /** 条目总数 */
  total: number;
  firstYear: number;
  lastYear: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function buildTimelineModel(years: TimelineYear[]): TimelineModel {
  const slides: TimelineSlide[] = [];

  years.forEach((entry, yearIndex) => {
    entry.items.forEach((item) => {
      slides.push({ index: slides.length, yearIndex, year: entry.year, item, progress: 0 });
    });
  });

  const total = slides.length;
  const last = Math.max(1, total - 1);
  for (const slide of slides) slide.progress = slide.index / last;

  const firstYear = years[0]?.year ?? 0;
  const lastYear = years[years.length - 1]?.year ?? firstYear;

  /* 年份由内向外排：配置里第一条（2023）贴 label，最后一条（2026）靠盘缘 */
  const span = DISC.ringOuter - DISC.ringInner;
  const step = years.length > 1 ? span / (years.length - 1) : 0;
  const half = Math.max(0.05, step / 2);

  const rings = years.map((entry, i) => {
    const radius = DISC.ringInner + step * i;
    const firstIndex = slides.findIndex((s) => s.yearIndex === i);
    const own = slides.filter((s) => s.yearIndex === i);

    /*
     * 拾取区间铺满整张盘面：相邻年轮取中点，最内圈一直延伸到 label 边缘、
     * 最外圈延伸到盘缘。极低机位下远侧年轮在屏幕上被压成一条线，
     * 命中判定走「指针投射到盘面后的半径」，不依赖可见几何，因此依旧可靠。
     */
    const hitInner = i === 0 ? DISC.label + 0.02 : radius - half;
    const hitOuter = i === years.length - 1 ? DISC.radius - 0.015 : radius + half;

    return {
      index: i,
      year: entry.year,
      radius,
      hitInner,
      hitOuter,
      first: firstIndex >= 0 ? firstIndex : 0,
      last: firstIndex >= 0 ? firstIndex + own.length - 1 : 0,
      count: own.length,
      progress: firstIndex >= 0 ? slides[firstIndex].progress : 0,
    };
  });

  return { slides, rings, total, firstYear, lastYear };
}

/** 进度 → 条目序号（四舍五入，与唱针所在年轮同一套判定） */
export function slideIndexAt(progress: number, total: number): number {
  if (total <= 1) return 0;
  return Math.round(clamp01(progress) * (total - 1));
}

/** 半径 → 年轮序号，不在任何年轮上返回 -1 */
export function ringIndexAt(radius: number, rings: YearRing[]): number {
  for (const ring of rings) {
    if (radius >= ring.hitInner && radius <= ring.hitOuter) return ring.index;
  }
  return -1;
}
