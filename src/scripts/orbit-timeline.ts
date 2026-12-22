/**
 * Orbit Timeline 的客户端控制器。
 *
 * 状态只有 selected / hover：轨道节点由 requestAnimationFrame 沿各自半径
 * 匀速运行；展开卡片时暂停转动，并把卡片摆在选中节点旁边。
 */

interface FlatEvent {
  yi: number;
  ei: number;
  a0: number;
  date: string;
  year: string;
  title: string;
  description: string;
  node: HTMLButtonElement;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 年轮槽位总数：第一个年份在内圈，之后每年向外占一圈。
 * 预留 6 圈（与最初 2021–2026 的间距一致），超过 6 个年份时自动压缩间距。
 */
const RING_SLOTS = 6;

function mount(root: HTMLElement): void {
  const orbits = Array.from(root.querySelectorAll<HTMLElement>('[data-orbit]'));
  const years = Array.from(root.querySelectorAll<HTMLButtonElement>('.ot-year'));
  const nodes = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-node]'));
  const emits = Array.from(root.querySelectorAll<HTMLElement>('.ot-emit'));
  const core = root.querySelector<HTMLElement>('[data-core]');
  const card = root.querySelector<HTMLElement>('[data-card]');
  const cardMeta = root.querySelector<HTMLElement>('[data-card-meta]');
  const cardCount = root.querySelector<HTMLElement>('[data-card-count]');
  const cardTitle = root.querySelector<HTMLElement>('[data-card-title]');
  const cardText = root.querySelector<HTMLElement>('[data-card-text]');
  const stepButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-step]'));

  if (!nodes.length || !years.length) return;

  const flat: FlatEvent[] = nodes.map((node) => ({
    yi: Number(node.dataset.yearIndex ?? 0),
    ei: Number(node.dataset.eventIndex ?? 0),
    a0: Number(node.dataset.a0 ?? 0),
    date: node.dataset.date ?? '',
    year: node.dataset.year ?? '',
    title: node.dataset.title ?? '',
    description: node.dataset.description ?? '',
    node,
  }));

  const rawSpeed = Number(root.dataset.speed);
  const speed = Number.isFinite(rawSpeed) ? rawSpeed : 1;
  const direction = root.dataset.direction === 'alternate' ? 'alternate' : 'same';
  const showYears = root.dataset.showYears !== 'false';
  const intro = root.dataset.intro !== 'false';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let sel = -1;
  let hover = -1;
  let shown = intro ? 0 : years.length;
  let nodesShown = intro ? 0 : years.length;

  /* 动画时间累积（秒），只在没有悬停与选中时推进 */
  let t = 0;
  let sx = 0;
  let sy = 0;

  const geo = {
    w: 0,
    h: 0,
    cx: 0,
    cy: -1,
    cyBase: 0,
    cyUp: 0,
    narrow: false,
    r: [] as number[],
  };

  const placeY = () => {
    const top = `${geo.cy}px`;
    orbits.forEach((el) => {
      el.style.top = top;
    });
    years.forEach((el, i) => {
      el.style.top = `${geo.cy - (geo.r[i] ?? 0)}px`;
    });
    if (core) core.style.top = top;
    emits.forEach((el) => {
      el.style.top = top;
    });
  };

  const placeGaps = () => {
    const k = 180 / Math.PI;
    orbits.forEach((el, i) => {
      if (!showYears) {
        el.style.setProperty('--ot-g0', '0deg');
        el.style.setProperty('--ot-g1', '0deg');
        return;
      }
      const r = geo.r[i] || 1;
      const hw = (years[i]?.offsetWidth ?? 0) / 2;
      el.style.setProperty('--ot-g0', `${((hw + 1) / r) * k}deg`);
      el.style.setProperty('--ot-g1', `${((hw + 18) / r) * k}deg`);
    });
  };

  const layout = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const m = Math.min(w, h);
    const n = years.length;

    geo.w = w;
    geo.h = h;
    geo.cx = w / 2;
    geo.cyBase = h / 2;
    geo.cyUp = Math.min(h / 2, w * 0.5 + 24);
    geo.narrow = w < 640;
    if (geo.cy < 0) geo.cy = geo.cyBase;

    const r0 = Math.max(58, m * 0.11);
    const r1 = m * 0.46;
    const slots = Math.max(RING_SLOTS, n);
    const step = n > 1 ? (r1 - r0) / (slots - 1) : 0;
    geo.r = years.map((_, i) => r0 + step * i);

    orbits.forEach((el, i) => {
      const d = geo.r[i] * 2;
      el.style.width = `${d}px`;
      el.style.height = `${d}px`;
    });

    years.forEach((el) => {
      el.style.left = `${geo.cx}px`;
    });

    const cd = Math.round(Math.min(56, (geo.r[0] ?? 60) * 0.52));
    if (core) {
      core.style.width = `${cd}px`;
      core.style.height = `${cd}px`;
      core.style.margin = `${-cd / 2}px 0 0 ${-cd / 2}px`;
      core.style.setProperty('--ot-cs', `${cd}px`);
    }

    emits.forEach((el) => {
      el.style.setProperty('--ot-from', `${cd + 2}px`);
      el.style.setProperty('--ot-to', `${(geo.r[0] ?? 60) * 2 - 14}px`);
    });

    placeGaps();
    placeY();
  };

  const sync = () => {
    const activeYear = sel >= 0 ? (flat[sel]?.yi ?? -1) : hover;
    const cur = sel >= 0 ? flat[sel] : null;

    root.classList.toggle('ot-focus', activeYear >= 0);

    orbits.forEach((el, i) => {
      el.classList.toggle('ot-on', i === activeYear);
      el.classList.toggle('ot-hidden', i >= shown);
    });

    years.forEach((el, i) => {
      el.classList.toggle('ot-on', i === activeYear);
      el.classList.toggle('ot-hidden', i >= shown);
    });

    flat.forEach((f, i) => {
      f.node.classList.toggle('ot-on', f.yi === activeYear);
      f.node.classList.toggle('ot-sel', i === sel);
      f.node.classList.toggle('ot-hidden', f.yi >= nodesShown);
      f.node.setAttribute('aria-pressed', String(i === sel));
    });

    if (card) {
      card.classList.toggle('ot-open', !!cur);
      card.setAttribute('aria-hidden', cur ? 'false' : 'true');
      card.toggleAttribute('inert', !cur);
    }

    if (cur) {
      if (cardMeta) cardMeta.textContent = cur.date ? `${cur.date} ${cur.year}` : cur.year;
      if (cardCount) cardCount.textContent = `${pad(sel + 1)} / ${pad(flat.length)}`;
      if (cardTitle) cardTitle.textContent = cur.title;
      if (cardText) {
        cardText.textContent = cur.description;
        cardText.hidden = !cur.description;
      }
    }
  };

  const placeNodes = () => {
    const r0 = geo.r[0] ?? 0;
    flat.forEach((f, i) => {
      const r = geo.r[f.yi] ?? 0;
      const dir = direction === 'alternate' && f.yi % 2 ? -1 : 1;
      const a = f.a0 + dir * t * ((0.16 * r0) / (r || 1));
      const x = geo.cx + r * Math.cos(a);
      const y = geo.cy + r * Math.sin(a);
      f.node.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(var(--ot-k))`;
      if (i === sel) {
        sx = x;
        sy = y;
      }
    });
  };

  const placeCard = () => {
    if (!card || sel < 0) return;

    let x: number;
    let y: number;

    if (geo.narrow) {
      card.style.width = `${geo.w - 24}px`;
      x = 12;
      y = Math.max(12, geo.h - card.offsetHeight - 12);
    } else {
      card.style.width = '';
      const cw = card.offsetWidth;
      const ch = card.offsetHeight;
      x = sx >= geo.cx ? sx + 34 : sx - 34 - cw;
      if (x + cw > geo.w - 12) x = sx - 34 - cw;
      if (x < 12) x = Math.min(geo.w - cw - 12, sx + 34);
      y = Math.max(12, Math.min(geo.h - ch - 12, sy - ch / 2));
    }

    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  };

  const select = (next: number) => {
    sel = next;
    sync();
    if (sel >= 0) {
      placeNodes();
      placeCard();
    }
  };

  const step = (d: number) => {
    if (!flat.length) return;
    select((sel + d + flat.length) % flat.length);
  };

  /* ------------------------------------------------------------- 交互绑定 */

  const hoverYear = (yi: number) => {
    hover = yi;
    sync();
  };

  flat.forEach((f, i) => {
    f.node.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') hoverYear(f.yi);
    });
    f.node.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      hover = -1;
      sync();
    });
    f.node.addEventListener('click', (e) => {
      e.stopPropagation();
      select(sel === i ? -1 : i);
    });
  });

  years.forEach((el, i) => {
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') hoverYear(i);
    });
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      hover = -1;
      sync();
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const first = flat.findIndex((f) => f.yi === i);
      if (first >= 0) select(first);
    });
  });

  card?.addEventListener('click', (e) => e.stopPropagation());

  stepButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      step(Number(btn.dataset.step ?? 0));
    });
  });

  root.addEventListener('click', () => select(-1));

  root.addEventListener('keydown', (e) => {
    if (sel < 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Escape') {
      select(-1);
    }
  });

  /* --------------------------------------------------------- 布局与动画循环 */

  layout();
  sync();
  root.classList.add('ot-ready');

  const ro = new ResizeObserver(layout);
  ro.observe(root);
  document.fonts?.ready.then(placeGaps).catch(() => {});

  if (intro) {
    years.forEach((_, i) => {
      const at = reduce ? 0 : 200 + i * 230;
      window.setTimeout(
        () => {
          shown = Math.max(shown, i + 1);
          sync();
        },
        at,
      );
      window.setTimeout(
        () => {
          nodesShown = Math.max(nodesShown, i + 1);
          sync();
        },
        at + (reduce ? 0 : 380),
      );
    });
  }

  let last = performance.now();

  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;

    if (sel < 0 && hover < 0 && !reduce) t += dt * speed;

    const targetY = geo.narrow && sel >= 0 ? geo.cyUp : geo.cyBase;
    if (Math.abs(targetY - geo.cy) > 0.3) {
      geo.cy += (targetY - geo.cy) * Math.min(1, dt * 8);
      placeY();
    }

    placeNodes();
    placeCard();

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

document.querySelectorAll<HTMLElement>('[data-orbit-timeline]').forEach(mount);
