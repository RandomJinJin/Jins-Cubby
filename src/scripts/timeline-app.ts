/**
 * Timeline 页的控制器。
 *
 * 全场只有一份状态：progress（0–1）。
 * 唱片转角、唱针落点、当前年份、右侧文案、进度条，全部由它推导，
 * 任何一块都不许自己算一套进度。
 *
 * 相机不在这里，也不在别处——它在 timeline-stage.ts 建好之后就锁死了。
 */

import { TIMELINE } from '../config/timeline';
import { buildTimelineModel, slideIndexAt } from '../lib/timeline-model';
import { mountTimelineStage, type StageHandle } from './timeline-stage';

const model = buildTimelineModel(TIMELINE);

/** 交互手感参数 */
const FEEL = {
  /** 滚轮多少像素推进一条内容 */
  wheelPxPerItem: 210,
  /** 滚轮阻尼，越大跟手越紧 */
  damp: 9,
  /** 整条时间线的播放时长（秒） */
  duration: 44,
  /** 触摸拖动多少像素推进一条内容 */
  dragPxPerItem: 150,
};

const root = document.querySelector<HTMLElement>('[data-timeline]');

if (root) {
  const stageHost = root.querySelector<HTMLElement>('[data-stage]');
  const yearEl = root.querySelector<HTMLElement>('[data-year]');
  const tip = root.querySelector<HTMLElement>('[data-tip]');
  const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-slide]'));
  const jumps = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-jump]'));

  const state = {
    progress: 0,
    target: 0,
    playing: false,
    /** 暂停在中途：true 时按钮显示「继续」 */
    paused: false,
    index: 0,
    yearIndex: 0,
  };

  // 从头播放前的回卷
  let pendingStart = false;
  let hoverRing: number | null = null;
  let hoverLabel = false;
  let pointer = { x: 0, y: 0 };

  /* ------------------------------------------------------------- 文案渲染 */

  const renderSlide = (index: number) => {
    slides.forEach((el, i) => {
      const on = i === index;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
  };

  const renderYear = (yearIndex: number) => {
    const ring = model.rings[yearIndex];
    if (!ring) return;

    // 画面上的年份现在印在 3D 的「地面」上，DOM 这颗只留给读屏与无 WebGL 兜底
    if (yearEl && yearEl.textContent !== String(ring.year)) {
      yearEl.textContent = String(ring.year);
    }
    stage?.setYear(ring.year);

    jumps.forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-jump') === String(ring.year));
    });
  };

  /** 播放状态只影响页面上的 data-mode（以及头像 hover 提示的措辞） */
  const renderMode = () => {
    root?.setAttribute('data-mode', state.playing ? 'playing' : state.paused ? 'paused' : 'explore');
    if (hoverLabel) showTip(labelHint());
  };

  /** 头像 hover 时提示下一步动作 */
  const labelHint = () => (state.playing ? '暂停' : state.paused ? '继续播放' : '播放');

  /* --------------------------------------------------------------- 3D 舞台 */

  /** 3D 起不来（无 WebGL / 驱动异常）时不要让整页脚本一起挂掉 */
  function mountStage(host: HTMLElement): StageHandle | null {
    try {
      return mountTimelineStage(host, model, {
        onFrame: (dt) => advance(dt),
        onHoverRing: (index) => {
          hoverRing = index;
          if (index === null) {
            if (!hoverLabel) hideTip();
            return;
          }
          const ring = model.rings[index];
          if (!ring) return;
          showTip(`${ring.year} 年 · ${ring.count} 条`);
        },
        onPickRing: (index) => {
          const ring = model.rings[index];
          if (ring) jumpTo(ring.progress);
        },
        onHoverLabel: (on) => {
          hoverLabel = on;
          if (on) showTip(labelHint());
          else if (hoverRing === null) hideTip();
        },
        onPickLabel: () => togglePlay(),
        onAnchor: (x, y) => {
          root?.style.setProperty('--anchor-x', `${x.toFixed(1)}px`);
          root?.style.setProperty('--anchor-y', `${y.toFixed(1)}px`);
        },
      });
    } catch (err) {
      console.warn('[timeline] 3D 场景初始化失败，退回纯文字模式', err);
      return null;
    }
  }

  const stage: StageHandle | null = stageHost ? mountStage(stageHost) : null;

  // 没有 3D 就没有「地面」：把年份退回成页面上的普通文字
  if (!stage) root.classList.add('is-flat');

  /* --------------------------------------------------------------- 提示框 */

  const moveTip = () => {
    if (!tip) return;
    tip.style.transform = `translate3d(${pointer.x + 16}px, ${pointer.y - 10}px, 0)`;
  };

  function showTip(text: string) {
    if (!tip) return;
    if (tip.textContent !== text) tip.textContent = text;
    tip.classList.add('is-visible');
    moveTip();
  }

  function hideTip() {
    tip?.classList.remove('is-visible');
  }

  /* --------------------------------------------------------------- 状态推进 */

  const advance = (dt: number) => {
    if (state.playing) {
      state.progress = Math.min(1, state.progress + dt / FEEL.duration);
      state.target = state.progress;
      if (state.progress >= 1) {
        // 到结尾就停下，不自动循环
        state.playing = false;
        state.paused = false;
        renderMode();
      }
    } else if (pendingStart) {
      state.target = 0;
      state.progress += (0 - state.progress) * Math.min(1, dt * 7);
      if (state.progress < 0.004) {
        state.progress = 0;
        pendingStart = false;
        state.playing = true;
        state.paused = false;
        renderMode();
      }
    } else if (!state.paused) {
      const k = 1 - Math.exp(-dt * FEEL.damp);
      state.progress += (state.target - state.progress) * k;
      if (Math.abs(state.target - state.progress) < 0.0004) state.progress = state.target;
    }

    const index = slideIndexAt(state.progress, model.total);
    if (index !== state.index) {
      state.index = index;
      renderSlide(index);
    }

    const yearIndex = model.slides[index]?.yearIndex ?? 0;
    if (yearIndex !== state.yearIndex) {
      state.yearIndex = yearIndex;
      renderYear(yearIndex);
    }

    stage?.sync({ progress: state.progress, yearIndex, slideIndex: index });
  };

  /* --------------------------------------------------------------- 控制动作 */

  const pause = () => {
    state.playing = false;
    state.paused = state.progress > 0.001 && state.progress < 0.999;
    state.target = state.progress;
    renderMode();
  };

  const resume = () => {
    if (state.progress >= 0.999) {
      start();
      return;
    }
    state.playing = true;
    state.paused = false;
    renderMode();
  };

  const start = () => {
    pendingStart = true;
    state.playing = false;
    state.paused = false;
    renderMode();
  };

  /**
   * 点击唱片中心头像：一次播放，再次暂停，再次继续。
   * 放到结尾后再点，会从头重播（start 自带回卷）。
   */
  const togglePlay = () => {
    if (state.playing) pause();
    else if (state.paused) resume();
    else start();
  };

  /** 跳到某个进度（年轮点击 / 年份按钮） */
  const jumpTo = (progress: number) => {
    state.playing = false;
    state.paused = false;
    pendingStart = false;
    state.target = Math.min(1, Math.max(0, progress));
    renderMode();
  };

  const step = (delta: number) => {
    const per = model.total > 1 ? 1 / (model.total - 1) : 1;
    jumpTo(Math.round((state.progress + per * delta) * 1000) / 1000);
  };

  /* ------------------------------------------------------------------- 输入 */

  // 滚轮：探索时间线；播放中滚动则自动暂停并转入探索
  root.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return; // 交给浏览器的缩放
      e.preventDefault();

      if (state.playing) {
        state.playing = false;
        state.paused = false;
        renderMode();
      } else if (state.paused) {
        // 暂停中滚动 = 直接接管进度，退回探索模式
        state.paused = false;
        renderMode();
      }
      pendingStart = false;

      const delta = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 720 : 1);
      const per = model.total > 1 ? 1 / (model.total - 1) : 1;
      state.target = Math.min(1, Math.max(0, state.target + (delta / FEEL.wheelPxPerItem) * per));
    },
    { passive: false },
  );

  // 触屏上下拖动
  let touchStartY: number | null = null;
  let touchStartProgress = 0;

  root.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return;
      touchStartY = e.clientY;
      touchStartProgress = state.target;
      if (state.playing || state.paused) {
        state.playing = false;
        state.paused = false;
        renderMode();
      }
      pendingStart = false;
    },
    { passive: true },
  );

  root.addEventListener(
    'pointermove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      if (tip?.classList.contains('is-visible')) moveTip();

      if (e.pointerType !== 'touch' || touchStartY === null) return;
      const per = model.total > 1 ? 1 / (model.total - 1) : 1;
      const dy = touchStartY - e.clientY;
      state.target = Math.min(
        1,
        Math.max(0, touchStartProgress + (dy / FEEL.dragPxPerItem) * per),
      );
    },
    { passive: true },
  );

  const endTouch = () => {
    touchStartY = null;
  };
  root.addEventListener('pointerup', endTouch, { passive: true });
  root.addEventListener('pointercancel', endTouch, { passive: true });

  // 键盘
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' || e.code === 'Space') {
      // 焦点在按钮/链接上时交给浏览器，避免一次空格触发两次
      if (e.target instanceof HTMLElement && e.target.closest('button, a')) return;
      e.preventDefault();
      togglePlay();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      jumpTo(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      jumpTo(1);
    }
  });

  // 年份按钮（键盘入口）
  for (const btn of jumps) {
    btn.addEventListener('click', () => {
      const year = Number(btn.getAttribute('data-jump'));
      const ring = model.rings.find((r) => r.year === year);
      if (ring) jumpTo(ring.progress);
    });
  }

  /* ------------------------------------------------------------ 初始化 & 循环 */

  state.index = 0;
  state.yearIndex = model.slides[0]?.yearIndex ?? 0;
  renderSlide(0);
  renderYear(state.yearIndex);
  renderMode();

  // 没有 WebGL 时也要能用：自己跑一条同样的帧循环
  if (!stage) {
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      if (!document.hidden) advance(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
