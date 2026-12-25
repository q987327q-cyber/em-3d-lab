export type SceneId =
  | 'ampere'
  | 'lorentz'
  | 'right-hand'
  | 'ampere-rule'
  | 'parallel-wires'
  | 'right-then-left'
  | 'inclined-rail'
  | 'circular-motion'
  | 'hall-effect'
  | 'sandbox';

export type ThemeMode = 'light' | 'dark';

export type CameraPreset = '2d' | '3d' | 'first-person';

export type HandPoseType =
  | 'left-flat'
  | 'right-flat'
  | 'right-grip-wire'
  | 'right-grip-coil';

export type CardinalDir = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface SphericalDir {
  /** Azimuth in degrees (-180..180): 0 = +X, 90 = +Z (out), -90 = -Z (in), 180 = -X */
  yaw: number;
  /** Elevation in degrees (-90..90): 90 = +Y (up), -90 = -Y (down) */
  pitch: number;
}

export type AmpereRuleSubMode = 'wire' | 'loop' | 'solenoid';
export type ParallelWireMode = 'same' | 'opposite' | 'crossed';
export type ParallelFocusMode = 'rod1-to-rod2' | 'rod2-to-rod1' | 'both';
export type RightThenLeftPhase = 'right' | 'left' | 'both';
export type InclinedFieldMode =
  | 'vertical-up'
  | 'vertical-down'
  | 'perp-up'
  | 'perp-down'
  | 'horizontal-right'
  | 'custom';
export type HallSubMode = 'hall' | 'velocity-selector';

export type SandboxObjKind =
  | 'uniform-field'
  | 'wire'
  | 'loop'
  | 'solenoid'
  | 'particle'
  | 'compass'
  | 'paper-plane';

export interface SandboxObject {
  id: string;
  kind: SandboxObjKind;
  name: string;
  position: Vec3Tuple;
  direction: SphericalDir;
  /** Strength: B for uniform-field, I for wire/loop/solenoid, v for particle */
  magnitude: number;
  /** Charge sign for particle (+1 or -1) or current polarity */
  chargeSign: 1 | -1;
  /** Size scale (box half-extent, wire length, coil radius) */
  size: number;
  /** Hand attachment mode when selected: 'force' (Left) or 'field' (Right grip) */
  handRole: 'force' | 'field';
  /** For wire objects: true = infinite straight wire (Ampère 1/r law, ignores torque); false = finite rod with endpoint torque */
  infinite?: boolean;
}

export interface SceneParams {
  /** Primary B-field direction for uniform-field scenes */
  bDir: SphericalDir;
  /** Primary current / velocity direction */
  ivDir: SphericalDir;
  /** Charge sign: +1 positive, -1 negative */
  chargeSign: 1 | -1;
  /** Show 3D floating text labels (turn off for clean uncluttered visuals) */
  showLabels: boolean;
  /** Show 3D magnetic field lines around wires/coils/solenoids */
  showFieldLines: boolean;
  /** Show idealized motion trend (trajectories, ghost silhouettes, attract/repel/helix animation) */
  showMotionTrend: boolean;
  /** Show 2D paper reference plane with × / ⊙ */
  showPaperPlane: boolean;
  /** Show non-orthogonal decomposition (B_perp / sinθ) */
  showDecomposition: boolean;
  /** Show 3D hand */
  showHand: boolean;
  /** Translucent hand (see field piercing palm) vs solid */
  handTranslucent: boolean;
  /** Wrist roll progress in degrees (0 = initial pre-twist, 90 = palm squarely catching B_perp) */
  wristRoll: number;
  /** Hand teaching step: 1=decompose B, 2=palm/grip, 3=fingers/vel, 4=result */
  handStep: 1 | 2 | 3 | 4;
  /** Play continuous motion animation */
  isPlaying: boolean;
  /** Ampere rule sub-mode */
  ampereSubMode: AmpereRuleSubMode;
  /** Parallel wires mode: same (attract), opposite (repel), crossed (rotate + attract) */
  parallelMode: ParallelWireMode;
  /** Which rod's magnetic field & force to inspect */
  parallelFocus: ParallelFocusMode;
  /** Optional isolated field source object ID in Free Sandbox */
  sandboxFieldFocusId: string | null;
  /** Reverse current in Ampere rule / inclined rail / hall */
  currentReversed: boolean;
  /** Show compass matrix in Ampere rule */
  showCompassMatrix: boolean;
  /** Right-then-left active phase */
  rtlPhase: RightThenLeftPhase;
  /** Inclined rail angle in degrees (15..60) */
  inclineAngle: number;
  /** Inclined rail field preset */
  inclinedFieldMode: InclinedFieldMode;
  /** Circular motion radius scale / speed / B strength */
  particleSpeed: number;
  fieldStrength: number;
  /** Hall effect vs velocity selector */
  hallSubMode: HallSubMode;
}

export interface CameraPose {
  position: Vec3Tuple;
  target: Vec3Tuple;
}

export interface GifStep {
  id: string;
  title: string;
  caption: string;
  durationSec: number;
  cameraPreset?: CameraPreset;
  customCamera?: CameraPose;
  /** Optional parameter overrides applied for this step */
  overrides: Partial<SceneParams>;
  /** Whether to advance physics animation during this step */
  animatePhysics?: boolean;
}

export interface PhysicsReadout {
  ruleTitle: string;
  handName: string;
  handColor: 'left' | 'right' | 'both' | 'none';
  formula: string;
  angleDeg?: number;
  sinTheta?: number;
  cosTheta?: number;
  isParallel?: boolean;
  isOblique?: boolean;
  bPerpText?: string;
  bParallelText?: string;
  bText: string;
  ivLabel: string;
  ivText: string;
  resultLabel: string;
  resultText: string;
  tip: string;
}

export interface SceneMeta {
  id: SceneId;
  shortName: string;
  title: string;
  badge: string;
  badgeType: 'left' | 'right' | 'both' | 'sandbox';
  description: string;
}

export const SCENE_CATALOG: SceneMeta[] = [
  {
    id: 'ampere',
    shortName: '安培力',
    title: '左手定则 · 安培力',
    badge: '左手·判力',
    badgeType: 'left',
    description: '磁感线穿掌心，四指指电流 I，拇指指安培力 F',
  },
  {
    id: 'lorentz',
    shortName: '洛伦兹力',
    title: '左手定则 · 洛伦兹力',
    badge: '左手·判力',
    badgeType: 'left',
    description: '正电荷四指指 v，负电荷四指指 -v，拇指指洛伦兹力 f',
  },
  {
    id: 'right-hand',
    shortName: '右手定则',
    title: '右手定则 · 切割磁感线',
    badge: '右手·判电',
    badgeType: 'right',
    description: '磁感线穿掌心，拇指指导体运动 v，四指指感应电流 I',
  },
  {
    id: 'ampere-rule',
    shortName: '安培定则',
    title: '安培定则 · 右手螺旋',
    badge: '右手·判磁',
    badgeType: 'right',
    description: '直导线、环形电流与通电螺线管 3D 磁场 + 小磁针矩阵',
  },
  {
    id: 'parallel-wires',
    shortName: '双杆作用',
    title: '双杆相互作用（磁感线 + 运动趋势）',
    badge: '先磁后力',
    badgeType: 'both',
    description: '单独查看一杆 3D 磁感线与另一杆受力，演示同向相吸、反向相斥与交叉转动',
  },
  {
    id: 'right-then-left',
    shortName: '先右后左',
    title: '「先右后左」电磁感应联动',
    badge: '左力右电',
    badgeType: 'both',
    description: '先用右手判感应电流，再用左手判阻碍运动的安培力',
  },
  {
    id: 'inclined-rail',
    shortName: '斜面导轨',
    title: '斜面导轨安培力分析',
    badge: '左手·难点',
    badgeType: 'left',
    description: '3D 立体与 2D 侧视截面一键切换，看清重力、支持力与安培力',
  },
  {
    id: 'circular-motion',
    shortName: '圆周运动',
    title: '带电粒子磁场圆周运动',
    badge: '左手·动态',
    badgeType: 'left',
    description: '3D 左手随粒子实时旋转，直观理解洛伦兹力充当向心力',
  },
  {
    id: 'hall-effect',
    shortName: '霍尔/速度',
    title: '霍尔效应 & 速度选择器',
    badge: '左手·应用',
    badgeType: 'left',
    description: '载流子偏转聚集、上下表面电势高低与电场力平衡演示',
  },
  {
    id: 'sandbox',
    shortName: '自由实验台',
    title: '3D 自由实验台',
    badge: '自由搭建',
    badgeType: 'sandbox',
    description: '自由添加磁场、导线、线圈、螺线管、粒子与小磁针，实时叠加算场',
  },
];
