/**
 * 黑胶舞台：一台固定机位的 3D 唱机。
 *
 * 三条铁律（改代码前先读一遍）：
 * 1. 相机在 resize 之外**绝不移动**。没有 OrbitControls，没有视差，没有跟随。
 * 2. 场景里只有两件东西会动：唱片的旋转、唱臂绕转轴的摆动。
 * 3. 所有状态都来自外部传进来的 progress，本文件不自己算时间。
 *
 * 取景是「微距低角度」：机位贴着唱片前缘，仰角约 9.5°，广角、
 * 唱片在前景被裁掉一部分，盘面一路铺向背景。
 */

import * as THREE from 'three';

import { DISC, type TimelineModel } from '../lib/timeline-model';
import { buildYearPlate } from '../lib/vinyl-texture';

/** 全部可调参数集中在这里 */
export const STAGE = {
  camera: {
    /**
     * 机位坐标（世界坐标）。唱片半径 = 1、盘面在 y = 0、圆心在原点。
     * 当前 ≈ 偏右 31.7°、离盘心 1.98、俯角 12°。
     */
    position: [1, 0.7, 1.494] as [number, number, number],
    /**
     * 视线落点（世界坐标）。只改它是原地摇镜头（相机不动，画面转）。
     */
    target: [0.5, 0.05, -0.068] as [number, number, number],
    /**
     * 整机平移（世界向量）：同时加到 position 与 target 上 ——
     * 相当于把整台相机连人带三脚架一起搬走，视角方向不变。
     * 右移 0.5、抬高 0.15、往前推 0.15：构图偏左出血的那一组。
     */
    pan: [0.5, 0.25, 0.15] as [number, number, number],
    /**
     * 相机滚转（度）：绕视线轴拧相机，画面跟着转，机位与构图位置都不变。
     *
     * 用途就是把「斜着看唱片」造成的椭圆倾斜扶正 —— 这组机位不转是歪 12.69°，
     * 转 -6.5° 之后正好 0°。数值越大画面逆时针转得越多：
     *   0     保持原始透视（歪 12.69°，左下角翘起来）
     *   -3    稍微正一点（约 6°）
     *   -6.5  完全水平（当前）
     *   -12   矫枉过正，往另一边歪（约 -10°）
     * 注意：它绕的是画面中心，所以盘心会跟着转圈轻微移动，用 pan 的 y 可以补回来。
     */
    roll: -3,
    /** 水平视角（度）。等价于「传感器宽度」：越小裁得越狠、近缘越大 */
    hFov: 54,
    /**
     * 竖屏兜底：画面左右至少覆盖 ±这个宽度（盘半径），0 = 关闭。
     * 只在 aspect < 1.25 时生效，桌面取景完全不受影响。
     */
    fitHalfWidth: 1.02,
    near: 0.04,
    far: 30,
  },
  arm: {
    /** 转轴到圆心的距离：留出转轴座的空间，不与盘缘打架 */
    pivotDistance: 1.22,
    /** 转轴方位角（度）：152 = 唱片右后方，真实唱机的常见位置 */
    pivotAzimuth: 152,
    /** 转轴到针尖的有效长度 */
    length: 1.02,
  },
  motion: {
    /** 整条时间线对应的圈数 */
    turns: 3,
    /** +1 = 俯视逆时针，-1 = 顺时针（真唱片是顺时针） */
    direction: -1,
    /** 唱臂摆动的临界阻尼弹簧刚度，越大越快 */
    armStiffness: 7.2,
  },
  /**
   * 年份：直接印在唱机旁边那块「地面」上的黑字。
   *
   * 它不是 DOM，是一块**等腰梯形**的贴图，窄边在左（贴着唱片、2023 那一头），
   * 宽边在右（朝镜头、2026 那一头），梯形的对称轴 = 从唱片圆心射出去的那条线。
   * 板子有三根互相独立的旋转轴：绕窄边抬（hinge）、绕对称轴翻（roll）、
   * 绕竖直轴拧（yaw）。透视由相机自然产生，不需要手调。
   *
   * 日常要调的就是下面标了 ①②③④⑤⑥ 的六个数。
   */
  year: {
    /**
     * ① 对称轴方位角（度）：从**唱片圆心**往外射的方向。
     * 90 = 画面正右方（沿 +x）；加大 = 往画面深处（-z）偏；减小 = 往镜头偏。
     */
    axis: 88,
    /**
     * ② 梯形的高：沿对称轴从窄边量到宽边的长度（世界单位，唱片半径 = 1）。
     * 越大字越长，太大会顶到画面右边缘。
     */
    height: 0.42,
    /** ③ 梯形的宽：宽边的全长（世界单位）。窄边 = 宽 × taper */
    width: 0.56,
    /**
     * ④ 绕**梯形窄边**旋转的铰链角（度）—— 也就是梯形平面与地面的夹角。
     *
     * 旋转轴 = 窄边那条线本身：整条窄边钉在地面上不动，宽边绕它抬起来，
     * 像合页翻开。0 = 完全躺平贴地（透视最强、字最扁）；90 = 立成正对镜头。
     * 15~25 是「既像印在地上、又看得清」的甜点。
     * 负值 = 往地面里压，宽边会沉到地平线以下。
     */
    hinge: 0,
    /**
     * ⑤ 绕**梯形对称轴**翻转的角度（度）：把牌面拎着一侧翘起来。
     *
     * 旋转轴 = 梯形的高方向（窄边中点到宽边中点的那条线）。
     * 正数 = 远离镜头（画面深处）那一侧抬起；负数 = 靠近镜头那一侧抬起。
     * 它只让牌面左右侧倾，不影响 ④ 的「平面与地面夹角」，
     * 两根轴互相垂直：④ 是合页、⑤ 是侧倾。
     */
    roll: 0,
    /**
     * ⑥ 水平朝向（度）：整块牌子绕竖直轴原地拧。
     * 0 = 牌面的对称轴正好压在 axis 那条射线上；
     * 正数 = 牌面往画面深处（-z）拧，负数 = 往镜头方向拧。
     * 窄边中心被钉在 axis 射线的 start 处，不会跟着跑，所以它 ≠ 直接改 axis：
     * axis 是「把整块牌子绕着唱片挪个方位」，yaw 是「牌在原地斜一个角度」。
     */
    yaw: 0,
    /** 窄边 / 宽边 的宽度比（梯形收多少），1 = 不收成矩形 */
    taper: 0.93,
    /** 窄边中心到唱片圆心的距离：必须 > 1，否则窄边会压到盘面 */
    start: 1.06,
    /** 离地高度，压住和盘面的 z-fighting */
    lift: 0.002,
  },
  /**
   * 丝网印刷三色版：整套画面只用这三块颜色。
   * 纸白 = 背景与高光（留白），中灰 = 金属与过渡，墨黑 = 黑胶与暗部。
   */
  ink: {
    paper: 0xf5f4f1,
    mid: 0x8a8880,
    black: 0x1a1a1a,
    /** 墨黑再压一档，给盘缘和最深处的暗部 */
    deep: 0x0e0e0e,
  },
  light: {
    /**
     * 主光：画面里**唯一**能定方向的灯。它的位置决定明暗分界线落在哪。
     * 强度只影响亮面能不能顶到纸白（NoToneMapping 下 >1 直接截断成纯白）。
     */
    key: {
      position: [-1.9, 3.1, 2.2] as [number, number, number],
      /**
       * 注意 toon 的亮度要除以 π（Lambert BRDF），所以想顶到纸白得给到 3 左右。
       * 低于 2 亮面就永远到不了纯白，整块会发灰。
       */
      intensity: 3,
    },
    /** 环境托底：让暗部不死黑。给多了色阶就糊，0.35 上下即可 */
    ambient: 0.35,
  },
  /**
   * 盘面：纸白填充 + 墨线轮廓，像从纸上「留」出来的一块。
   *
   * 黑胶不再是一块墨饼，整块盘面跟背景同色，只靠一圈墨线定形；
   * 底下一层实心黑稍微错开一点露出来，就是「印版没对准」的那道影子 ——
   * 既交代了唱片的厚度，也替代了刚删掉的高光去撑住这块白。
   */
  discFace: {
    /** 盘面填充色：直接用背景色 */
    fill: 0xf5f4f1,
    /** 外轮廓线宽（世界单位，唱片半径 = 1）：0.008 ≈ 3px */
    contour: 0.008,
    /** 错影：一块比盘面略大的实心黑，往右下错开，只露出一道弯月 */
    shadow: {
      enabled: true,
      /**
       * 地面坐标偏移 [x, z]：正 x 往画面右、正 z 朝镜头。
       * z 不能给大 —— 机位贴着地面看，纵向一点点偏移就会被放大成一条粗边。
       */
      offset: [0.0095, 0.0045] as [number, number],
      /** 比盘面大出多少，保证整圈都有边可以露 */
      grow: 0.004,
      color: 0x1a1a1a,
      /** 离盘面的高度：压到顶面之下，被白盘盖住大半 */
      y: -0.0012,
    },
  },
  /**
   * 第二块印版：1px 墨线。
   *
   * 丝网印刷的轮廓是「另外压上去的一块版」，不是渲染算出来的边缘：
   * 唱臂是纸白的，盘面现在也是纸白的，两者叠在一起全靠这条线分开。
   */
  outline: {
    enabled: true,
    /**
     * 描边厚度（世界单位，唱片半径 = 1）。
     * 当前机位下 1 个屏幕像素 ≈ 0.0015，所以这个数就是「1px」。
     */
    width: 0.0016,
  },
  palette: {
    /** 画布底色（没有台面，这就是背景） */
    backdrop: 0xf5f4f1,
  },
} as const;

const RAD = Math.PI / 180;

/** 转轴在盘面平面上的位置，用 Vector2 表示 (x, z) */
const PIVOT = new THREE.Vector2(
  Math.sin(STAGE.arm.pivotAzimuth * RAD) * STAGE.arm.pivotDistance,
  Math.cos(STAGE.arm.pivotAzimuth * RAD) * STAGE.arm.pivotDistance,
);

export interface StageCallbacks {
  onHoverRing(index: number | null): void;
  onPickRing(index: number): void;
  /** 指针是否停在中心头像（唱片 logo）上 */
  onHoverLabel(on: boolean): void;
  /** 点了中心头像 */
  onPickLabel(): void;
  /**
   * 唱针底座在舞台里的像素坐标（相对 host 左上角）。
   * 外层用它给年份与文案定位：整块内容挂在底座正上方。
   */
  onAnchor(x: number, y: number): void;
  /** 每帧回调，外部在这里推进时间线；随后会用 sync 把结果送回来 */
  onFrame(dt: number): void;
}

export interface StageHandle {
  sync(state: { progress: number; yearIndex: number; slideIndex: number }): void;
  setHoverRing(index: number | null): void;
  /** 换年份：重画地面的年份牌，并让它从空中落回地面 */
  setYear(year: number): void;
  dispose(): void;
}

/* ------------------------------------------------------------------ 小工具 */

/** 两点之间的圆柱，用来拼唱臂 */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, seg = 16) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, seg, 1, false), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.castShadow = true;
  return mesh;
}

/**
 * 墨线描边：把网格沿法线整体吹胀一圈、只画**背面**。
 * 正面的实体把中间盖住，露在剪影外面的那一圈就是线。
 *
 * 为什么不用 EdgesGeometry：那只画折角 —— 圆柱侧面相邻面的夹角才十几度，
 * 一条边都不会生成，唱臂会变成几个孤零零的圆环。吹胀法给的是真剪影，
 * 圆柱、球、盒、锥全都吃，宽窄还只跟一个数有关。
 */
function addInkHull(mesh: THREE.Mesh, thickness: number) {
  const source = mesh.geometry;
  if (!source.getAttribute('normal')) return null;

  const geo = source.clone();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + nrm.getX(i) * thickness,
      pos.getY(i) + nrm.getY(i) * thickness,
      pos.getZ(i) + nrm.getZ(i) * thickness,
    );
  }
  pos.needsUpdate = true;

  const hull = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: STAGE.ink.deep,
      side: THREE.BackSide,
      toneMapped: false,
      fog: false,
    }),
  );
  hull.castShadow = false;
  hull.receiveShadow = false;

  // 挂成子节点：父级的位移、旋转、缩放全部继承，轮廓永远贴着实体走
  mesh.add(hull);
  return hull;
}

/* -------------------------------------------------------- 唱臂落点反解 */

/**
 * 给定年轮半径，反解唱臂的摆角与针尖落点。
 *
 * 以转轴为圆心、臂长为半径的圆，与「年轮」这个同心圆求交，得到两个交点：
 * 一个落在唱片左后半侧（远离机位），一个落在右前半侧（贴近机位）。
 * 这里取 x 更大、即**唱片右半侧**的那个，针尖因此停在镜头右前方。
 * 想换回左后半侧，把下面的比较改成 `c1.x < c2.x` 即可。
 */
function armPose(radius: number) {
  const D = STAGE.arm.pivotDistance;
  const L = STAGE.arm.length;
  const a = (D * D - radius * radius + L * L) / (2 * D);
  const h = Math.sqrt(Math.max(0, L * L - a * a));

  const toCenter = new THREE.Vector2(-PIVOT.x, -PIVOT.y).normalize();
  const perp = new THREE.Vector2(-toCenter.y, toCenter.x);

  const c1 = new THREE.Vector2(PIVOT.x, PIVOT.y).addScaledVector(toCenter, a).addScaledVector(perp, h);
  const c2 = new THREE.Vector2(PIVOT.x, PIVOT.y).addScaledVector(toCenter, a).addScaledVector(perp, -h);

  // x 分量即世界 x：取更大者 = 唱片右半侧，离机位更近
  const contact = c1.x > c2.x ? c1 : c2;
  return {
    contact,
    /** 世界方位角（从 +z 起算），盘面刻度要靠它反算 */
    azimuth: Math.atan2(contact.x, contact.y),
    angle: Math.atan2(-(contact.y - PIVOT.y), contact.x - PIVOT.x),
  };
}

/* ------------------------------------------------------------------- 主入口 */

export function mountTimelineStage(
  host: HTMLElement,
  model: TimelineModel,
  cb: StageCallbacks,
): StageHandle | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return null; // 交给页面上的静态兜底
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(STAGE.palette.backdrop, 1);
  renderer.shadowMap.enabled = true;
  // 硬边阴影：2D 化之后影子的边缘要「切」出来，不能是软的
  renderer.shadowMap.type = THREE.BasicShadowMap;
  // 关键：不做色调映射。ACES 会把纯黑抬成灰、纯白压成米黄，
  // 而丝网印刷要的就是「贴上去就这色」，所以直接线性输出。
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const canvas = renderer.domElement;
  canvas.className = 'tl-canvas';
  host.appendChild(canvas);

  /** 有变化才重绘：静止时 GPU 完全空闲 */
  let needsRender = true;
  const requestRender = () => {
    needsRender = true;
  };

  const scene = new THREE.Scene();
  // 不用环境贴图：IBL 那层反射正是「写实感」的来源，2D 化之后一个像素都不要

  const camera = new THREE.PerspectiveCamera(34, 1, STAGE.camera.near, STAGE.camera.far);

  /* ---------------- 相机：普通透视相机，只在 resize 里重算一次 ---------------- */
  // position / target = 相机在哪、看哪；pan = 整台相机连位置带朝向一起搬。
  // 没有移轴、没有 setViewOffset、没有 orbit —— 就是一个标准的 perspective camera。
  const panVec = new THREE.Vector3(...STAGE.camera.pan);
  const camPos = new THREE.Vector3(...STAGE.camera.position).add(panVec);
  const camTarget = new THREE.Vector3(...STAGE.camera.target).add(panVec);
  /** 视线方向：竖屏后拉沿这条线走，所以取景角度不会被改掉 */
  const camDir = camTarget.clone().sub(camPos).normalize();

  const placeCamera = () => {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight);

    // 水平视角固定（等价于固定传感器宽度），竖直视角随窗口比例换算
    const rawV = (2 * Math.atan(Math.tan((STAGE.camera.hFov * RAD) / 2) / aspect)) / RAD;
    const vFov = Math.min(50, Math.max(24, rawV));
    camera.fov = vFov;
    camera.aspect = aspect;

    // 竖屏兜底：窄屏时沿视线方向把机位整体后拉，让左右至少覆盖 ±fitHalfWidth。
    // 只改距离、不改方向，所以构图角度与桌面一致；桌面（aspect ≥ 1.25）恒为 0。
    let pull = 0;
    if (STAGE.camera.fitHalfWidth > 0) {
      const tanH = Math.tan((vFov * RAD) / 2) * aspect;
      const fitDistance = STAGE.camera.fitHalfWidth / Math.max(1e-4, tanH);
      const need = Math.max(0, fitDistance - camPos.distanceTo(camTarget));
      pull = need * Math.min(1, Math.max(0, (1.25 - aspect) / 0.55));
    }

    camera.position.copy(camPos).addScaledVector(camDir, -pull);
    // 相机滚转：把 up 绕视线轴拧一下，画面跟着转 —— 用来扶正斜视造成的椭圆倾斜。
    // 机位、朝向、构图位置全都不变，只是画面绕中心转了 roll 度。
    camera.up.set(0, 1, 0).applyAxisAngle(camDir, STAGE.camera.roll * RAD);
    camera.lookAt(camTarget);

    camera.updateProjectionMatrix();
    // 立刻算出世界矩阵：下面投影底座、反投影地面四角都要用到它，
    // 否则第一次渲染之前拿到的还是单位矩阵。
    camera.updateMatrixWorld();

    // 唱针底座的屏幕坐标：外层把年份与文案挂在这点的正上方。
    // 相机是锁死的，所以它只在 resize 时变一次。
    const anchor = new THREE.Vector3(PIVOT.x, 0, PIVOT.y).project(camera);
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    cb.onAnchor((anchor.x * 0.5 + 0.5) * w, (-anchor.y * 0.5 + 0.5) * h);
  };
  placeCamera();

  /* ---------------- 材质 ---------------- */
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const toTexture = (el: HTMLCanvasElement, srgb: boolean) => {
    const tex = new THREE.CanvasTexture(el);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  };

  /**
   * 三阶色阶：N·L 被量化成 暗 / 中 / 亮 三档。
   * NearestFilter 是关键 —— 要的是硬台阶，不能让采样把它插值回渐变。
   */
  const toonRamp = (a: number, b: number, c: number) => {
    const data = new Uint8Array([a, b, c].map((v) => Math.round(v * 255)));
    const tex = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  };
  /** 0.26 = 暗部、0.6 = 中间调、1 = 亮面 */
  const toonMap = toonRamp(0.26, 0.6, 1);

  /**
   * 盘面：一块跟背景同色的纸白，**完全不吃光**。
   * 原来那块墨底贴图撤掉了 —— 现在盘面是留白，体积交给墨线和错影。
   */
  const vinylTop = new THREE.MeshBasicMaterial({ color: STAGE.discFace.fill });

  const vinylEdge = new THREE.MeshBasicMaterial({ color: STAGE.ink.deep });

  /** 唱臂：三阶 toon，靠硬边色块交代圆柱的体积 */
  const ivory = new THREE.MeshToonMaterial({ color: STAGE.ink.paper, gradientMap: toonMap });
  const brushed = new THREE.MeshToonMaterial({ color: STAGE.ink.mid, gradientMap: toonMap });
  const darkMetal = new THREE.MeshToonMaterial({ color: STAGE.ink.black, gradientMap: toonMap });
  /**
   * 唱针底座的两块墨：底盘与柱身环。
   * 柱身和柱顶回纸白，底座就只剩「黑底盘 + 白柱」两层 ——
   * 灰不再出现在这块区域里，深浅全靠黑白直接对切。
   */
  const baseInk = new THREE.MeshToonMaterial({ color: STAGE.ink.black, gradientMap: toonMap });

  // 场景里只有唱片与唱臂：不要台面、不要接地阴影，背景交给渲染器纯色

  /* ---------------- 唱片本体 ---------------- */
  const discGroup = new THREE.Group(); // 会旋转的部分
  scene.add(discGroup);

  // 盘体：圆柱侧壁 + 顶部圆唇 + 底面，法线全部朝外，不依赖 Lathe 的绕向
  const RIM = 0.9945;

  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(RIM, RIM, DISC.thickness, 220, 1, true),
    vinylEdge,
  );
  wall.position.y = -DISC.thickness / 2;
  wall.castShadow = true;
  wall.receiveShadow = true;
  discGroup.add(wall);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(RIM, 0.0055, 12, 220), vinylEdge);
  lip.rotation.x = Math.PI / 2;
  lip.castShadow = true;
  discGroup.add(lip);

  const under = new THREE.Mesh(
    new THREE.CircleGeometry(RIM, 220).rotateX(Math.PI / 2),
    vinylEdge,
  );
  under.position.y = -DISC.thickness;
  discGroup.add(under);

  /**
   * 盘面：一块跟背景同色的纸白，只靠一圈墨线定形。
   * 「黑胶」这个概念现在全靠线和影撑住 —— 盘面本身是留白。
   */
  const topGeo = new THREE.CircleGeometry(0.9955, 256);
  topGeo.rotateX(-Math.PI / 2);
  const top = new THREE.Mesh(topGeo, vinylTop);
  top.position.y = 0.0004;
  top.receiveShadow = true;
  discGroup.add(top);

  // 外轮廓：压在盘面之上的一圈墨环，宽度由 discFace.contour 决定
  if (STAGE.discFace.contour > 0) {
    const outerEdge = 1.0;
    const contourGeo = new THREE.RingGeometry(
      outerEdge - STAGE.discFace.contour,
      outerEdge,
      256,
      1,
    );
    contourGeo.rotateX(-Math.PI / 2);
    const contour = new THREE.Mesh(
      contourGeo,
      new THREE.MeshBasicMaterial({
        color: STAGE.ink.black,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    contour.position.y = 0.0009;
    contour.renderOrder = 6;
    discGroup.add(contour);
  }

  /**
   * 错影：一块比盘面略大的实心黑，往画面右下错开一点点。
   * 大部分被纸白盖住，只在一侧露出一道弯月 —— 那是「第二块版没对准」
   * 的痕迹，也是这块白盘唯一的重量来源（影子不进 discGroup，不跟着转）。
   */
  if (STAGE.discFace.shadow.enabled) {
    const { offset, grow, color, y } = STAGE.discFace.shadow;
    const shadowGeo = new THREE.CircleGeometry(RIM + grow, 220).rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false }),
    );
    shadow.position.set(offset[0], y, offset[1]);
    scene.add(shadow);
  }

  /* ---------------- 年轮 ---------------- */
  interface RingView {
    index: number;
    glow: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    line: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  }

  // 年轮间距完全由「年份条数 + DISC 的 ringInner/ringOuter」决定；
  // 下面的线宽、刻痕长度都按这个间距缩放，加年份/改半径时不用再手调常量。
  const ringStep =
    model.rings.length > 1
      ? Math.abs(model.rings[1].radius - model.rings[0].radius)
      : Math.abs(DISC.ringOuter - DISC.ringInner);
  const glowHalf = THREE.MathUtils.clamp(ringStep * 0.315, 0.02, 0.09);
  const lineHalf = THREE.MathUtils.clamp(ringStep * 0.0103, 0.0012, 0.004);

  const ringViews: RingView[] = model.rings.map((ring) => {
    const mk = (inner: number, outer: number, opacity: number, order: number) => {
      const geo = new THREE.RingGeometry(inner, outer, 220, 1);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          // 盘面现在是纸白，年轮反过来成为「墨线」：印上去的深色，不是发光
          color: STAGE.ink.black,
          transparent: true,
          opacity,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      mesh.position.y = 0.0012;
      mesh.renderOrder = order;
      discGroup.add(mesh);
      return mesh;
    };

    return {
      index: ring.index,
      glow: mk(ring.radius - glowHalf, ring.radius + glowHalf, 0, 3),
      line: mk(ring.radius - lineHalf, ring.radius + lineHalf, 0.08, 4),
    };
  });

  /* ---------------- 事件刻度：每条内容在年轮上的一道刻痕 ---------------- */
  const tickIdle = new THREE.MeshBasicMaterial({
    color: STAGE.ink.black,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    toneMapped: false,
  });
  const tickActive = new THREE.MeshBasicMaterial({
    color: STAGE.ink.black,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });

  // 刻痕长度同样跟着年轮间距走：配置文件里年份多了/少了，刻痕自动缩放
  const tickLen = THREE.MathUtils.clamp(ringStep * 0.29, 0.015, 0.1);
  const tickGeo = new THREE.PlaneGeometry(tickLen * 0.115, tickLen);
  tickGeo.rotateX(-Math.PI / 2);

  const rotationAt = (progress: number) => progress * STAGE.motion.turns * Math.PI * 2 * STAGE.motion.direction;
  const poses = model.rings.map((ring) => armPose(ring.radius));

  const ticks = model.slides.map((slide) => {
    const pose = poses[slide.yearIndex];
    // 盘面刻度角 = 针尖世界方位角 − 该条目的唱片旋转角，
    // 于是唱片转到该条目时，这道刻痕正好落在针尖下面
    const local = pose.azimuth - rotationAt(slide.progress);
    const r = model.rings[slide.yearIndex].radius;
    const mesh = new THREE.Mesh(tickGeo, tickIdle);
    mesh.position.set(Math.sin(local) * r, 0.001, Math.cos(local) * r);
    mesh.rotation.y = local;
    mesh.renderOrder = 2;
    discGroup.add(mesh);
    return mesh;
  });

  /**
   * 中心：不再放头像，只留一个轴孔和一圈 label 细线。
   * 拾取照旧按 DISC.label 的半径判定，所以点中心播放/暂停的行为没变 ——
   * 只是这块区域从此是空的。
   */
  const spindle = new THREE.Group();
  spindle.position.y = 0.0012;
  scene.add(spindle);

  const spindleHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.012, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: STAGE.ink.black, toneMapped: false }),
  );
  spindleHole.position.y = 0.0004;
  spindleHole.renderOrder = 6;
  spindle.add(spindleHole);

  const spindleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.026, 0.0295, 96).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: STAGE.ink.black,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  spindleRing.position.y = 0.0003;
  spindleRing.renderOrder = 6;
  spindle.add(spindleRing);

  // label 边界的细圈：把盘面分出内外两层，不然中间一片白会显得空
  const labelRing = new THREE.Mesh(
    new THREE.RingGeometry(DISC.label - 0.0022, DISC.label, 160).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: STAGE.ink.black,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  labelRing.position.y = 0.0011;
  labelRing.renderOrder = 6;
  scene.add(labelRing);

  /* ---------------- 唱臂 ---------------- */
  const armRoot = new THREE.Group();
  armRoot.position.set(PIVOT.x, 0, PIVOT.y);
  scene.add(armRoot);

  const pivotPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.158, 0.05, 56), baseInk);
  pivotPlate.position.y = -DISC.thickness + 0.025;
  pivotPlate.castShadow = true;
  pivotPlate.receiveShadow = true;
  armRoot.add(pivotPlate);

  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.086, 0.125, 56), ivory);
  housing.position.y = 0.048;
  housing.castShadow = true;
  housing.receiveShadow = true;
  armRoot.add(housing);

  const housingCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.074, 44, 20, 0, Math.PI * 2, 0, Math.PI / 2),
    ivory,
  );
  housingCap.position.y = 0.1105;
  housingCap.castShadow = true;
  armRoot.add(housingCap);

  /**
   * 柱身根部这道环收回墨黑：柱身是纸白，环再白就看不见了。
   * 黑环压在白柱底端，正好接住黑底盘的轮廓，也给白柱画一道下缘。
   */
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.0765, 0.008, 12, 48), baseInk);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.014;
  armRoot.add(collar);

  // 会摆动的部分
  const armRotor = new THREE.Group();
  armRoot.add(armRotor);

  const gimbal = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.028, 40), darkMetal);
  gimbal.position.y = 0.1075;
  gimbal.castShadow = true;
  armRotor.add(gimbal);

  const tubeStart = new THREE.Vector3(0.028, 0.112, 0);
  const tubeEnd = new THREE.Vector3(0.9, 0.083, 0);
  const tube = rod(tubeStart, tubeEnd, 0.0135, ivory, 20);
  armRotor.add(tube);

  // 唱头壳：从臂管末端再往前一小段，微微下倾
  const headshell = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.016, 0.062), ivory);
  headshell.position.set(0.945, 0.0775, 0);
  headshell.rotation.z = -0.07;
  headshell.castShadow = true;
  armRotor.add(headshell);

  const headshellLip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.022, 0.058), ivory);
  headshellLip.position.set(0.884, 0.0795, 0);
  headshellLip.castShadow = true;
  armRotor.add(headshellLip);

  // 唱头
  const cartridge = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.026, 0.042), darkMetal);
  cartridge.position.set(0.986, 0.0545, 0);
  cartridge.castShadow = true;
  armRotor.add(cartridge);

  // 针杆与针尖
  const cantilever = rod(
    new THREE.Vector3(1.002, 0.046, 0),
    new THREE.Vector3(1.018, 0.0095, 0),
    0.0032,
    brushed,
    10,
  );
  armRotor.add(cantilever);

  const stylusTip = new THREE.Mesh(new THREE.ConeGeometry(0.0042, 0.014, 12), darkMetal);
  stylusTip.position.set(1.0175, 0.007, 0);
  stylusTip.rotation.z = Math.PI;
  armRotor.add(stylusTip);

  // 平衡锤
  const counterweight = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.07, 40), brushed);
  counterweight.rotation.z = Math.PI / 2;
  counterweight.position.set(-0.115, 0.116, 0);
  counterweight.castShadow = true;
  armRotor.add(counterweight);

  const counterRod = rod(
    new THREE.Vector3(-0.02, 0.11, 0),
    new THREE.Vector3(-0.16, 0.118, 0),
    0.0095,
    brushed,
    14,
  );
  armRotor.add(counterRod);

  /**
   * 第二块版：给整条唱臂描一圈墨线。
   * 唱臂是纸白的，背景也是纸白的，没有这条线它就会糊在背景里。
   * 平衡锤、唱头这些已经接近墨黑的零件照样加 —— 只是看不见，不碍事。
   */
  if (STAGE.outline.enabled) {
    /**
     * 第二个数是这一件的线宽倍率。
     * 针杆只有 r≈0.003（约 2px），按满宽描边会直接糊成一根黑棍，
     * 所以细杆类收窄到一半，让线压在它自己身上而不是盖住它。
     */
    const parts: Array<[THREE.Mesh, number]> = [
      [pivotPlate, 1],
      [housing, 1],
      [housingCap, 1],
      [collar, 0.8],
      [gimbal, 0.9],
      [tube, 1],
      [headshell, 1],
      [headshellLip, 1],
      [cartridge, 1],
      [cantilever, 0.5],
      [stylusTip, 0.6],
      [counterweight, 1],
      [counterRod, 0.8],
    ];
    for (const [part, scale] of parts) addInkHull(part, STAGE.outline.width * scale);
  }

  /* ---------------- 年份：躺在地面上的那块黑字 ---------------- */

  const yearPlate = buildYearPlate(model.rings[0]?.year ?? 0);
  const yearTex = toTexture(yearPlate.canvas, true);

  const yearMat = new THREE.MeshBasicMaterial({
    map: yearTex,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    // 贴图是灰黑色，不需要灯光也不必吃雾
    fog: false,
    // 四角可能被拉成任意朝向，两面都画，省得某个角度突然消失
    side: THREE.DoubleSide,
  });

  /**
   * 等腰梯形网格：窄边贴地、宽边沿对称轴往外走；整块板子还能
   * ④ 绕窄边抬起 hinge 度、⑤ 绕对称轴侧倾 roll 度、⑥ 绕竖直轴偏 yaw 度。
   *
   * 坐标系只有三件事：
   * - 轴向 A（地面上的方位角）——梯形的高方向；
   * - 横向 N（地面上垂直于 A 的方向）——梯形的宽度方向；
   * - 竖直轴 Y —— ⑥ 的 yaw 绕它转，A 和 N 一起偏，只改牌面朝向。
   *
   * 抬起来之后的三个基向量（T = hinge，R = roll）：
   * - A' = A·cosT + Y·sinT        （高方向往上翘）
   * - N'' = N·cosR − A·sinT·sinR + Y·cosT·sinR  （宽度方向被 roll 拎起来）
   * 于是牌面上一点 P = 窄边中心 + A'·s + N''·w。
   */
  const YEAR_SEG = 16;
  const yearGeo = new THREE.BufferGeometry();
  const yearPos = new Float32Array((YEAR_SEG + 1) * (YEAR_SEG + 1) * 3);
  const yearUvs = new Float32Array((YEAR_SEG + 1) * (YEAR_SEG + 1) * 2);
  const yearIndices: number[] = [];

  /** 轴的方位角：先在地面上拆出「沿轴 A」和「横跨轴 N」两个单位向量 */
  const yearAxis = STAGE.year.axis * RAD;
  const yearAx = Math.sin(yearAxis);
  const yearAz = Math.cos(yearAxis);
  const yearNx = Math.cos(yearAxis);
  const yearNz = -Math.sin(yearAxis);

  /**
   * ⑥ 水平朝向：把这对基向量一起绕竖直轴转 yaw 度 —— 牌面「在原地拧一下」。
   * 注意窄边中心是钉在 axis 射线上的（见下面的 yearPivot），所以 yaw 不改位置，
   * 只让牌面相对 axis 那条地面方向斜过去；这一点和直接改 axis 不同。
   */
  const yearYaw = STAGE.year.yaw * RAD;
  const yearCosYaw = Math.cos(yearYaw);
  const yearSinYaw = Math.sin(yearYaw);
  const yearAx2 = yearAx * yearCosYaw + yearAz * yearSinYaw;
  const yearAz2 = -yearAx * yearSinYaw + yearAz * yearCosYaw;
  const yearNx2 = yearNx * yearCosYaw + yearNz * yearSinYaw;
  const yearNz2 = -yearNx * yearSinYaw + yearNz * yearCosYaw;

  /**
   * ④ 合页角（绕窄边）：高方向每走 1，地面上前进 cos、垂直方向升起 sin。
   * 窄边（s = 0）整条线永远留在地面上，是这扇门的铰链。
   */
  const yearHinge = STAGE.year.hinge * RAD;
  const yearRun = Math.cos(yearHinge);
  const yearRise = Math.sin(yearHinge);

  /**
   * ⑤ 侧倾角（绕对称轴）：把宽度方向 N 往「抬起后的竖直方向」转 roll 度。
   * 因为旋转轴是梯形中线，窄边中点和宽边中点都不动，只有两侧翼一高一低。
   */
  const yearRoll = STAGE.year.roll * RAD;
  const yearRollCos = Math.cos(yearRoll);
  const yearRollSin = Math.sin(yearRoll);

  /** 窄边半宽、宽边半宽（宽 = 宽边全长，窄边 = 宽 × taper） */
  const yearHalfNear = (STAGE.year.width * STAGE.year.taper) / 2;
  const yearHalfFar = STAGE.year.width / 2;

  /** 窄边中点：钉在 axis 射线的半径 start 处，yaw / hinge / roll 都不动它 */
  const yearPivotX = yearAx * STAGE.year.start;
  const yearPivotZ = yearAz * STAGE.year.start;

  /**
   * 牌面上的一点：从窄边中点出发，沿轴走 s、横向走 w。
   *
   * 展开 P = pivot + A'·s + N''·w 后：
   * - 沿 A 的水平位移 = s·cosH − w·sinH·sinR
   * - 沿 N 的水平位移 = w·cosR
   * - 竖直位移       = s·sinH + w·cosH·sinR
   *
   * 只调 hinge（R = 0）时退化回「窄边贴地、宽边抬起」；
   * 只调 roll（H = 0）时退化回「宽边不动、两侧一高一低」。
   */
  const yearPoint = (s: number, w: number, out: THREE.Vector3) => {
    const along = s * yearRun - w * yearRise * yearRollSin;
    const across = w * yearRollCos;
    return out.set(
      yearPivotX + yearAx2 * along + yearNx2 * across,
      s * yearRise + w * yearRun * yearRollSin,
      yearPivotZ + yearAz2 * along + yearNz2 * across,
    );
  };

  /**
   * 四个角：P = pivot + A'·s + N''·w 对 (s, w) 是仿射的，所以四点必定共面、
   * 两条边之间直接线性插值就是精确的平面点，不会因为带 roll 而撕裂。
   */
  const yearNearUp = yearPoint(0, yearHalfNear, new THREE.Vector3());
  const yearNearDown = yearPoint(0, -yearHalfNear, new THREE.Vector3());
  const yearFarUp = yearPoint(STAGE.year.height, yearHalfFar, new THREE.Vector3());
  const yearFarDown = yearPoint(STAGE.year.height, -yearHalfFar, new THREE.Vector3());

  const yearEdgeL = new THREE.Vector3();
  const yearEdgeR = new THREE.Vector3();
  const yearRow = new THREE.Vector3();
  for (let i = 0; i <= YEAR_SEG; i++) {
    const v = i / YEAR_SEG;
    // i 从 0（上边，远离镜头）走到 1（下边，靠近镜头）
    yearEdgeL.copy(yearNearUp).lerp(yearNearDown, v);
    yearEdgeR.copy(yearFarUp).lerp(yearFarDown, v);
    for (let j = 0; j <= YEAR_SEG; j++) {
      // j 从 0（窄边，2023 那一头）走到 1（宽边，2026 那一头）
      const u = j / YEAR_SEG;
      const k = i * (YEAR_SEG + 1) + j;
      yearRow.copy(yearEdgeL).lerp(yearEdgeR, u);
      yearPos[k * 3] = yearRow.x;
      yearPos[k * 3 + 1] = yearRow.y;
      yearPos[k * 3 + 2] = yearRow.z;
      yearUvs[k * 2] = u;
      yearUvs[k * 2 + 1] = 1 - v; // 上边对应贴图顶端
      if (i < YEAR_SEG && j < YEAR_SEG) {
        const a = k;
        const b = k + 1;
        const c = k + YEAR_SEG + 1;
        const d = c + 1;
        yearIndices.push(a, c, b, b, c, d);
      }
    }
  }

  yearGeo.setAttribute('position', new THREE.BufferAttribute(yearPos, 3));
  yearGeo.setAttribute('uv', new THREE.BufferAttribute(yearUvs, 2));
  yearGeo.setIndex(yearIndices);

  const yearMesh = new THREE.Mesh(yearGeo, yearMat);
  // 几何建好就不再动，包围球自己算一次即可
  yearGeo.computeBoundingSphere();
  // 排在年轮高光之后：字是实心的，应该压住那些加色发光线
  yearMesh.renderOrder = 5;

  /** 单独套一层 group：落体动画只动 group，几何永远贴着 y = 0 */
  const yearGroup = new THREE.Group();
  yearGroup.position.y = STAGE.year.lift;
  yearGroup.add(yearMesh);
  scene.add(yearGroup);

  /** 落地动画：换年份时字从 0.1 高处落下来，0→1 表示已经趴在地面上 */
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yearAnim = 1;
  let yearValue = model.rings[0]?.year ?? 0;

  /* ---------------- 灯光：只有一盏主光 ---------------- */
  /**
   * 2D 化的铁律：**只留一个能定方向的灯**。
   * toon 材质把 N·L 量化成三档，两盏以上方向光叠在一起，档位就被搅成一片灰，
   * 色块就散了。所以掠射光、轮廓光全部删掉，只留主光 + 一点环境托底。
   */
  const key = new THREE.DirectionalLight(0xffffff, STAGE.light.key.intensity);
  key.position.set(...STAGE.light.key.position);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 0.6;
  key.shadow.camera.far = 11;
  key.shadow.camera.left = -2.2;
  key.shadow.camera.right = 2.2;
  key.shadow.camera.top = 2.2;
  key.shadow.camera.bottom = -2.2;
  key.shadow.bias = -0.00035;
  key.shadow.normalBias = 0.006;
  scene.add(key);

  // 环境托底：均匀的底光，只负责让暗部不糊成一片死黑
  const ambient = new THREE.AmbientLight(0xffffff, STAGE.light.ambient);
  scene.add(ambient);

  /* ---------------- 渲染调度：直接渲染，无后处理 ---------------- */
  const resize = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    placeCamera();
    renderer.setSize(w, h, false);
    requestRender();
  };

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  /* ---------------- 状态 ---------------- */
  let discRotation = 0;
  let slideIndex = -1;
  let hoverRing: number | null = null;
  let activeYear = -1;

  const ringTarget = model.rings.map(() => 0);

  // 唱臂的角度用临界阻尼弹簧追，避免过冲也避免跳
  const arm = { value: poses[0].angle, velocity: 0, target: poses[0].angle };

  /* ---------------- 指针拾取 ---------------- */
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.0004);
  const pointer = new THREE.Vector2();
  const hitPoint = new THREE.Vector3();

  const paintAt = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(plane, hitPoint) ? hitPoint : null;
  };

  const ringAt = (clientX: number, clientY: number) => {
    const p = paintAt(clientX, clientY);
    if (!p) return -1;
    const r = Math.hypot(p.x, p.z);
    for (const ring of model.rings) {
      if (r >= ring.hitInner && r <= ring.hitOuter) return ring.index;
    }
    return -1;
  };

  /** 指针是否落在中心头像（logo）上：这是「播放 / 暂停」的开关 */
  const isOnLabel = (clientX: number, clientY: number) => {
    const p = paintAt(clientX, clientY);
    return p ? Math.hypot(p.x, p.z) <= DISC.label : false;
  };

  let hoveringLabel = false;

  const onPointerMove = (e: PointerEvent) => {
    const onLabel = isOnLabel(e.clientX, e.clientY);
    if (onLabel !== hoveringLabel) {
      hoveringLabel = onLabel;
      cb.onHoverLabel(onLabel);
    }

    if (onLabel) {
      if (hoverRing !== null) {
        hoverRing = null;
        cb.onHoverRing(null);
      }
      canvas.style.cursor = 'pointer';
      return;
    }

    const index = ringAt(e.clientX, e.clientY);
    if (index !== hoverRing) {
      hoverRing = index >= 0 ? index : null;
      cb.onHoverRing(hoverRing);
    }
    canvas.style.cursor = index >= 0 ? 'pointer' : '';
  };

  const onPointerLeave = () => {
    if (hoverRing !== null) {
      hoverRing = null;
      cb.onHoverRing(null);
    }
    if (hoveringLabel) {
      hoveringLabel = false;
      cb.onHoverLabel(false);
    }
    canvas.style.cursor = '';
  };

  const onClick = (e: MouseEvent) => {
    if (isOnLabel(e.clientX, e.clientY)) {
      cb.onPickLabel();
      return;
    }
    const index = ringAt(e.clientX, e.clientY);
    if (index >= 0) cb.onPickRing(index);
  };

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('click', onClick);

  /* ---------------- 每帧 ---------------- */
  let last = performance.now();

  const renderFrame = () => {
    if (needsRender) {
      renderer.render(scene, camera);
      needsRender = false;

      // 首帧出来之后再淡入，避免贴图还在烘焙时先黑一下
      if (!canvas.classList.contains('is-ready')) canvas.classList.add('is-ready');
    }
  };

  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;

    cb.onFrame(dt);

    // 唱臂：临界阻尼
    const w = STAGE.motion.armStiffness;
    arm.velocity += (-(arm.value - arm.target) * w * w - arm.velocity * 2 * w) * dt;
    arm.value += arm.velocity * dt;
    armRotor.rotation.y = arm.value;
    if (Math.abs(arm.velocity) > 0.0004) needsRender = true;

    // 年轮高亮：向目标透明度靠拢
    let animating = false;
    for (const view of ringViews) {
      const target = ringTarget[view.index];
      const line = view.line.material;
      const glow = view.glow.material;
      const lineTo = 0.34 + target * 0.55;
      const glowTo = target * 0.06;
      if (Math.abs(line.opacity - lineTo) > 0.0015) {
        line.opacity += (lineTo - line.opacity) * Math.min(1, dt * 9);
        animating = true;
      }
      if (Math.abs(glow.opacity - glowTo) > 0.0015) {
        glow.opacity += (glowTo - glow.opacity) * Math.min(1, dt * 9);
        animating = true;
      }
    }
    if (animating) needsRender = true;

    // 年份牌落地：从 0.1 的高度落回地面，顺便淡入
    if (yearAnim < 1) {
      yearAnim = Math.min(1, yearAnim + dt / 0.55);
      const eased = 1 - Math.pow(1 - yearAnim, 3);
      yearGroup.position.y = STAGE.year.lift + (1 - eased) * 0.1;
      yearMat.opacity = eased;
      needsRender = true;
    }

    renderFrame();
  };

  renderer.setAnimationLoop(tick);

  const onVisibility = () => {
    if (!document.hidden) {
      last = performance.now();
      requestRender();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  /* ---------------- 对外接口 ---------------- */
  return {
    sync(state) {
      const rotation = rotationAt(state.progress);
      if (rotation !== discRotation) {
        discRotation = rotation;
        discGroup.rotation.y = rotation;
        needsRender = true;
      }

      if (state.yearIndex !== activeYear) {
        activeYear = state.yearIndex;
        const pose = poses[state.yearIndex];
        if (pose) arm.target = pose.angle;
      }

      if (state.slideIndex !== slideIndex) {
        slideIndex = state.slideIndex;
        ticks.forEach((mesh, i) => {
          mesh.material = i === slideIndex ? tickActive : tickIdle;
        });
        needsRender = true;
      }

      const active = state.yearIndex;
      model.rings.forEach((ring) => {
        ringTarget[ring.index] = ring.index === hoverRing ? 1 : ring.index === active ? 0.62 : 0;
      });
    },

    setHoverRing(index) {
      hoverRing = index;
    },

    setYear(year) {
      if (year === yearValue) return;
      yearValue = year;
      yearPlate.paint(year);
      yearTex.needsUpdate = true;
      needsRender = true;

      if (reduceMotion) {
        yearGroup.position.y = STAGE.year.lift;
        yearMat.opacity = 1;
        yearAnim = 1;
        return;
      }
      yearGroup.position.y = STAGE.year.lift + 0.1;
      yearMat.opacity = 0;
      yearAnim = 0;
    },

    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('click', onClick);

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
      scene.environment?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
