import { GifStep, SandboxObject, SceneId, SceneParams } from '../types';

export function getDefaultParamsForScene(sceneId: SceneId): SceneParams {
  const base: SceneParams = {
    bDir: { yaw: -90, pitch: 0 }, // 垂直纸面向里 (× -Z)
    ivDir: { yaw: 0, pitch: 0 }, // 水平向右 (+X)
    chargeSign: 1,
    showLabels: true,
    showFieldLines: true,
    showMotionTrend: false,
    showPaperPlane: true,
    showDecomposition: true,
    showHand: true,
    handTranslucent: true,
    wristRoll: 90,
    handStep: 4,
    isPlaying: true,
    ampereSubMode: 'wire',
    parallelMode: 'same',
    parallelFocus: 'rod1-to-rod2',
    sandboxFieldFocusId: null,
    currentReversed: false,
    showCompassMatrix: true,
    rtlPhase: 'both',
    inclineAngle: 30,
    inclinedFieldMode: 'vertical-up',
    particleSpeed: 1.0,
    fieldStrength: 1.0,
    hallSubMode: 'hall',
  };

  switch (sceneId) {
    case 'ampere':
      return { ...base, bDir: { yaw: -90, pitch: 0 }, ivDir: { yaw: 0, pitch: 0 } };
    case 'lorentz':
      return {
        ...base,
        bDir: { yaw: -90, pitch: 0 },
        ivDir: { yaw: 0, pitch: 0 },
        chargeSign: 1,
      };
    case 'right-hand':
      return {
        ...base,
        bDir: { yaw: -90, pitch: 0 },
        ivDir: { yaw: 0, pitch: 0 },
      };
    case 'ampere-rule':
      return {
        ...base,
        showPaperPlane: false,
        ampereSubMode: 'wire',
        showCompassMatrix: true,
      };
    case 'parallel-wires':
      return {
        ...base,
        showPaperPlane: false,
        showFieldLines: true,
        showMotionTrend: true,
        parallelMode: 'same',
        parallelFocus: 'rod1-to-rod2',
      };
    case 'right-then-left':
      return {
        ...base,
        bDir: { yaw: -90, pitch: 0 },
        ivDir: { yaw: 0, pitch: 0 },
        rtlPhase: 'both',
      };
    case 'inclined-rail':
      return {
        ...base,
        showPaperPlane: false,
        inclineAngle: 30,
        inclinedFieldMode: 'vertical-up',
      };
    case 'circular-motion':
      return {
        ...base,
        bDir: { yaw: -90, pitch: 0 },
        chargeSign: 1,
        isPlaying: true,
        showPaperPlane: true,
      };
    case 'hall-effect':
      return {
        ...base,
        showPaperPlane: false,
        chargeSign: -1, // 金属导体自由电子是经典考题
        hallSubMode: 'hall',
        isPlaying: true,
      };
    case 'sandbox':
      return {
        ...base,
        showPaperPlane: false,
        showFieldLines: true,
        showMotionTrend: true,
        showHand: true,
      };
  }
}

export function createDefaultGifSteps(sceneId: SceneId, currentParams?: SceneParams): GifStep[] {
  const uid = (n: number) => `${sceneId}-step-${n}-${Math.random().toString(36).slice(2, 6)}`;

  // Detect whether current scene is using an oblique (non-90°) magnetic field!
  let isObliqueNow = false;
  if (
    currentParams &&
    (sceneId === 'ampere' || sceneId === 'lorentz' || sceneId === 'right-hand')
  ) {
    const yawDiff = Math.abs(currentParams.bDir.yaw - currentParams.ivDir.yaw);
    const pitchDiff = Math.abs(currentParams.bDir.pitch - currentParams.ivDir.pitch);
    // Quick check via dot product
    const r = Math.PI / 180;
    const bx = Math.cos(currentParams.bDir.pitch * r) * Math.cos(currentParams.bDir.yaw * r);
    const by = Math.sin(currentParams.bDir.pitch * r);
    const bz = Math.cos(currentParams.bDir.pitch * r) * Math.sin(currentParams.bDir.yaw * r);
    const ix = Math.cos(currentParams.ivDir.pitch * r) * Math.cos(currentParams.ivDir.yaw * r);
    const iy = Math.sin(currentParams.ivDir.pitch * r);
    const iz = Math.cos(currentParams.ivDir.pitch * r) * Math.sin(currentParams.ivDir.yaw * r);
    const dot = Math.abs(bx * ix + by * iy + bz * iz);
    isObliqueNow = dot > 0.06 && dot < 0.995 && (yawDiff > 0 || pitchDiff > 0);
  }

  if (sceneId === 'parallel-wires') {
    return [
      {
        id: uid(1),
        title: '1. 观察两根通电导体杆',
        caption: '第1步：观察双杆电流方向（先分析杆 1 对杆 2 的作用）',
        durationSec: 1.3,
        cameraPreset: '3d',
        overrides: {
          showHand: false,
          showFieldLines: false,
          showMotionTrend: false,
          parallelFocus: 'rod1-to-rod2',
          handStep: 1,
        },
      },
      {
        id: uid(2),
        title: '2. 安培定则看杆 1 的 3D 磁感线',
        caption: '第2步：用右手螺旋定则画出杆 1 激发的 3D 同心圆磁感线，观察穿过杆 2 的方向',
        durationSec: 1.7,
        cameraPreset: '3d',
        overrides: {
          showHand: true,
          showFieldLines: true,
          showMotionTrend: false,
          parallelFocus: 'rod1-to-rod2',
          handStep: 2,
          wristRoll: 90,
        },
      },
      {
        id: uid(3),
        title: '3. 左手定则判杆 2 受力',
        caption: '第3步：在杆 2 处伸出左手，B₁ 穿掌心、四指指 I₂，拇指得安培力 F₁→₂',
        durationSec: 1.8,
        cameraPreset: '3d',
        overrides: {
          showHand: true,
          showFieldLines: true,
          showMotionTrend: false,
          parallelFocus: 'rod1-to-rod2',
          handStep: 4,
          wristRoll: 90,
        },
      },
      {
        id: uid(4),
        title: '4. 对称看杆 2 磁场与杆 1 受力',
        caption: '第4步：同理看杆 2 对杆 1 的安培力 F₂→₁（等大反向，作用力与反作用力）',
        durationSec: 1.6,
        cameraPreset: '3d',
        overrides: {
          showHand: true,
          showFieldLines: true,
          showMotionTrend: false,
          parallelFocus: 'both',
          handStep: 4,
          wristRoll: 90,
        },
      },
      {
        id: uid(5),
        title: '5. 演示理想化运动趋势',
        caption: '第5步：释放自由导体杆，直观观察同向相吸 / 反向相斥 / 交叉先转后吸！',
        durationSec: 2.2,
        cameraPreset: '3d',
        overrides: {
          showHand: false,
          showFieldLines: true,
          showMotionTrend: true,
          parallelFocus: 'both',
          handStep: 4,
        },
        animatePhysics: true,
      },
    ];
  }

  if (sceneId === 'right-then-left') {
    return [
      {
        id: uid(1),
        title: '1. 2D 题目正视图',
        caption: '第1步：看清题目 — 导体棒向右切割向里磁场 (×)',
        durationSec: 1.2,
        cameraPreset: '2d',
        overrides: { showHand: false, rtlPhase: 'right', showPaperPlane: true },
      },
      {
        id: uid(2),
        title: '2. 切换 3D 立体视角',
        caption: '第2步：转入 3D 空间，看清磁感线垂直穿透导轨平面',
        durationSec: 1.2,
        cameraPreset: '3d',
        overrides: { showHand: false, rtlPhase: 'right' },
      },
      {
        id: uid(3),
        title: '3. 先用右手定则判电流',
        caption: '第3步：【先右】右手掌心迎磁场，拇指指 v，四指得感应电流向上',
        durationSec: 1.5,
        cameraPreset: '3d',
        overrides: { showHand: true, rtlPhase: 'right', handStep: 4 },
      },
      {
        id: uid(4),
        title: '4. 再用左手定则判安培力',
        caption: '第4步：【后左】左手四指指感应电流，拇指得安培力向左阻碍运动',
        durationSec: 1.8,
        cameraPreset: '3d',
        overrides: { showHand: true, rtlPhase: 'left', handStep: 4 },
        animatePhysics: true,
      },
    ];
  }

  if (sceneId === 'inclined-rail') {
    return [
      {
        id: uid(1),
        title: '1. 3D 斜面导轨全貌',
        caption: '第1步：立体观察斜面导轨、通电滑杆与磁场方向',
        durationSec: 1.2,
        cameraPreset: '3d',
        overrides: { showHand: false },
      },
      {
        id: uid(2),
        title: '2. 呼出 3D 左手判安培力',
        caption: '第2步：磁感线穿左手掌心，四指指电流，拇指得安培力方向',
        durationSec: 1.5,
        cameraPreset: '3d',
        overrides: { showHand: true, handStep: 4 },
      },
      {
        id: uid(3),
        title: '3. 转至 2D 侧视截面图',
        caption: '第3步：一键转为 2D 侧视图，重力 mg、支持力 N、安培力 F 一目了然',
        durationSec: 1.8,
        cameraPreset: '2d',
        overrides: { showHand: true, handStep: 4 },
      },
    ];
  }

  if (sceneId === 'circular-motion') {
    return [
      {
        id: uid(1),
        title: '1. 2D 平面看偏转',
        caption: '第1步：带电粒子垂直进入匀强磁场 (×)',
        durationSec: 1.1,
        cameraPreset: '2d',
        overrides: { showHand: true, handStep: 4 },
        animatePhysics: true,
      },
      {
        id: uid(2),
        title: '2. 3D 立体动态追踪',
        caption: '第2步：3D 左手随速度实时旋转，洛伦兹力始终指向圆心！',
        durationSec: 2.8,
        cameraPreset: '3d',
        overrides: { showHand: true, handStep: 4 },
        animatePhysics: true,
      },
    ];
  }

  if (sceneId === 'ampere-rule') {
    return [
      {
        id: uid(1),
        title: '1. 展示电流与空间',
        caption: '第1步：观察通电导体与周围 3D 空间位置',
        durationSec: 1.1,
        cameraPreset: '3d',
        overrides: { showHand: false, showCompassMatrix: false },
      },
      {
        id: uid(2),
        title: '2. 伸出右手握持',
        caption: '第2步：用安培定则（右手螺旋）比划大拇指与四指环绕方向',
        durationSec: 1.4,
        cameraPreset: '3d',
        overrides: { showHand: true, handStep: 3, showCompassMatrix: false },
      },
      {
        id: uid(3),
        title: '3. 磁感线与小磁针验证',
        caption: '第3步：显示 3D 磁感线与小磁针 N 极指向，验证磁场方向',
        durationSec: 1.8,
        cameraPreset: '3d',
        overrides: { showHand: true, handStep: 4, showCompassMatrix: true },
        animatePhysics: true,
      },
    ];
  }

  if (sceneId === 'hall-effect') {
    return [
      {
        id: uid(1),
        title: '1. 3D 导体板与电流',
        caption: '第1步：观察载流子定向移动方向与垂直磁场 B',
        durationSec: 1.2,
        cameraPreset: '3d',
        overrides: { showHand: false },
        animatePhysics: true,
      },
      {
        id: uid(2),
        title: '2. 左手定则判偏转',
        caption: '第2步：用左手定则判断载流子受洛伦兹力向哪一侧偏转',
        durationSec: 1.6,
        cameraPreset: '3d',
        overrides: { showHand: true, handStep: 4 },
        animatePhysics: true,
      },
      {
        id: uid(3),
        title: '3. 电荷聚集与电势高低',
        caption: '第3步：上下表面形成电势差与平衡电场，对比电势高低',
        durationSec: 1.8,
        cameraPreset: '2d',
        overrides: { showHand: true, handStep: 4 },
        animatePhysics: true,
      },
    ];
  }

  // Default 4-step story for ampere, lorentz, right-hand, sandbox
  const isRight = sceneId === 'right-hand';
  const handWord = isRight ? '右手' : '左手';
  const step2Word =
    sceneId === 'lorentz'
      ? '四指对准等效电流方向（负电荷取反）'
      : isRight
        ? '大拇指对准导体运动速度 v'
        : '四指对准电流方向 I';
  const step3Word = isRight ? '四指指向即感应电流方向' : '大拇指指向即受力方向 F';

  if (isObliqueNow) {
    return [
      {
        id: uid(1),
        title: '1. 观察场景与夹角 θ',
        caption: '第1步：明确原磁场 B 与电流/速度方向及夹角 θ，建立空间感',
        durationSec: 1.4,
        cameraPreset: '2d',
        overrides: { showHand: false, showDecomposition: false, handStep: 1, wristRoll: 0 },
      },
      {
        id: uid(2),
        title: '2. 分解磁场 B → B⊥ + B∥',
        caption: '第2步：分解磁场 B → 垂直有效分量 B⊥=B·sinθ 与平行无效分量 B∥=B·cosθ',
        durationSec: 1.6,
        cameraPreset: '3d',
        overrides: { showHand: false, showDecomposition: true, handStep: 1, wristRoll: 0 },
      },
      {
        id: uid(3),
        title: `3. 伸出${handWord}先对准方向`,
        caption: `第3步：伸出${handWord}，${step2Word}（准备转腕）`,
        durationSec: 1.4,
        cameraPreset: '3d',
        overrides: { showHand: true, showDecomposition: true, handStep: 3, wristRoll: 0 },
      },
      {
        id: uid(4),
        title: '4. 转腕 90° 迎向 B⊥ 穿掌心',
        caption: `第4步：旋转手腕 90°，让有效磁场 B⊥ 垂直穿入${handWord}掌心！`,
        durationSec: 1.8,
        cameraPreset: '3d',
        overrides: { showHand: true, showDecomposition: true, handStep: 2, wristRoll: 90 },
      },
      {
        id: uid(5),
        title: '5. 拇指指向结果方向',
        caption: `第5步：${step3Word}（大小仅由 B⊥ = B·sinθ 决定）`,
        durationSec: 1.8,
        cameraPreset: '3d',
        overrides: { showHand: true, showDecomposition: true, handStep: 4, wristRoll: 90 },
      },
    ];
  }

  return [
    {
      id: uid(1),
      title: '1. 观察 2D 题目条件',
      caption: '第1步：先看试卷 2D 平面视角，明确磁场 (×/⊙) 与电流/速度方向',
      durationSec: 1.3,
      cameraPreset: '2d',
      overrides: { showHand: false, showPaperPlane: true, handStep: 1, wristRoll: 0 },
    },
    {
      id: uid(2),
      title: '2. 丝滑转入 3D 立体空间',
      caption: '第2步：转入 3D 视角，将平面符号还原成穿透纸面的立体磁感线',
      durationSec: 1.3,
      cameraPreset: '3d',
      overrides: { showHand: false, showPaperPlane: true, handStep: 1, wristRoll: 0 },
    },
    {
      id: uid(3),
      title: `3. 伸出${handWord}先对准方向`,
      caption: `第3步：伸出${handWord}，${step2Word}（准备转腕）`,
      durationSec: 1.3,
      cameraPreset: '3d',
      overrides: { showHand: true, handStep: 3, wristRoll: 0 },
    },
    {
      id: uid(4),
      title: '4. 转腕 90° 让磁感线穿掌心',
      caption: `第4步：旋转手腕 90°，让磁感线垂直穿入${handWord}掌心！`,
      durationSec: 1.7,
      cameraPreset: '3d',
      overrides: { showHand: true, handStep: 2, wristRoll: 90 },
    },
    {
      id: uid(5),
      title: '5. 揭晓受力 / 感应方向',
      caption: `第5步：${step3Word}`,
      durationSec: 1.8,
      cameraPreset: '3d',
      overrides: { showHand: true, handStep: 4, wristRoll: 90 },
    },
  ];
}

export interface SandboxTemplate {
  id: string;
  name: string;
  desc: string;
  objects: SandboxObject[];
}

export const SANDBOX_TEMPLATES: SandboxTemplate[] = [
  {
    id: 'parallel-wires',
    name: '同向平行导线相吸',
    desc: '两根平行通电直导线，实时计算互相产生的磁场与相互吸引的安培力',
    objects: [
      {
        id: 'w1',
        kind: 'wire',
        name: '无限长导线 1 (I₁↑)',
        position: { x: -1.4, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 90 },
        magnitude: 1.6,
        chargeSign: 1,
        size: 1.8,
        handRole: 'field',
        infinite: true,
      },
      {
        id: 'w2',
        kind: 'wire',
        name: '无限长导线 2 (I₂↑)',
        position: { x: 1.4, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 90 },
        magnitude: 1.6,
        chargeSign: 1,
        size: 1.8,
        handRole: 'force',
        infinite: true,
      },
      {
        id: 'c1',
        kind: 'compass',
        name: '小磁针 (中点)',
        position: { x: 0, y: 0, z: 0.9 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1,
        chargeSign: 1,
        size: 1,
        handRole: 'field',
      },
    ],
  },
  {
    id: 'wire-particle',
    name: '匀强磁场 + 粒子与导线',
    desc: '在匀强磁场区同时摆放通电导线、带电粒子与 2D 纸面对比演示',
    objects: [
      {
        id: 'uf1',
        kind: 'uniform-field',
        name: '匀强磁场区 (×)',
        position: { x: 0, y: 0, z: 0 },
        direction: { yaw: -90, pitch: 0 },
        magnitude: 1.2,
        chargeSign: 1,
        size: 3.2,
        handRole: 'field',
      },
      {
        id: 'w1',
        kind: 'wire',
        name: '通电直导线',
        position: { x: 0, y: 1.1, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1.2,
        chargeSign: 1,
        size: 1.5,
        handRole: 'force',
      },
      {
        id: 'p1',
        kind: 'particle',
        name: '负电荷粒子 (-q)',
        position: { x: 0, y: -1.2, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1.2,
        chargeSign: -1,
        size: 1.0,
        handRole: 'force',
      },
      {
        id: 'pp1',
        kind: 'paper-plane',
        name: '2D 参考纸面',
        position: { x: 0, y: 0, z: -0.05 },
        direction: { yaw: -90, pitch: 0 },
        magnitude: 1,
        chargeSign: 1,
        size: 3.0,
        handRole: 'field',
      },
    ],
  },
  {
    id: 'crossed-wires-sandbox',
    name: '垂直交叉双导线（转动 + 相吸）',
    desc: '自由实验台版交叉双杆：锁定杆1磁感线，开「运动趋势」看杆2实时转正并吸引',
    objects: [
      {
        id: 'cw1',
        kind: 'wire',
        name: '无限长竖直导线 1 (I₁↑)',
        position: { x: 0, y: 0, z: -0.45 },
        direction: { yaw: 0, pitch: 90 },
        magnitude: 1.8,
        chargeSign: 1,
        size: 1.8,
        handRole: 'field',
        infinite: true,
      },
      {
        id: 'cw2',
        kind: 'wire',
        name: '有限长水平杆 2 (I₂→)',
        position: { x: 0, y: 0, z: 0.45 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1.6,
        chargeSign: 1,
        size: 1.7,
        handRole: 'force',
        infinite: false,
      },
    ],
  },
  {
    id: 'coil-motor',
    name: '匀强磁场 + 通电线圈转动',
    desc: '演示通电环形线圈在匀强磁场中受磁力矩转动对齐（电动机原理）',
    objects: [
      {
        id: 'uf-m',
        kind: 'uniform-field',
        name: '匀强磁场 (→ 右)',
        position: { x: 0, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1.3,
        chargeSign: 1,
        size: 3.2,
        handRole: 'field',
      },
      {
        id: 'loop-m',
        kind: 'loop',
        name: '通电环形线圈',
        position: { x: 0, y: 0, z: 0 },
        direction: { yaw: 90, pitch: 0 },
        magnitude: 1.6,
        chargeSign: 1,
        size: 1.35,
        handRole: 'field',
      },
    ],
  },
  {
    id: 'solenoid-compass',
    name: '螺线管 + 小磁针探阵',
    desc: '螺线管内部与外部放多枚小磁针，直观对比管内外磁场反向',
    objects: [
      {
        id: 'sol1',
        kind: 'solenoid',
        name: '通电螺线管',
        position: { x: 0, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1.8,
        chargeSign: 1,
        size: 1.4,
        handRole: 'field',
      },
      {
        id: 'c-in',
        kind: 'compass',
        name: '管内小磁针',
        position: { x: 0, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1,
        chargeSign: 1,
        size: 1,
        handRole: 'field',
      },
      {
        id: 'c-top',
        kind: 'compass',
        name: '上方小磁针',
        position: { x: 0, y: 1.65, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1,
        chargeSign: 1,
        size: 1,
        handRole: 'field',
      },
      {
        id: 'c-right',
        kind: 'compass',
        name: '右端小磁针',
        position: { x: 2.35, y: 0, z: 0 },
        direction: { yaw: 0, pitch: 0 },
        magnitude: 1,
        chargeSign: 1,
        size: 1,
        handRole: 'field',
      },
    ],
  },
];
