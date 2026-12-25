import * as THREE from 'three';
import {
  CameraPose,
  CameraPreset,
  HandPoseType,
  PhysicsReadout,
  SandboxObject,
  SceneId,
  SceneParams,
  ThemeMode,
} from '../types';
import {
  buildLeftHandQuaternion,
  buildRightHandFlatQuaternion,
  buildRightHandGripQuaternion,
  computeCrossDecomp,
  computeFirstPersonCameraForHand,
  computeSandboxBField,
  DEG2RAD,
  describeDirectionZh,
  fieldOfCurrentLoop,
  fieldOfSolenoid,
  fieldOfStraightWire,
  makePerpBasis,
  sphericalToVec3,
} from '../physics/emEngine';
import { acquireTeachingHand, TeachingHand3D } from './HandModel3D';
import {
  COLORS,
  createCompass3D,
  createDashedSegment,
  createDecompositionOverlay,
  createDipoleFieldLines3D,
  createMotionTrendIndicator,
  createPaperPlane,
  createTextSprite,
  createThickArrow,
  createUniformFieldArrows,
  createWireFieldLines3D,
} from './primitives3D';

export interface BuiltSceneResult {
  group: THREE.Group;
  hands: TeachingHand3D[];
  readout: PhysicsReadout;
  cameras: Record<CameraPreset, CameraPose>;
  /** Called every animation frame with elapsed physics time `t` (seconds) */
  updateDynamic?: (t: number, handStep: 1 | 2 | 3 | 4) => void;
}

function toTuple(v: THREE.Vector3) {
  return { x: v.x, y: v.y, z: v.z };
}

function createCopperWire(
  center: THREE.Vector3,
  dirUnit: THREE.Vector3,
  length: number,
  radius = 0.085,
): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: COLORS.WIRE,
    metalness: 0.55,
    roughness: 0.32,
  });
  const cyl = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 20),
    mat,
  );
  cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirUnit);
  cyl.position.copy(center);
  g.add(cyl);

  // Subtle end caps
  const capMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.6, roughness: 0.3 });
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.04, 14, 12), capMat);
    cap.position.copy(center).addScaledVector(dirUnit, (s * length) / 2);
    g.add(cap);
  }
  return g;
}

function createChargeSphere(
  pos: THREE.Vector3,
  chargeSign: 1 | -1,
  radius = 0.24,
  label?: string,
): THREE.Group {
  const g = new THREE.Group();
  const color = chargeSign > 0 ? COLORS.POS_Q : COLORS.NEG_Q;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 24, 20),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.28,
      roughness: 0.25,
      metalness: 0.1,
    }),
  );
  mesh.position.copy(pos);
  g.add(mesh);

  const sp = createTextSprite(label ?? (chargeSign > 0 ? '+q' : '-q'), {
    bg: chargeSign > 0 ? 'rgba(220,38,38,0.92)' : 'rgba(37,99,235,0.92)',
    scale: 0.42,
    fontSize: 36,
  });
  sp.position.copy(pos).add(new THREE.Vector3(0, radius + 0.34, 0));
  g.add(sp);
  return g;
}

function buildAmpereOrLorentz(
  mode: 'ampere' | 'lorentz',
  params: SceneParams,
  theme: ThemeMode,
): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const origin = new THREE.Vector3(0, 0, 0);

  const bDir = sphericalToVec3(params.bDir);
  const rawIV = sphericalToVec3(params.ivDir);
  const chargeSign = mode === 'lorentz' ? params.chargeSign : 1;
  const iEff = rawIV.clone().multiplyScalar(chargeSign);
  const decomp = computeCrossDecomp(iEff, bDir);
  const rawDecomp = computeCrossDecomp(rawIV, bDir);
  const isOblique = !decomp.isParallel && Math.abs(decomp.angleDeg - 90) >= 3;
  const cosTheta = Math.abs(Math.cos((rawDecomp.angleDeg * Math.PI) / 180));

  // Uniform B field (respects showFieldLines; dimmed when oblique decomposition is emphasized)
  if (params.showFieldLines) {
    group.add(
      createUniformFieldArrows(origin, bDir, theme, {
        span: 3.8,
        length: 3.8,
        grid: 3,
        opacity: isOblique && params.showDecomposition ? 0.22 : 0.5,
      }),
    );
  }

  // 2D paper plane
  if (params.showPaperPlane) {
    group.add(createPaperPlane(bDir, theme, 5.8, params.showLabels));
  }

  // Conductor or Particle
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  if (mode === 'ampere') {
    group.add(createCopperWire(origin, rawIV, 4.0, 0.095));
    group.add(
      createThickArrow(origin.clone().addScaledVector(rawIV, -0.3), rawIV, 2.2, iColor, {
        shaftRadius: 0.06,
        label: 'I 电流',
      }),
    );
  } else {
    group.add(createChargeSphere(origin, chargeSign, 0.26));
    group.add(
      createThickArrow(origin, rawIV, 2.1, iColor, {
        shaftRadius: 0.06,
        label: chargeSign > 0 ? 'v (+q 速度)' : 'v (-q 速度)',
      }),
    );
    if (chargeSign < 0) {
      // Explicitly show effective current (-v) for four fingers!
      group.add(
        createThickArrow(origin, iEff, 2.0, COLORS.NEG_EQUIV, {
          shaftRadius: 0.048,
          opacity: 0.88,
          label: '四指方向 (-v 等效I)',
          labelBg: 'rgba(217, 119, 6, 0.94)',
        }),
      );
      group.add(createDashedSegment(origin, origin.clone().addScaledVector(iEff, 2.1), COLORS.NEG_EQUIV));
    }
  }

  // Non-orthogonal decomposition (placed cleanly on the palm-facing incoming side!)
  if (params.showDecomposition) {
    if (isOblique) {
      group.add(
        createDecompositionOverlay(
          origin,
          iEff,
          bDir,
          decomp.bPerp,
          decomp.bParallel,
          decomp.angleDeg,
          theme,
          params.handStep === 1,
        ),
      );
    } else if (params.handStep === 1 && !decomp.isParallel) {
      const perpHint = createTextSprite('当前 B ⊥ 方向 (90°)，已垂直穿掌心，无需分解（点右侧「斜交 45°」可演示分解）', {
        bg: 'rgba(8, 145, 178, 0.92)',
        scale: 0.42,
        fontSize: 32,
      });
      perpHint.position.set(0, 1.95, 0);
      group.add(perpHint);
    }
  }

  // Force arrow or parallel warning
  let handQuat: THREE.Quaternion | null = null;
  if (decomp.isParallel) {
    const warn = createTextSprite('B ∥ 方向，夹角 0°/180°，受力 F = 0', {
      bg: 'rgba(220, 38, 38, 0.94)',
      scale: 0.62,
      fontSize: 38,
    });
    warn.position.set(0, 1.8, 0);
    group.add(warn);
  } else {
    const fLen = 1.2 + 1.15 * decomp.sinTheta;
    if (params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85)) {
      group.add(
        createThickArrow(origin, decomp.resultUnit, fLen, fColor, {
          shaftRadius: 0.072,
          headLength: 0.42,
          headRadius: 0.18,
          label: mode === 'ampere' ? 'F 安培力' : 'f 洛伦兹力',
        }),
      );
    }

    handQuat = buildLeftHandQuaternion(iEff, bDir);
    if (params.showHand && handQuat) {
      const hand = acquireTeachingHand('left-flat');
      hand.setTranslucent(params.handTranslucent);
      hand.setTeachingStep(params.handStep, 0);
      hand.root.position.copy(origin);
      hand.root.quaternion.copy(handQuat);
      hand.root.scale.setScalar(1.05);
      group.add(hand.root);
      hands.push(hand);
    }
  }

  const fpCam = handQuat
    ? computeFirstPersonCameraForHand(origin, handQuat, false)
    : { position: new THREE.Vector3(0, -2.5, 4.5), target: origin };

  // Idealized Motion Trend Visualization (Ampere wire acceleration OR Lorentz arc / 3D helix!)
  let updateDynamic: ((t: number, handStep: 1 | 2 | 3 | 4) => void) | undefined;
  const trendColor = theme === 'dark' ? COLORS.TREND_DARK : COLORS.TREND;

  if (params.showMotionTrend && !decomp.isParallel) {
    if (mode === 'ampere') {
      const fHat = decomp.resultUnit.clone();
      const travelDist = 0.75 + 0.8 * decomp.sinTheta;
      group.add(
        createMotionTrendIndicator(
          origin.clone().addScaledVector(rawIV, 0.9),
          fHat,
          travelDist,
          theme,
          '运动趋势 (加速平移)',
        ),
      );
      const ghostWire = createCopperWire(origin, rawIV, 3.8, 0.085);
      ghostWire.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material = obj.material.clone();
          obj.material.color.setHex(trendColor);
          obj.material.emissive.setHex(trendColor);
          obj.material.emissiveIntensity = 0.25;
          obj.material.transparent = true;
          obj.material.opacity = 0.55;
        }
      });
      group.add(ghostWire);
      updateDynamic = (t, step) => {
        const cycle = (t * 0.55) % 1;
        const accelU = cycle * cycle; // Quadratic s = ½at² idealized acceleration!
        ghostWire.position.copy(fHat).multiplyScalar(travelDist * accelU);
        hands.forEach((h) => h.setTeachingStep(step, t));
      };
    } else {
      // Exact analytical Lorentz trajectory: circular arc if 90°, true 3D HELIX if oblique!
      const vPar = bDir.clone().multiplyScalar(rawIV.dot(bDir));
      const vPerp = rawIV.clone().sub(vPar);
      const vPerpLen = vPerp.length();
      const vPerpHat = vPerp.clone().normalize();
      const cHat = decomp.resultUnit.clone(); // points toward center of curvature!
      const R = THREE.MathUtils.clamp(1.65 * vPerpLen, 0.75, 1.85);
      const maxS = isOblique ? Math.PI * 2.25 : Math.PI * 1.15;
      const pts: THREE.Vector3[] = [];
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const s = (i / steps) * maxS;
        const p = new THREE.Vector3()
          .addScaledVector(cHat, R * (1 - Math.cos(s)))
          .addScaledVector(vPerpHat, R * Math.sin(s))
          .addScaledVector(vPar, s * 1.35);
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 72, 0.036, 8, false),
        new THREE.MeshStandardMaterial({
          color: trendColor,
          emissive: trendColor,
          emissiveIntensity: 0.28,
          transparent: true,
          opacity: 0.82,
        }),
      );
      group.add(tube);

      const endLabel = createTextSprite(
        isOblique ? '运动趋势：3D 螺旋线轨迹' : '运动趋势：向受力侧偏转圆弧',
        { bg: 'rgba(124, 58, 237, 0.94)', scale: 0.42, fontSize: 33 },
      );
      endLabel.position.copy(pts[pts.length - 1]).add(new THREE.Vector3(0, 0.38, 0));
      group.add(endLabel);

      const tracer = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 18, 14),
        new THREE.MeshStandardMaterial({
          color: chargeSign > 0 ? COLORS.POS_Q : COLORS.NEG_Q,
          emissive: trendColor,
          emissiveIntensity: 0.45,
        }),
      );
      group.add(tracer);

      updateDynamic = (t, step) => {
        const u = (t * 0.36) % 1;
        tracer.position.copy(curve.getPointAt(u));
        hands.forEach((h) => h.setTeachingStep(step, t));
      };
    }
  }

  const formula =
    mode === 'ampere'
      ? decomp.isParallel
        ? 'F = BIL sin(0°) = 0'
        : `F = BIL sin(${Math.round(rawDecomp.angleDeg)}°) = ${rawDecomp.sinTheta.toFixed(2)} BIL`
      : decomp.isParallel
        ? 'f = qvB sin(0°) = 0'
        : `f = |q|vB sin(${Math.round(rawDecomp.angleDeg)}°) = ${rawDecomp.sinTheta.toFixed(2)} |q|vB`;

  const readout: PhysicsReadout = {
    ruleTitle: mode === 'ampere' ? '左手定则 · 安培力' : '左手定则 · 洛伦兹力',
    handName: '左手（展掌）',
    handColor: 'left',
    formula,
    angleDeg: Math.round(rawDecomp.angleDeg),
    sinTheta: rawDecomp.sinTheta,
    cosTheta,
    isParallel: decomp.isParallel,
    isOblique,
    bPerpText: isOblique
      ? `${rawDecomp.sinTheta.toFixed(2)}B · ${describeDirectionZh(decomp.bPerp)}（垂直穿掌心）`
      : undefined,
    bParallelText: isOblique
      ? `${cosTheta.toFixed(2)}B · 沿四指平行（不产生力 F=0）`
      : undefined,
    bText: describeDirectionZh(bDir),
    ivLabel: mode === 'ampere' ? '电流 I' : chargeSign > 0 ? '正电荷 v' : '负电荷 v (四指取反)',
    ivText: describeDirectionZh(rawIV),
    resultLabel: mode === 'ampere' ? '安培力 F' : '洛伦兹力 f',
    resultText: decomp.isParallel ? 'F = 0（平行不受力）' : describeDirectionZh(decomp.resultUnit),
    tip: isOblique
      ? `斜交分解（θ=${Math.round(rawDecomp.angleDeg)}°）：掌心不能被原 B 垂直穿过！先将 B 分解为垂直掌心的有效分量 B⊥（产生力）和沿四指的无效分量 B∥（F=0）。`
      : mode === 'lorentz' && chargeSign < 0
        ? '易错提醒：负电荷运动方向与等效电流相反，左手四指必须指向 -v！'
        : '口诀：伸左手，磁感线穿掌心，四指指电流(正电荷方向)，大拇指指向受力方向。',
  };

  return {
    group,
    hands,
    readout,
    cameras: {
      '2d': { position: { x: 0, y: 0.1, z: 9.2 }, target: { x: 0, y: 0.1, z: 0 } },
      '3d': { position: { x: 5.4, y: 5.0, z: 6.4 }, target: { x: 0, y: 0.1, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic,
  };
}

function buildRightHandScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const origin = new THREE.Vector3(0, 0, 0);

  const bDir = sphericalToVec3(params.bDir);
  const vDir = sphericalToVec3(params.ivDir);
  const decomp = computeCrossDecomp(vDir, bDir);
  const isOblique = !decomp.isParallel && Math.abs(decomp.angleDeg - 90) >= 3;
  const cosTheta = Math.abs(Math.cos((decomp.angleDeg * Math.PI) / 180));
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  if (params.showFieldLines) {
    group.add(
      createUniformFieldArrows(origin, bDir, theme, {
        span: 4.0,
        length: 3.6,
        grid: 3,
        opacity: isOblique && params.showDecomposition ? 0.22 : 0.5,
      }),
    );
  }
  if (params.showPaperPlane) {
    group.add(createPaperPlane(bDir, theme, 5.8, params.showLabels));
  }

  // Sliding rod & rails group (dynamically oscillates gently if playing)
  const sliderGroup = new THREE.Group();
  group.add(sliderGroup);

  const rodAxis = decomp.isParallel ? new THREE.Vector3(0, 1, 0) : decomp.resultUnit.clone();
  const railMat = new THREE.MeshStandardMaterial({
    color: COLORS.RAIL,
    metalness: 0.65,
    roughness: 0.3,
  });

  // Two parallel rails along vDir, offset along ±rodAxis
  for (const s of [-1.55, 1.55]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.4, 14), railMat);
    rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vDir);
    rail.position.copy(rodAxis).multiplyScalar(s);
    group.add(rail);
  }
  // End resistor bar connecting rails on the -v side
  const endBar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.1, 14), railMat);
  endBar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rodAxis);
  endBar.position.copy(vDir).multiplyScalar(-2.2);
  group.add(endBar);

  // Moving copper rod
  sliderGroup.add(createCopperWire(origin, rodAxis, 3.3, 0.1));
  sliderGroup.add(
    createThickArrow(origin, vDir, 1.9, iColor, {
      shaftRadius: 0.06,
      label: 'v 切割速度',
    }),
  );

  if (params.showDecomposition) {
    group.add(
      createDecompositionOverlay(
        origin,
        vDir,
        bDir,
        decomp.bPerp,
        decomp.bParallel,
        decomp.angleDeg,
        theme,
        params.handStep === 1,
      ),
    );
  }

  let handQuat: THREE.Quaternion | null = null;
  if (decomp.isParallel) {
    const warn = createTextSprite('v ∥ B，不切割磁感线，无感应电流 (I = 0)', {
      bg: 'rgba(220, 38, 38, 0.94)',
      scale: 0.58,
      fontSize: 36,
    });
    warn.position.set(0, 1.8, 0);
    group.add(warn);
  } else {
    if (params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85)) {
      sliderGroup.add(
        createThickArrow(origin.clone().addScaledVector(rodAxis, -0.3), rodAxis, 2.2, fColor, {
          shaftRadius: 0.07,
          label: 'I 感应电流',
        }),
      );
    }

    handQuat = buildRightHandFlatQuaternion(vDir, bDir);
    if (params.showHand && handQuat) {
      const hand = acquireTeachingHand('right-flat');
      hand.setTranslucent(params.handTranslucent);
      hand.setTeachingStep(params.handStep, 0);
      hand.root.position.copy(origin);
      hand.root.quaternion.copy(handQuat);
      hand.root.scale.setScalar(1.05);
      sliderGroup.add(hand.root);
      hands.push(hand);
    }
  }

  const fpCam = handQuat
    ? computeFirstPersonCameraForHand(origin, handQuat, false)
    : { position: new THREE.Vector3(0, -2.5, 4.5), target: origin };

  return {
    group,
    hands,
    readout: {
      ruleTitle: '右手定则 · 切割磁感线',
      handName: '右手（展掌）',
      handColor: 'right',
      formula: decomp.isParallel
        ? 'E = BLv sin(0°) = 0'
        : `E = BLv sin(${Math.round(decomp.angleDeg)}°) = ${decomp.sinTheta.toFixed(2)} BLv`,
      angleDeg: Math.round(decomp.angleDeg),
      sinTheta: decomp.sinTheta,
      cosTheta,
      isParallel: decomp.isParallel,
      isOblique,
      bPerpText: isOblique
        ? `${decomp.sinTheta.toFixed(2)}B · ${describeDirectionZh(decomp.bPerp)}（垂直穿掌心切割）`
        : undefined,
      bParallelText: isOblique
        ? `${cosTheta.toFixed(2)}B · 沿速度方向（不切割磁感线）`
        : undefined,
      bText: describeDirectionZh(bDir),
      ivLabel: '运动速度 v',
      ivText: describeDirectionZh(vDir),
      resultLabel: '感应电流 I',
      resultText: decomp.isParallel ? 'I = 0（未切割磁感线）' : describeDirectionZh(decomp.resultUnit),
      tip: isOblique
        ? `斜交切割（θ=${Math.round(decomp.angleDeg)}°）：先分解磁场，只有垂直穿掌心的 B⊥ 真正被切割产生感应电动势，沿速度方向的 B∥ 不产生感应电流！`
        : '口诀「因动而电用右手」：磁感线穿右手掌心，大拇指指导体运动方向 v，四指指感应电流方向。',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0.1, z: 9.2 }, target: { x: 0, y: 0.1, z: 0 } },
      '3d': { position: { x: 5.4, y: 5.0, z: 6.4 }, target: { x: 0, y: 0.1, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic: (t, step) => {
      const shift = Math.sin(t * 1.4) * 0.55;
      sliderGroup.position.copy(vDir).multiplyScalar(shift);
      hands.forEach((h) => h.setTeachingStep(step, t));
    },
  };
}

function buildAmpereRuleScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const sub = params.ampereSubMode;
  const sign = params.currentReversed ? -1 : 1;
  const bColor = theme === 'dark' ? COLORS.B_DARK : COLORS.B;
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;

  let handPose: HandPoseType = 'right-grip-wire';
  let handQuat = new THREE.Quaternion();
  const handPos = new THREE.Vector3();
  let readout: PhysicsReadout;

  if (sub === 'wire') {
    const axis = new THREE.Vector3(0, sign, 0);
    group.add(createCopperWire(new THREE.Vector3(0, 0, 0), axis, 5.2, 0.11));
    group.add(
      createThickArrow(new THREE.Vector3(0, -1.6 * sign, 0), axis, 3.2, iColor, {
        shaftRadius: 0.055,
        label: sign > 0 ? 'I 向上 (+Y)' : 'I 向下 (-Y)',
      }),
    );

    // Concentric 3D magnetic field loops around wire
    const radii = [1.05, 1.85];
    const yLevels = [-0.95, 0.95];
    for (const r of radii) {
      for (const y of yLevels) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.025, 10, 48),
          new THREE.MeshStandardMaterial({
            color: bColor,
            transparent: true,
            opacity: 0.72,
          }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = y;
        group.add(ring);

        // Directional cones along the ring in exact right-hand curl sense around `axis`
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2 + 0.35;
          const p = new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r);
          const tang = new THREE.Vector3(Math.cos(ang) * sign, 0, -Math.sin(ang) * sign).normalize();
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(0.095, 0.26, 12),
            new THREE.MeshStandardMaterial({ color: bColor }),
          );
          cone.position.copy(p);
          cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
          group.add(cone);
        }
      }
    }

    // Compass matrix around the wire
    if (params.showCompassMatrix) {
      const compR = 1.85;
      for (let k = 0; k < 6; k++) {
        const ang = (k * Math.PI * 2) / 6;
        const p = new THREE.Vector3(Math.sin(ang) * compR, 0, Math.cos(ang) * compR);
        const bLocal = fieldOfStraightWire(p, new THREE.Vector3(), axis, 5.2, 2.0);
        const comp = createCompass3D(bLocal, 0.95);
        comp.position.copy(p);
        group.add(comp);
      }
    }

    handPose = 'right-grip-wire';
    handQuat = buildRightHandGripQuaternion(axis);
    handPos.set(0, -0.1, 0);

    readout = {
      ruleTitle: '安培定则 · 通电直导线',
      handName: '右手（握持直导线）',
      handColor: 'right',
      formula: 'B ∝ I / r （同心圆闭合磁感线）',
      bText: sign > 0 ? '俯视逆时针环绕导线' : '俯视顺时针环绕导线',
      ivLabel: '电流 I',
      ivText: sign > 0 ? '竖直向上 (+Y)' : '竖直向下 (-Y)',
      resultLabel: '周围磁场 B',
      resultText: sign > 0 ? '正面向右、背面向左（俯视逆时针）' : '正面向左、背面向右（俯视顺时针）',
      tip: '右手握住直导线，大拇指指电流 I，弯曲四指环绕方向即磁感线与小磁针 N 极指向！',
    };
  } else if (sub === 'loop') {
    const axis = new THREE.Vector3(0, sign, 0);
    const R = 1.45;
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(R, 0.09, 18, 56),
      new THREE.MeshStandardMaterial({ color: COLORS.WIRE, metalness: 0.55, roughness: 0.3 }),
    );
    torus.rotation.x = Math.PI / 2;
    group.add(torus);

    // Current arrows on ring (right-hand sense around `axis`)
    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      const p = new THREE.Vector3(Math.sin(ang) * R, 0, Math.cos(ang) * R);
      const tang = new THREE.Vector3(Math.cos(ang) * sign, 0, -Math.sin(ang) * sign).normalize();
      group.add(
        createThickArrow(p.clone().addScaledVector(tang, -0.3), tang, 0.65, iColor, {
          shaftRadius: 0.045,
          label: k === 0 ? 'I 环形电流' : undefined,
        }),
      );
    }

    // Central B arrow + N/S labels
    group.add(
      createThickArrow(new THREE.Vector3(0, -1.5 * sign, 0), axis, 3.2, bColor, {
        shaftRadius: 0.065,
        label: 'B 中心磁场 (N极方向)',
      }),
    );

    // Dipole return loops in XY and ZY planes
    for (const planeRot of [0, Math.PI / 2]) {
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= 28; s++) {
          const theta = (s / 28) * Math.PI * 2;
          const x = side * (R * 0.92 + 0.92 * Math.cos(theta));
          const y = 1.45 * Math.sin(theta);
          pts.push(new THREE.Vector3(x, y, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), planeRot));
        }
        const curve = new THREE.CatmullRomCurve3(pts, true);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 36, 0.02, 8, true),
          new THREE.MeshStandardMaterial({ color: bColor, transparent: true, opacity: 0.55 }),
        );
        group.add(tube);
      }
    }

    // Compasses: 1 at center, 4 outside
    if (params.showCompassMatrix) {
      const testPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 1.55, 0),
        new THREE.Vector3(0, -1.55, 0),
        new THREE.Vector3(2.35, 0, 0),
        new THREE.Vector3(-2.35, 0, 0),
        new THREE.Vector3(0, 0, 2.35),
      ];
      for (const p of testPts) {
        const bLocal = fieldOfCurrentLoop(p, new THREE.Vector3(), axis, R, 2.2);
        const comp = createCompass3D(bLocal, 0.85);
        comp.position.copy(p);
        group.add(comp);
      }
    }

    handPose = 'right-grip-coil';
    handQuat = buildRightHandGripQuaternion(axis);
    handPos.set(0, 0, 0);

    readout = {
      ruleTitle: '安培定则 · 环形电流',
      handName: '右手（四指顺电流）',
      handColor: 'right',
      formula: '环内 B 沿轴向，环外磁场反向闭合',
      bText: sign > 0 ? '环心向上 (+Y，上侧为N极)' : '环心向下 (-Y，下侧为N极)',
      ivLabel: '环形电流 I',
      ivText: sign > 0 ? '俯视逆时针' : '俯视顺时针',
      resultLabel: '环心 / 环外磁场',
      resultText: sign > 0 ? '环内向上、环外向下' : '环内向下、环外向上',
      tip: '右手弯曲四指顺着环形电流方向，伸直的大拇指即指向环内磁场（N极）方向！',
    };
  } else {
    // Solenoid along X axis!
    const axis = new THREE.Vector3(sign, 0, 0);
    const coilR = 0.82;
    const coilLen = 3.2;
    const turns = 7;

    // Translucent core glass cylinder
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(coilR * 0.94, coilR * 0.94, coilLen, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: theme === 'dark' ? 0x334155 : 0xe2e8f0,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    core.rotation.z = Math.PI / 2;
    group.add(core);

    // Helical wire geometry following exact right-hand sense around `axis`!
    // Check: when axis = +X, right-hand curl around +X goes from +Y -> +Z -> -Y -> -Z?
    // Verify: (+X) x (+Y) = (+Z)! YES! So y = R cos(theta), z = R sin(theta) with increasing theta curls in right-hand sense around +X!
    const helixPts: THREE.Vector3[] = [];
    const totalSegs = 160;
    for (let s = 0; s <= totalSegs; s++) {
      const u = s / totalSegs;
      const x = (u - 0.5) * coilLen;
      const theta = u * turns * Math.PI * 2 * sign;
      helixPts.push(new THREE.Vector3(x, Math.cos(theta) * coilR, Math.sin(theta) * coilR));
    }
    const helixCurve = new THREE.CatmullRomCurve3(helixPts);
    const helixMesh = new THREE.Mesh(
      new THREE.TubeGeometry(helixCurve, 160, 0.055, 10, false),
      new THREE.MeshStandardMaterial({ color: COLORS.WIRE, metalness: 0.58, roughness: 0.28 }),
    );
    group.add(helixMesh);

    // Current direction arrows on front face (z = +coilR, where theta = pi/2: tangent is (-sin(theta)*sign, cos(theta)*sign) = (-sign, 0) in y-z! Wait: y=R cos(theta), z=R sin(theta) => dy/dt = -R sin(theta)*sign, dz/dt = R cos(theta)*sign! At z=+R (theta=pi/2 if sign>0 or -pi/2 if sign<0): dy/dt = -R*1*(+1) = -Y (downward on front!) Wait: check with right hand! Thumb right (+X), fingers curl over top (+Y) toward front (+Z) and DOWN (-Y) on the front side!! YES!! Hold your right thumb to the right: on the side facing you, fingers go UP or DOWN? Let's check!!
    // Right thumb pointing RIGHT (+X), palm facing back (-Z), fingers wrap OVER top (+Y) towards YOU (+Z), then go DOWN (-Y) on front (+Z) -> back (-Z) underneath (-Y)!
    // Check cross product: (+X) x (0, 0, +1) = (0, -1, 0) = -Y (DOWN on front)! EXACT MATCH!!
    for (const xPos of [-0.9, 0.0, 0.9]) {
      const frontDir = new THREE.Vector3(0, -sign, 0);
      group.add(
        createThickArrow(new THREE.Vector3(xPos, 0.28 * sign, coilR + 0.09), frontDir, 0.62, iColor, {
          shaftRadius: 0.036,
          headLength: 0.2,
          headRadius: 0.09,
          label: xPos === 0 ? 'I (正面)' : undefined,
        }),
      );
    }

    // Internal uniform field arrows (S -> N inside!)
    group.add(
      createThickArrow(new THREE.Vector3(-1.8 * sign, 0, 0), axis, 3.8, bColor, {
        shaftRadius: 0.058,
        label: '管内 B (S→N)',
      }),
    );

    // N and S pole badges
    const nBadge = createTextSprite('N 极', { bg: 'rgba(220,38,38,0.95)', scale: 0.56 });
    nBadge.position.set(2.25 * sign, 0.72, 0);
    const sBadge = createTextSprite('S 极', { bg: 'rgba(37,99,235,0.95)', scale: 0.56 });
    sBadge.position.set(-2.25 * sign, 0.72, 0);
    group.add(nBadge, sBadge);

    // External return field loops (N -> S outside)
    for (const ySide of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 32; s++) {
        const theta = (s / 32) * Math.PI * 2;
        const x = 2.35 * Math.cos(theta);
        const y = ySide * (0.9 + 0.95 * Math.sin(theta));
        pts.push(new THREE.Vector3(x, y, 0));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 40, 0.018, 8, true),
        new THREE.MeshStandardMaterial({ color: bColor, transparent: true, opacity: 0.5 }),
      );
      group.add(tube);
    }

    // Compasses: inside + outside!
    if (params.showCompassMatrix) {
      const testPts = [
        new THREE.Vector3(0, 0, 0), // INSIDE solenoid!
        new THREE.Vector3(0, 1.85, 0), // Top outside (points opposite!)
        new THREE.Vector3(0, -1.85, 0), // Bottom outside
        new THREE.Vector3(2.45, 0, 0), // Right end
        new THREE.Vector3(-2.45, 0, 0), // Left end
      ];
      for (const p of testPts) {
        const bLocal = fieldOfSolenoid(p, new THREE.Vector3(), axis, coilR, coilLen, 2.5);
        const comp = createCompass3D(bLocal, 0.85);
        comp.position.copy(p);
        group.add(comp);
      }
      const inLabel = createTextSprite('管内小磁针 N 极指向管内磁场方向！', {
        bg: 'rgba(15, 23, 42, 0.86)',
        scale: 0.44,
        fontSize: 32,
      });
      inLabel.position.set(0, -1.15, 1.1);
      group.add(inLabel);
    }

    handPose = 'right-grip-coil';
    handQuat = buildRightHandGripQuaternion(axis);
    handPos.set(0, 0, 0);

    readout = {
      ruleTitle: '安培定则 · 通电螺线管',
      handName: '右手（四指顺绕向）',
      handColor: 'right',
      formula: '管内 B：S极 → N极；管外 B：N极 → S极',
      bText: sign > 0 ? '右端为 N 极，左端为 S 极' : '左端为 N 极，右端为 S 极',
      ivLabel: '正面绕线电流 I',
      ivText: sign > 0 ? '正面竖直向下 (-Y)' : '正面竖直向上 (+Y)',
      resultLabel: '管内 / 管外磁场',
      resultText: sign > 0 ? '管内向右 (+X)，管外向左 (-X)' : '管内向左 (-X)，管外向右 (+X)',
      tip: '高频易错点：小磁针放在螺线管「内部」时，N 极指向螺线管的 N 极（与管外相反）！',
    };
  }

  if (params.showHand) {
    const hand = acquireTeachingHand(handPose);
    hand.setTranslucent(params.handTranslucent);
    hand.setTeachingStep(params.handStep, 0);
    hand.root.position.copy(handPos);
    hand.root.quaternion.copy(handQuat);
    hand.root.scale.setScalar(sub === 'wire' ? 1.05 : 1.0);
    group.add(hand.root);
    hands.push(hand);
  }

  const fpCam = computeFirstPersonCameraForHand(handPos, handQuat, true);

  return {
    group,
    hands,
    readout,
    cameras: {
      '2d': { position: { x: 0, y: 0, z: 9.2 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 5.5, y: 4.0, z: 6.8 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
  };
}

/**
 * Dual-Rod / Parallel & Crossed Current-Carrying Wires Interaction Scene:
 * - Isolate Rod 1's 3D concentric field lines sweeping across Rod 2 -> inspect Rod 2's force & Left Hand
 * - Or isolate Rod 2's field lines across Rod 1 -> inspect Rod 1's force & Left Hand
 * - Idealized Motion Trend: same currents attract, opposite currents repel, crossed wires rotate into parallel alignment then attract!
 */
function buildParallelWiresScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const mode = params.parallelMode;
  const focus = params.parallelFocus;
  const bColor = theme === 'dark' ? COLORS.B_DARK : COLORS.B;
  const bColorAlt = theme === 'dark' ? 0x818cf8 : 0x4f46e5;
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  const isCrossed = mode === 'crossed';
  const i1Dir = new THREE.Vector3(0, 1, 0);
  const i2Dir = isCrossed
    ? new THREE.Vector3(1, 0, 0)
    : new THREE.Vector3(0, mode === 'same' ? 1 : -1, 0);

  const p1 = isCrossed ? new THREE.Vector3(0, 0, -0.4) : new THREE.Vector3(-1.35, 0, 0);
  const p2 = isCrossed ? new THREE.Vector3(0, 0, 0.45) : new THREE.Vector3(1.35, 0, 0);

  const rod1Group = new THREE.Group();
  rod1Group.position.copy(p1);
  const rod2Group = new THREE.Group();
  rod2Group.position.copy(p2);
  group.add(rod1Group, rod2Group);

  // Translucent initial ghost silhouettes when Motion Trend is active
  if (params.showMotionTrend) {
    const makeGhost = (pos: THREE.Vector3, dir: THREE.Vector3) => {
      const g = createCopperWire(pos, dir, 4.1, 0.085);
      g.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material = obj.material.clone();
          obj.material.color.setHex(0x94a3b8);
          obj.material.transparent = true;
          obj.material.opacity = 0.25;
        }
      });
      return g;
    };
    if (!isCrossed) group.add(makeGhost(p1, i1Dir));
    group.add(makeGhost(p2, i2Dir));
  }

  // Rod 1 & Rod 2 physical copper conductors + current arrows
  rod1Group.add(createCopperWire(new THREE.Vector3(), i1Dir, 4.2, 0.105));
  rod1Group.add(
    createThickArrow(i1Dir.clone().multiplyScalar(-0.7), i1Dir, 1.9, iColor, {
      shaftRadius: 0.056,
      label: isCrossed ? 'I₁ 固定杆(向上)' : 'I₁ (杆 1 向上)',
    }),
  );

  rod2Group.add(createCopperWire(new THREE.Vector3(), i2Dir, 4.2, 0.105));
  rod2Group.add(
    createThickArrow(i2Dir.clone().multiplyScalar(-0.7), i2Dir, 1.9, iColor, {
      shaftRadius: 0.056,
      label: isCrossed
        ? 'I₂ 自由杆(向右)'
        : mode === 'same'
          ? 'I₂ (杆 2 向上)'
          : 'I₂ (杆 2 向下)',
    }),
  );

  // 3D Concentric Magnetic Field Lines (isolatable per rod!)
  if (params.showFieldLines) {
    if (focus === 'rod1-to-rod2' || focus === 'both' || isCrossed) {
      const radii = isCrossed ? [0.75, 1.5, 2.25] : [0.85, 1.75, 2.7];
      rod1Group.add(
        createWireFieldLines3D(new THREE.Vector3(), i1Dir, {
          radii,
          axialOffsets: [-1.0, 0, 1.0],
          color: bColor,
          opacity: focus === 'rod1-to-rod2' || isCrossed ? 0.78 : 0.45,
          tubeRadius: focus === 'rod1-to-rod2' || isCrossed ? 0.025 : 0.018,
        }),
      );
    }
    if ((focus === 'rod2-to-rod1' || focus === 'both') && !isCrossed) {
      rod2Group.add(
        createWireFieldLines3D(new THREE.Vector3(), i2Dir, {
          radii: [0.85, 1.75, 2.7],
          axialOffsets: [-1.0, 0, 1.0],
          color: focus === 'rod2-to-rod1' ? bColor : bColorAlt,
          opacity: focus === 'rod2-to-rod1' ? 0.78 : 0.42,
          tubeRadius: focus === 'rod2-to-rod1' ? 0.025 : 0.018,
        }),
      );
    }
  }

  let primaryHandQuat = new THREE.Quaternion();
  const primaryHandPos = new THREE.Vector3();
  let handIsGrip = false;

  if (!isCrossed) {
    // Exact Biot-Savart fields at opposite rod centers
    const b1At2 = new THREE.Vector3(0, 0, -1); // I1(+Y) x (+X) = -Z (向里 ×)
    const b2At1 = new THREE.Vector3(0, 0, mode === 'same' ? 1 : -1); // I2(±Y) x (-X) = ±Z
    const f12 = new THREE.Vector3().crossVectors(i2Dir, b1At2).normalize(); // same: -X (attract); opposite: +X (repel)
    const f21 = new THREE.Vector3().crossVectors(i1Dir, b2At1).normalize(); // same: +X (attract); opposite: -X (repel)

    // Field vector arrows at the target rod(s)
    if (focus === 'rod1-to-rod2' || focus === 'both') {
      rod2Group.add(
        createThickArrow(new THREE.Vector3(0, 0, 0.7), b1At2, 1.55, bColor, {
          shaftRadius: 0.052,
          label: 'B₁ (杆1产生·向里×)',
        }),
      );
      if (params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85)) {
        rod2Group.add(
          createThickArrow(new THREE.Vector3(), f12, 1.8, fColor, {
            shaftRadius: 0.07,
            headLength: 0.38,
            headRadius: 0.16,
            label: mode === 'same' ? 'F₁→₂ (向左相吸)' : 'F₁→₂ (向右相斥)',
          }),
        );
      }
    }

    if (focus === 'rod2-to-rod1' || focus === 'both') {
      rod1Group.add(
        createThickArrow(
          new THREE.Vector3(0, 0, -b2At1.z * 0.7),
          b2At1,
          1.55,
          focus === 'rod2-to-rod1' ? bColor : bColorAlt,
          {
            shaftRadius: 0.052,
            label: mode === 'same' ? 'B₂ (杆2产生·向外⊙)' : 'B₂ (杆2产生·向里×)',
          },
        ),
      );
      if (params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85)) {
        rod1Group.add(
          createThickArrow(new THREE.Vector3(), f21, 1.8, fColor, {
            shaftRadius: 0.07,
            headLength: 0.38,
            headRadius: 0.16,
            label: mode === 'same' ? 'F₂→₁ (向右相吸)' : 'F₂→₁ (向左相斥)',
          }),
        );
      }
    }

    // 3D Hand placement: step <= 2 shows Right Hand Grip on source rod; step >= 3 shows Left Hand on target rod!
    if (params.showHand) {
      if (params.handStep <= 2 && focus !== 'both') {
        const srcGroup = focus === 'rod1-to-rod2' ? rod1Group : rod2Group;
        const srcDir = focus === 'rod1-to-rod2' ? i1Dir : i2Dir;
        const qGrip = buildRightHandGripQuaternion(srcDir);
        const rHand = acquireTeachingHand('right-grip-wire');
        rHand.setTranslucent(params.handTranslucent);
        rHand.setTeachingStep(params.handStep, 0);
        rHand.root.quaternion.copy(qGrip);
        rHand.root.scale.setScalar(0.95);
        srcGroup.add(rHand.root);
        hands.push(rHand);
        primaryHandQuat = qGrip;
        primaryHandPos.copy(focus === 'rod1-to-rod2' ? p1 : p2);
        handIsGrip = true;
      } else {
        const showOn2 = focus === 'rod1-to-rod2' || focus === 'both';
        const showOn1 = focus === 'rod2-to-rod1' || focus === 'both';
        if (showOn2) {
          const qL2 = buildLeftHandQuaternion(i2Dir, b1At2);
          if (qL2) {
            const h2 = acquireTeachingHand('left-flat');
            h2.setTranslucent(params.handTranslucent);
            h2.setTeachingStep(params.handStep, 0);
            h2.root.quaternion.copy(qL2);
            h2.root.scale.setScalar(0.92);
            rod2Group.add(h2.root);
            hands.push(h2);
            primaryHandQuat = qL2;
            primaryHandPos.copy(p2);
          }
        }
        if (showOn1) {
          const qL1 = buildLeftHandQuaternion(i1Dir, b2At1);
          if (qL1) {
            const h1 = acquireTeachingHand('left-flat');
            h1.setTranslucent(params.handTranslucent);
            h1.setTeachingStep(params.handStep, 0);
            h1.root.quaternion.copy(qL1);
            h1.root.scale.setScalar(0.92);
            rod1Group.add(h1.root);
            hands.push(h1);
            if (!showOn2) {
              primaryHandQuat = qL1;
              primaryHandPos.copy(p1);
            }
          }
        }
      }
    }

    // Motion trend arrows
    if (params.showMotionTrend) {
      group.add(
        createMotionTrendIndicator(
          p2.clone().add(new THREE.Vector3(0, -1.35, 0)),
          f12,
          1.25,
          theme,
          mode === 'same' ? '相吸趋势' : '相斥趋势',
        ),
      );
      group.add(
        createMotionTrendIndicator(
          p1.clone().add(new THREE.Vector3(0, -1.35, 0)),
          f21,
          1.25,
          theme,
        ),
      );
    }

    const fpCam = computeFirstPersonCameraForHand(primaryHandPos, primaryHandQuat, handIsGrip);

    return {
      group,
      hands,
      readout: {
        ruleTitle:
          mode === 'same'
            ? '双杆相互作用 · 同向电流相吸'
            : '双杆相互作用 · 反向电流相斥',
        handName:
          params.handStep <= 2 && focus !== 'both'
            ? '右手（安培定则判源杆磁场）'
            : '左手（判另一杆所受安培力）',
        handColor: params.handStep <= 2 && focus !== 'both' ? 'right' : 'left',
        formula: '先右手判源杆磁场 B → 再左手判目标杆受力 F（同向相吸、反向相斥）',
        bText:
          focus === 'rod2-to-rod1'
            ? mode === 'same'
              ? '杆 2 在杆 1 处激发 B₂：垂直向外 (⊙)'
              : '杆 2 在杆 1 处激发 B₂：垂直向里 (×)'
            : '杆 1 在杆 2 处激发 B₁：垂直向里 (×)',
        ivLabel: '两杆电流',
        ivText: mode === 'same' ? 'I₁ 向上、I₂ 向上（同向）' : 'I₁ 向上、I₂ 向下（反向）',
        resultLabel: '受力与运动趋势',
        resultText:
          mode === 'same'
            ? '两杆相互吸引，彼此靠近！'
            : '两杆相互排斥，彼此远离！',
        tip: '教学技巧：先点「看杆 1 磁场 → 判杆 2 受力」单独看清杆 1 的同心圆磁感线穿过杆 2，再用左手判杆 2 受力，最后打开「运动趋势」看实时靠近/远离！',
      },
      cameras: {
        '2d': { position: { x: 0, y: 0, z: 9.2 }, target: { x: 0, y: 0, z: 0 } },
        '3d': { position: { x: 5.2, y: 4.3, z: 6.8 }, target: { x: 0, y: 0, z: 0 } },
        'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
      },
      updateDynamic: (t, step) => {
        if (params.showMotionTrend) {
          const u = 0.5 - 0.5 * Math.cos(t * 1.45);
          const delta = (mode === 'same' ? 0.52 : -0.52) * u;
          rod1Group.position.x = p1.x + delta;
          rod2Group.position.x = p2.x - delta;
        } else {
          rod1Group.position.copy(p1);
          rod2Group.position.copy(p2);
        }
        hands.forEach((h) => h.setTeachingStep(step, t));
      },
    };
  }

  // Crossed perpendicular wires (Rod 1 fixed +Y at z=-0.4, Rod 2 free initially +X at z=+0.45)
  // Exact 3D Biot-Savart & Lorentz/Ampere force evaluated dynamically at EVERY rotation angle θ ∈ [0, π/2]:
  //   Rod 2 current direction: I2(θ) = (cosθ, sinθ, 0)
  //   At signed distance s along Rod 2: pos = (s cosθ, s sinθ, z2)
  //   Radial vector from Rod 1 (0, y, z1): ρ = (s cosθ, 0, Δz), Δz = z2 - z1 > 0
  //   Exact B1(s, θ) ∝ I1 × ρ = (Δz, 0, -s cosθ)  [strictly tangent to Rod 1's circular field lines!]
  //   Exact F(s, θ)  = I2 × B1 = (-s sinθ cosθ, +s cos²θ, -Δz sinθ)
  //     - At θ = 0°:  F(+s) = (0, +s, 0) UP, F(-s) = (0, -s, 0) DOWN (pure CCW torque!)
  //     - At θ = 90°: B1 = (+Δz, 0, 0) RIGHT, F(±s) = (0, 0, -Δz) INTO PAGE (pure attraction toward Rod 1!)
  const sampleS = 1.25;
  const upY = new THREE.Vector3(0, 1, 0);

  // Reusable dynamic world-space vector holders (NOT rigidly parented to rod2Group!)
  const bRightHolder = new THREE.Group();
  const bLeftHolder = new THREE.Group();
  const fRightHolder = new THREE.Group();
  const fLeftHolder = new THREE.Group();
  group.add(bRightHolder, bLeftHolder, fRightHolder, fLeftHolder);

  bRightHolder.add(
    createThickArrow(new THREE.Vector3(), upY, 1.15, bColor, {
      shaftRadius: 0.044,
      label: 'B₁(切向)',
    }),
  );
  bLeftHolder.add(
    createThickArrow(new THREE.Vector3(), upY, 1.15, bColor, {
      shaftRadius: 0.044,
      label: 'B₁(切向)',
    }),
  );

  const showForceArrows = params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85);
  if (showForceArrows) {
    fRightHolder.add(
      createThickArrow(new THREE.Vector3(), upY, 1.4, fColor, {
        shaftRadius: 0.062,
        label: 'F₁',
      }),
    );
    fLeftHolder.add(
      createThickArrow(new THREE.Vector3(), upY, 1.4, fColor, {
        shaftRadius: 0.062,
        label: 'F₂',
      }),
    );
  }

  let crossedLeftHand: TeachingHand3D | null = null;
  if (params.showHand) {
    if (params.handStep <= 2) {
      const qGrip = buildRightHandGripQuaternion(i1Dir);
      const rHand = acquireTeachingHand('right-grip-wire');
      rHand.setTranslucent(params.handTranslucent);
      rHand.setTeachingStep(params.handStep, 0);
      rHand.root.quaternion.copy(qGrip);
      rHand.root.scale.setScalar(0.9);
      rod1Group.add(rHand.root);
      hands.push(rHand);
      primaryHandQuat = qGrip;
      primaryHandPos.copy(p1);
      handIsGrip = true;
    } else {
      crossedLeftHand = acquireTeachingHand('left-flat');
      crossedLeftHand.setTranslucent(params.handTranslucent);
      crossedLeftHand.setTeachingStep(params.handStep, 0);
      crossedLeftHand.root.scale.setScalar(0.84);
      group.add(crossedLeftHand.root);
      hands.push(crossedLeftHand);
    }
  }

  // Curved counter-clockwise motion trend arc showing rotation into same-direction alignment!
  if (params.showMotionTrend) {
    const arcPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 24; s++) {
      const a = (s / 24) * (Math.PI * 0.48);
      arcPts.push(new THREE.Vector3(Math.cos(a) * 1.65, Math.sin(a) * 1.65, p2.z));
    }
    const arcCurve = new THREE.CatmullRomCurve3(arcPts);
    const trendCol = theme === 'dark' ? COLORS.TREND_DARK : COLORS.TREND;
    group.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(arcCurve, 28, 0.032, 8, false),
        new THREE.MeshStandardMaterial({ color: trendCol, emissive: trendCol, emissiveIntensity: 0.25 }),
      ),
    );
    const tipCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: trendCol }),
    );
    tipCone.position.copy(arcPts[arcPts.length - 1]);
    tipCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0.1, 0).normalize());
    group.add(tipCone);
    const trendLbl = createTextSprite('逆时针转正 + 靠近吸引', {
      bg: 'rgba(124, 58, 237, 0.94)',
      scale: 0.34,
      fontSize: 32,
    });
    trendLbl.position.set(1.65, 1.55, p2.z);
    group.add(trendLbl);
  }

  // Exact physics evaluator for any rotation θ and rod separation Δz
  const applyCrossedPhysics = (theta: number, z2: number, step: 1 | 2 | 3 | 4, tSec: number) => {
    rod2Group.rotation.z = theta;
    rod2Group.position.set(0, 0, z2);

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const dz = Math.max(0.25, z2 - p1.z);
    const curI2 = new THREE.Vector3(cosT, sinT, 0).normalize();

    const posR = new THREE.Vector3(sampleS * cosT, sampleS * sinT, z2);
    const posL = new THREE.Vector3(-sampleS * cosT, -sampleS * sinT, z2);

    // Exact Biot-Savart B1 = I1 × ρ = (dz, 0, -x)
    const bR = new THREE.Vector3(dz, 0, -posR.x).normalize();
    const bL = new THREE.Vector3(dz, 0, -posL.x).normalize();

    // Exact Ampere Force F = I2 × B1
    const fR = new THREE.Vector3().crossVectors(curI2, bR);
    const fL = new THREE.Vector3().crossVectors(curI2, bL);

    bRightHolder.position.copy(posR);
    bRightHolder.quaternion.setFromUnitVectors(upY, bR);
    bLeftHolder.position.copy(posL);
    bLeftHolder.quaternion.setFromUnitVectors(upY, bL);

    if (showForceArrows) {
      fRightHolder.position.copy(posR);
      if (fR.lengthSq() > 1e-5) {
        fRightHolder.visible = true;
        fRightHolder.quaternion.setFromUnitVectors(upY, fR.clone().normalize());
      } else {
        fRightHolder.visible = false;
      }

      fLeftHolder.position.copy(posL);
      if (fL.lengthSq() > 1e-5) {
        fLeftHolder.visible = true;
        fLeftHolder.quaternion.setFromUnitVectors(upY, fL.clone().normalize());
      } else {
        fLeftHolder.visible = false;
      }
    }

    if (crossedLeftHand) {
      crossedLeftHand.root.position.copy(posR);
      const qL = buildLeftHandQuaternion(curI2, bR);
      if (qL) {
        crossedLeftHand.root.quaternion.copy(qL);
        primaryHandQuat.copy(qL);
        primaryHandPos.copy(posR);
      }
    }

    hands.forEach((h) => h.setTeachingStep(step, tSec));
  };

  // Initialize exact θ = 0° state immediately
  applyCrossedPhysics(0, p2.z, params.handStep, 0);
  const fpCam = computeFirstPersonCameraForHand(primaryHandPos, primaryHandQuat, handIsGrip);

  return {
    group,
    hands,
    readout: {
      ruleTitle: '双杆专题 · 垂直交叉导线（转动 + 吸引）',
      handName: params.handStep <= 2 ? '右手（看竖直杆 1 磁场）' : '左手（实时随转角判力）',
      handColor: params.handStep <= 2 ? 'right' : 'left',
      formula: 'B₁ 切于同心圆；初始右段向里(×)→向上，左段向外(⊙)→向下；转正后均指向杆 1 吸引',
      bText: '杆 1 激发同心圆磁场：右侧向里偏右、左侧向外偏右、正前方水平向右 (+X)',
      ivLabel: '自由水平杆 2',
      ivText: '初始电流 I₂ 向右 (+X)，可绕中心自由转动与平移',
      resultLabel: '受力与运动趋势',
      resultText: '初始受逆时针力偶矩转 90° 与杆 1 同向平行，同时出现向里 (-Z) 吸引力拉向杆 1！',
      tip: '注意观察动态过程：转角 θ 从 0°→90° 时，两段安培力从一上一下（纯力矩）逐渐偏转向里，转正后完全变为指向杆 1 的吸引力！',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0, z: 9.0 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 4.8, y: 3.6, z: 6.6 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic: (t, step) => {
      if (params.showMotionTrend) {
        const phase = (t * 0.36) % 1;
        const rotU = THREE.MathUtils.smoothstep(phase, 0.06, 0.68);
        const pullU = THREE.MathUtils.smoothstep(phase, 0.32, 0.88);
        const theta = (Math.PI / 2) * rotU;
        const z2 = p2.z - 0.35 * pullU;
        applyCrossedPhysics(theta, z2, step, t);
      } else {
        applyCrossedPhysics(0, p2.z, step, t);
      }
    },
  };
}

function buildRightThenLeftScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const bDir = sphericalToVec3(params.bDir);
  const vSign = params.currentReversed ? -1 : 1;
  const vDir = new THREE.Vector3(vSign, 0, 0);
  const bSafe = Math.abs(bDir.x) > 0.92 ? new THREE.Vector3(0, 0, -1) : bDir;

  // Step 1: Right-Hand Rule => Induced current I_ind = v x B
  const rDecomp = computeCrossDecomp(vDir, bSafe);
  const iInd = rDecomp.resultUnit.clone();
  // Step 2: Left-Hand Rule => Ampere force F_A = I_ind x B (always opposes v!)
  const lDecomp = computeCrossDecomp(iInd, bSafe);
  const fAmp = lDecomp.resultUnit.clone();

  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  if (params.showFieldLines) {
    group.add(createUniformFieldArrows(new THREE.Vector3(), bSafe, theme, { span: 4.4, length: 3.4, grid: 3 }));
  }
  if (params.showPaperPlane) {
    group.add(createPaperPlane(bSafe, theme, 6.2, params.showLabels));
  }

  // Parallel conducting rails along X, separated along ±iInd
  const railMat = new THREE.MeshStandardMaterial({ color: COLORS.RAIL, metalness: 0.65, roughness: 0.3 });
  for (const s of [-1.8, 1.8]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.2, 14), railMat);
    rail.rotation.z = Math.PI / 2;
    rail.position.copy(iInd).multiplyScalar(s);
    group.add(rail);
  }
  // Left end resistor block
  const resBar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 14), railMat);
  resBar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), iInd);
  resBar.position.set(-2.6, 0, 0);
  group.add(resBar);
  const resBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.85, 0.32),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 }),
  );
  resBox.position.set(-2.6, 0, 0);
  group.add(resBox);
  const rLabel = createTextSprite('R', { bg: 'rgba(217,119,6,0.92)', scale: 0.42 });
  rLabel.position.set(-3.1, 0, 0);
  group.add(rLabel);

  // Sliding rod assembly
  const slider = new THREE.Group();
  group.add(slider);
  slider.add(createCopperWire(new THREE.Vector3(), iInd, 3.8, 0.1));

  // Velocity arrow
  slider.add(
    createThickArrow(new THREE.Vector3(), vDir, 1.85, iColor, {
      shaftRadius: 0.058,
      label: '① v 运动方向',
    }),
  );

  // Induced current arrow along rod
  slider.add(
    createThickArrow(iInd.clone().multiplyScalar(-0.4), iInd, 2.1, 0x0ea5e9, {
      shaftRadius: 0.062,
      label: '② I 感应电流(右手)',
      labelBg: 'rgba(2, 132, 199, 0.94)',
    }),
  );

  // Ampere force opposing motion
  if (params.rtlPhase !== 'right') {
    slider.add(
      createThickArrow(new THREE.Vector3(), fAmp, 2.05, fColor, {
        shaftRadius: 0.072,
        headLength: 0.4,
        headRadius: 0.17,
        label: '③ F 安培力(左手阻碍)',
      }),
    );
  }

  let primaryHandQuat = new THREE.Quaternion();
  const primaryHandPos = new THREE.Vector3();

  if (params.showHand) {
    const rQuat = buildRightHandFlatQuaternion(vDir, bSafe);
    const lQuat = buildLeftHandQuaternion(iInd, bSafe);

    if ((params.rtlPhase === 'right' || params.rtlPhase === 'both') && rQuat) {
      const rHand = acquireTeachingHand('right-flat');
      rHand.setTranslucent(params.handTranslucent);
      rHand.setTeachingStep(params.handStep, 0);
      const pos = params.rtlPhase === 'both' ? iInd.clone().multiplyScalar(0.95) : new THREE.Vector3();
      rHand.root.position.copy(pos);
      rHand.root.quaternion.copy(rQuat);
      rHand.root.scale.setScalar(params.rtlPhase === 'both' ? 0.85 : 1.0);
      slider.add(rHand.root);
      hands.push(rHand);
      primaryHandQuat = rQuat;
      primaryHandPos.copy(pos);
    }

    if ((params.rtlPhase === 'left' || params.rtlPhase === 'both') && lQuat) {
      const lHand = acquireTeachingHand('left-flat');
      lHand.setTranslucent(params.handTranslucent);
      lHand.setTeachingStep(params.handStep, 0);
      const pos = params.rtlPhase === 'both' ? iInd.clone().multiplyScalar(-0.95) : new THREE.Vector3();
      lHand.root.position.copy(pos);
      lHand.root.quaternion.copy(lQuat);
      lHand.root.scale.setScalar(params.rtlPhase === 'both' ? 0.85 : 1.0);
      slider.add(lHand.root);
      hands.push(lHand);
      if (params.rtlPhase === 'left') {
        primaryHandQuat = lQuat;
        primaryHandPos.copy(pos);
      }
    }
  }

  const fpCam = computeFirstPersonCameraForHand(primaryHandPos, primaryHandQuat, false);

  return {
    group,
    hands,
    readout: {
      ruleTitle: '「先右后左」电磁感应联动',
      handName:
        params.rtlPhase === 'right'
          ? '第①步：右手判感应电流'
          : params.rtlPhase === 'left'
            ? '第②步：左手判阻碍安培力'
            : '双步同显：先右手 → 后左手',
      handColor: params.rtlPhase === 'right' ? 'right' : params.rtlPhase === 'left' ? 'left' : 'both',
      formula: 'E = BLv → I = BLv/R → F_A = B²L²v/R（恒阻碍相对运动）',
      bText: describeDirectionZh(bSafe),
      ivLabel: '切割速度 v → 感应电流 I',
      ivText: `${describeDirectionZh(vDir)} → ${describeDirectionZh(iInd)}`,
      resultLabel: '安培力 F_A',
      resultText: `${describeDirectionZh(fAmp)}（与 v 严格相反！）`,
      tip: '黄金口诀「先右后左」：因动生电用右手得 I，再因电受力用左手得 F，结果永远阻碍导体棒运动（楞次定律）！',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0.1, z: 9.4 }, target: { x: 0, y: 0.1, z: 0 } },
      '3d': { position: { x: 5.8, y: 4.2, z: 6.8 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic: (t, step) => {
      slider.position.x = Math.sin(t * 1.2) * 0.65;
      hands.forEach((h) => h.setTeachingStep(step, t));
    },
  };
}

function buildInclinedRailScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const alpha = params.inclineAngle * DEG2RAD;
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);

  // Ramp slopes down to the right (+X):
  const tDown = new THREE.Vector3(cosA, -sinA, 0).normalize();
  const nPerp = new THREE.Vector3(sinA, cosA, 0).normalize();
  const rodAxis = new THREE.Vector3(0, 0, params.currentReversed ? -1 : 1); // default ⊙ (+Z)

  // Determine B vector from preset or custom
  let bDir: THREE.Vector3;
  switch (params.inclinedFieldMode) {
    case 'vertical-up':
      bDir = new THREE.Vector3(0, 1, 0);
      break;
    case 'vertical-down':
      bDir = new THREE.Vector3(0, -1, 0);
      break;
    case 'perp-up':
      bDir = nPerp.clone();
      break;
    case 'perp-down':
      bDir = nPerp.clone().negate();
      break;
    case 'horizontal-right':
      bDir = new THREE.Vector3(1, 0, 0);
      break;
    default:
      bDir = sphericalToVec3(params.bDir);
      break;
  }

  const decomp = computeCrossDecomp(rodAxis, bDir);
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  // Build 3D inclined ramp prism
  const rampLen = 4.6;
  const rampW = 3.2;
  const rampPlate = new THREE.Mesh(
    new THREE.BoxGeometry(rampLen, 0.14, rampW),
    new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x334155 : 0xe2e8f0,
      transparent: true,
      opacity: 0.72,
      roughness: 0.7,
    }),
  );
  rampPlate.rotation.z = -alpha;
  rampPlate.position.copy(nPerp).multiplyScalar(-0.16);
  group.add(rampPlate);

  // Horizontal ground reference line beneath ramp
  const groundY = -rampLen * 0.5 * sinA - 0.18;
  const groundPlane = new THREE.Mesh(
    new THREE.BoxGeometry(rampLen * cosA + 1.4, 0.06, rampW + 0.6),
    new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x1e293b : 0xcbd5e1,
      transparent: true,
      opacity: 0.55,
    }),
  );
  groundPlane.position.set(0, groundY, 0);
  group.add(groundPlane);

  // Angle α marker at bottom-right vertex
  const vx = (rampLen / 2) * cosA;
  const vy = groundY + 0.04;
  const arcPts: THREE.Vector3[] = [];
  for (let s = 0; s <= 16; s++) {
    const a = Math.PI - (alpha * s) / 16;
    arcPts.push(new THREE.Vector3(vx + 0.9 * Math.cos(a), vy + 0.9 * Math.sin(a), rampW / 2 + 0.05));
  }
  group.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(arcPts),
      new THREE.LineBasicMaterial({ color: 0xd97706 }),
    ),
  );
  const angSprite = createTextSprite(`α = ${params.inclineAngle}°`, {
    bg: 'rgba(217,119,6,0.92)',
    scale: 0.42,
    fontSize: 34,
  });
  angSprite.position.set(vx - 1.15, vy + 0.35, rampW / 2 + 0.08);
  group.add(angSprite);

  // Two parallel rails on slope
  const railMat = new THREE.MeshStandardMaterial({ color: COLORS.RAIL, metalness: 0.65, roughness: 0.3 });
  for (const zOff of [-1.25, 1.25]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, rampLen, 14), railMat);
    rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tDown);
    rail.position.set(0, 0, zOff).addScaledVector(nPerp, -0.04);
    group.add(rail);
  }

  // Conducting copper rod across rails at origin
  const rodCenter = nPerp.clone().multiplyScalar(0.08);
  group.add(createCopperWire(rodCenter, rodAxis, 3.0, 0.11));

  // Clear ⊙ or × badge on front end of rod (visible in 2D side-view!)
  const rodFrontBadge = createTextSprite(
    params.currentReversed ? '× 电流向里' : '⊙ 电流向外',
    { bg: 'rgba(22, 163, 74, 0.94)', scale: 0.44, fontSize: 34 },
  );
  rodFrontBadge.position.set(rodCenter.x, rodCenter.y + 0.42, 1.65);
  group.add(rodFrontBadge);

  // Current arrow along rod
  group.add(
    createThickArrow(rodCenter.clone().addScaledVector(rodAxis, -0.4), rodAxis, 1.9, COLORS.I, {
      shaftRadius: 0.055,
      label: 'I',
    }),
  );

  // Magnetic field arrows
  if (params.showFieldLines) {
    group.add(createUniformFieldArrows(rodCenter, bDir, theme, { span: 3.6, length: 3.6, grid: 3, opacity: 0.45 }));
  }

  // Gravity mg & Normal force N
  group.add(
    createThickArrow(rodCenter, new THREE.Vector3(0, -1, 0), 1.65, COLORS.GRAVITY, {
      shaftRadius: 0.052,
      label: 'mg 重力',
      labelBg: 'rgba(71, 85, 105, 0.92)',
    }),
  );
  group.add(
    createThickArrow(rodCenter, nPerp, 1.5, COLORS.NORMAL, {
      shaftRadius: 0.05,
      label: 'N 支持力',
      labelBg: 'rgba(217, 119, 6, 0.92)',
    }),
  );

  // Ampere force F_A
  if (params.showDecomposition) {
    group.add(
      createDecompositionOverlay(
        rodCenter,
        rodAxis,
        bDir,
        decomp.bPerp,
        decomp.bParallel,
        decomp.angleDeg,
        theme,
        params.handStep === 1,
      ),
    );
  }

  let handQuat: THREE.Quaternion | null = null;
  if (!decomp.isParallel) {
    if (params.handStep >= 4 && (!params.showHand || params.wristRoll >= 85)) {
      group.add(
        createThickArrow(rodCenter, decomp.resultUnit, 2.0, fColor, {
          shaftRadius: 0.072,
          headLength: 0.4,
          headRadius: 0.17,
          label: 'F 安培力',
        }),
      );
    }
    handQuat = buildLeftHandQuaternion(rodAxis, bDir);
    if (params.showHand && handQuat) {
      const hand = acquireTeachingHand('left-flat');
      hand.setTranslucent(params.handTranslucent);
      hand.setTeachingStep(params.handStep, 0);
      hand.root.position.copy(rodCenter);
      hand.root.quaternion.copy(handQuat);
      hand.root.scale.setScalar(0.98);
      group.add(hand.root);
      hands.push(hand);
    }
  }

  const fpCam = handQuat
    ? computeFirstPersonCameraForHand(rodCenter, handQuat, false)
    : { position: new THREE.Vector3(0, 1.5, 5.5), target: rodCenter };

  // Idealized Motion Trend on Inclined Rail (net tangential force along slope!)
  let updateDynamic: ((t: number, handStep: 1 | 2 | 3 | 4) => void) | undefined;
  if (params.showMotionTrend && !decomp.isParallel) {
    // Compare normalized gravity down-slope (mg*sinα) vs Ampere force component along slope
    const fAlongDown = decomp.resultUnit.dot(tDown) * 1.15;
    const gAlongDown = sinA * 1.0;
    const netDown = gAlongDown + fAlongDown;
    const trendDir = Math.abs(netDown) < 0.08 ? null : netDown > 0 ? tDown : tDown.clone().negate();

    if (trendDir) {
      group.add(
        createMotionTrendIndicator(
          rodCenter.clone().addScaledVector(nPerp, 0.42),
          trendDir,
          1.45,
          theme,
          netDown > 0 ? '运动趋势：沿斜面向下' : '运动趋势：沿斜面向上',
        ),
      );
      const ghostRod = createCopperWire(rodCenter, rodAxis, 2.9, 0.095);
      const trendCol = theme === 'dark' ? COLORS.TREND_DARK : COLORS.TREND;
      ghostRod.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
          obj.material = obj.material.clone();
          obj.material.color.setHex(trendCol);
          obj.material.transparent = true;
          obj.material.opacity = 0.55;
        }
      });
      group.add(ghostRod);
      updateDynamic = (t, step) => {
        const u = ((t * 0.5) % 1) ** 2;
        ghostRod.position.copy(trendDir).multiplyScalar(1.35 * u);
        hands.forEach((h) => h.setTeachingStep(step, t));
      };
    } else {
      const eqBadge = createTextSprite('运动趋势：沿斜面受力平衡（静止）', {
        bg: 'rgba(124, 58, 237, 0.94)',
        scale: 0.42,
      });
      eqBadge.position.copy(rodCenter).addScaledVector(nPerp, 0.85);
      group.add(eqBadge);
    }
  }

  return {
    group,
    hands,
    readout: {
      ruleTitle: '斜面导轨安培力（3D ↔ 2D 侧视）',
      handName: '左手（展掌）',
      handColor: 'left',
      formula: '关键：安培力永远垂直于 B 与 I 构成的平面（不一定沿斜面！）',
      bText: describeDirectionZh(bDir),
      ivLabel: '滑杆电流 I',
      ivText: params.currentReversed ? '垂直侧视图向里 (× -Z)' : '垂直侧视图向外 (⊙ +Z)',
      resultLabel: '安培力 F',
      resultText: decomp.isParallel ? 'F = 0' : describeDirectionZh(decomp.resultUnit),
      tip: '点击上方「2D 习题正视」可一键切到试卷标准侧视图，立刻看清 B 竖直向上时 F 是水平方向而非沿斜面！',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0.1, z: 8.8 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 5.6, y: 3.9, z: 6.4 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic,
  };
}

function buildCircularMotionScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const bDir = sphericalToVec3(params.bDir);
  const chargeSign = params.chargeSign;
  const R = THREE.MathUtils.clamp(1.65 * (params.particleSpeed / Math.max(0.4, params.fieldStrength)), 0.85, 2.4);

  const { t1, t2 } = makePerpBasis(bDir); // t1 x t2 = bDir
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  if (params.showFieldLines) {
    group.add(createUniformFieldArrows(new THREE.Vector3(), bDir, theme, { span: 4.6, length: 3.6, grid: 3, opacity: 0.42 }));
  }
  if (params.showPaperPlane) {
    group.add(createPaperPlane(bDir, theme, 6.2, params.showLabels));
  }

  // Orbit circle ring
  const orbitPts: THREE.Vector3[] = [];
  for (let s = 0; s <= 64; s++) {
    const phi = (s / 64) * Math.PI * 2;
    orbitPts.push(
      new THREE.Vector3()
        .addScaledVector(t1, Math.cos(phi) * R)
        .addScaledVector(t2, Math.sin(phi) * R),
    );
  }
  const orbitCurve = new THREE.CatmullRomCurve3(orbitPts, true);
  const orbitTube = new THREE.Mesh(
    new THREE.TubeGeometry(orbitCurve, 72, 0.036, 8, true),
    new THREE.MeshStandardMaterial({
      color: chargeSign > 0 ? 0xfb7185 : 0x60a5fa,
      emissive: chargeSign > 0 ? 0x9f1239 : 0x1d4ed8,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.8,
    }),
  );
  group.add(orbitTube);

  // Orbit center marker O
  const centerDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b }),
  );
  group.add(centerDot);
  const oLabel = createTextSprite('圆心 O', { bg: 'rgba(217,119,6,0.88)', scale: 0.4 });
  oLabel.position.set(0, -0.35, 0);
  group.add(oLabel);

  // Dynamic moving particle rig (particle + v arrow + f arrow + rotating 3D Left Hand!)
  const rig = new THREE.Group();
  group.add(rig);

  const particleMesh = createChargeSphere(new THREE.Vector3(), chargeSign, 0.23);
  rig.add(particleMesh);

  // Local rig vectors will be updated cleanly in updateDynamic(t)
  const vArrowHolder = new THREE.Group();
  const fArrowHolder = new THREE.Group();
  const radiusLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(R, 0, 0),
  ]);
  const radiusLine = new THREE.Line(
    radiusLineGeo,
    new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 0.14, gapSize: 0.1 }),
  );
  group.add(radiusLine);

  // Pre-build reusable arrows oriented along +Y in their holder so we just rotate quaternion each frame!
  const vArrow = createThickArrow(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 1.45, iColor, {
    shaftRadius: 0.052,
    label: 'v 切向速度',
  });
  vArrowHolder.add(vArrow);
  rig.add(vArrowHolder);

  const fArrow = createThickArrow(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 1.5, fColor, {
    shaftRadius: 0.062,
    label: 'f 洛伦兹力(向心)',
  });
  fArrowHolder.add(fArrow);
  rig.add(fArrowHolder);

  let handObj: TeachingHand3D | null = null;
  if (params.showHand) {
    handObj = acquireTeachingHand('left-flat');
    handObj.setTranslucent(params.handTranslucent);
    handObj.setTeachingStep(params.handStep, 0);
    handObj.root.scale.setScalar(0.88);
    rig.add(handObj.root);
    hands.push(handObj);
  }

  // Exact physics: omega sign = -chargeSign so q*(v x B) ALWAYS points inward (-rHat)!
  const omega = -chargeSign * (1.15 * params.fieldStrength);
  const upY = new THREE.Vector3(0, 1, 0);

  const applyOrbitAtTime = (t: number, step: 1 | 2 | 3 | 4) => {
    const phi = t * omega;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);

    const rHat = new THREE.Vector3()
      .addScaledVector(t1, cosP)
      .addScaledVector(t2, sinP)
      .normalize();
    const pos = rHat.clone().multiplyScalar(R);
    const vHat = new THREE.Vector3()
      .addScaledVector(t1, -sinP * Math.sign(omega))
      .addScaledVector(t2, cosP * Math.sign(omega))
      .normalize();
    const fHat = rHat.clone().negate(); // strictly centripetal!

    rig.position.copy(pos);
    vArrowHolder.quaternion.setFromUnitVectors(upY, vHat);
    fArrowHolder.quaternion.setFromUnitVectors(upY, fHat);
    fArrowHolder.visible = !params.showHand || step >= 4;

    // Update dashed radius line
    const attr = radiusLineGeo.attributes.position as THREE.BufferAttribute;
    attr.setXYZ(0, 0, 0, 0);
    attr.setXYZ(1, pos.x, pos.y, pos.z);
    attr.needsUpdate = true;
    radiusLine.computeLineDistances();

    if (handObj) {
      const iEff = vHat.clone().multiplyScalar(chargeSign);
      const q = buildLeftHandQuaternion(iEff, bDir);
      if (q) handObj.root.quaternion.copy(q);
      handObj.setTeachingStep(step, t);
    }
  };

  applyOrbitAtTime(0, params.handStep);

  // Compute initial first-person cam at t=0
  const initV = t2.clone().multiplyScalar(Math.sign(omega));
  const initQuat = buildLeftHandQuaternion(initV.multiplyScalar(chargeSign), bDir);
  const fpCam = initQuat
    ? computeFirstPersonCameraForHand(t1.clone().multiplyScalar(R), initQuat, false)
    : { position: new THREE.Vector3(0, -2.5, 5.5), target: new THREE.Vector3() };

  const spinText =
    Math.abs(bDir.z) > 0.7
      ? (bDir.z < 0) === (chargeSign > 0)
        ? '正视图逆时针圆周运动'
        : '正视图顺时针圆周运动'
      : '垂直于 B 平面匀速圆周运动';

  return {
    group,
    hands,
    readout: {
      ruleTitle: '带电粒子匀强磁场圆周运动',
      handName: '左手（随粒子实时旋转）',
      handColor: 'left',
      formula: `r = mv / (|q|B) ≈ ${R.toFixed(2)} （速度越大/磁场越弱，半径越大）`,
      bText: describeDirectionZh(bDir),
      ivLabel: '粒子电性',
      ivText: chargeSign > 0 ? '正电荷 (+q)' : '负电荷 (-q，四指指向 -v)',
      resultLabel: '轨迹与向心力',
      resultText: spinText,
      tip: '洛伦兹力永远垂直于速度 v，不做功、只改变速度方向，3D 左手随粒子转动时大拇指始终指向圆心 O！',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0, z: 9.2 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 5.6, y: 4.2, z: 6.8 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic: applyOrbitAtTime,
  };
}

function buildHallEffectScene(params: SceneParams, theme: ThemeMode): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const isHall = params.hallSubMode === 'hall';
  const chargeSign = params.chargeSign;
  const bDir = new THREE.Vector3(0, 0, params.currentReversed ? 1 : -1); // default × (-Z)
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  const slabL = 4.6;
  const slabH = 1.9;
  const slabD = 1.1;

  // Transparent conductor / selector chamber
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(slabL, slabH, slabD),
    new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x334155 : 0xe2e8f0,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
  );
  group.add(slab);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(slabL, slabH, slabD)),
    new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.6 }),
  );
  group.add(edges);

  // Uniform B field through slab
  if (params.showFieldLines) {
    group.add(createUniformFieldArrows(new THREE.Vector3(), bDir, theme, { span: 3.4, length: 3.2, grid: 3, opacity: 0.42 }));
  }

  // Calculate carrier velocity & Lorentz force
  // Hall Effect: Conventional current I is always +X (Right).
  // So +q carriers drift +X, while -q electrons drift -X!
  // In Velocity Selector: Beam always enters from left (+X)!
  const vDir = isHall ? new THREE.Vector3(chargeSign, 0, 0) : new THREE.Vector3(1, 0, 0);
  const iEff = vDir.clone().multiplyScalar(chargeSign);
  const fMagDir = new THREE.Vector3().crossVectors(iEff, bDir).normalize(); // +Y or -Y

  // Top & Bottom metallic electrode plates
  const topY = slabH / 2 + 0.06;
  const botY = -slabH / 2 - 0.06;
  // In Hall: accumulated charge on the side of fMagDir has sign `chargeSign`!
  // In Velocity Selector: fixed top plate = '+', bottom plate = '-' (E points -Y)
  const topIsPositive = isHall
    ? (fMagDir.y > 0 ? chargeSign > 0 : chargeSign < 0)
    : true;

  const topPlate = new THREE.Mesh(
    new THREE.BoxGeometry(slabL, 0.12, slabD + 0.08),
    new THREE.MeshStandardMaterial({
      color: topIsPositive ? 0xef4444 : 0x2563eb,
      roughness: 0.35,
      metalness: 0.3,
    }),
  );
  topPlate.position.y = topY;
  const botPlate = new THREE.Mesh(
    new THREE.BoxGeometry(slabL, 0.12, slabD + 0.08),
    new THREE.MeshStandardMaterial({
      color: topIsPositive ? 0x2563eb : 0xef4444,
      roughness: 0.35,
      metalness: 0.3,
    }),
  );
  botPlate.position.y = botY;
  group.add(topPlate, botPlate);

  // Plate polarity & potential badges
  const topBadge = createTextSprite(
    isHall
      ? topIsPositive
        ? '上表面：聚正电 (φ高 +)'
        : '上表面：聚负电 (φ低 -)'
      : '正极板 (+)',
    { bg: topIsPositive ? 'rgba(220,38,38,0.94)' : 'rgba(37,99,235,0.94)', scale: 0.48, fontSize: 34 },
  );
  topBadge.position.set(0, topY + 0.48, 0);
  const botBadge = createTextSprite(
    isHall
      ? topIsPositive
        ? '下表面：显负电 (φ低 -)'
        : '下表面：显正电 (φ高 +)'
      : '负极板 (-)',
    { bg: topIsPositive ? 'rgba(37,99,235,0.94)' : 'rgba(220,38,38,0.94)', scale: 0.48, fontSize: 34 },
  );
  botBadge.position.set(0, botY - 0.48, 0);
  group.add(topBadge, botBadge);

  // Equilibrium Electric Field E arrows (always from + plate to - plate!)
  const eDir = new THREE.Vector3(0, topIsPositive ? -1 : 1, 0);
  for (const xPos of [-1.5, 1.5]) {
    group.add(
      createThickArrow(new THREE.Vector3(xPos, -eDir.y * 0.65, 0), eDir, 1.3, COLORS.E, {
        shaftRadius: 0.036,
        headLength: 0.22,
        headRadius: 0.09,
        opacity: 0.72,
        label: xPos > 0 ? 'E 电场' : undefined,
        labelBg: 'rgba(147, 51, 234, 0.9)',
      }),
    );
  }

  // Conventional current arrow for Hall mode
  if (isHall) {
    group.add(
      createThickArrow(new THREE.Vector3(-2.8, 0, slabD / 2 + 0.2), new THREE.Vector3(1, 0, 0), 1.35, iColor, {
        shaftRadius: 0.055,
        label: 'I 宏观电流 →',
      }),
    );
  }

  // Central reference carrier + v, f_B, F_E arrows
  const center = new THREE.Vector3(0, 0, 0);
  group.add(createChargeSphere(center, chargeSign, 0.2));
  group.add(
    createThickArrow(center, vDir, 1.45, iColor, {
      shaftRadius: 0.05,
      label: chargeSign > 0 ? 'v (+q)' : 'v (电子 -q)',
    }),
  );

  // Lorentz force and Electric force on central carrier
  const fElecDir = eDir.clone().multiplyScalar(chargeSign);
  const vRatio = isHall ? 1.0 : params.particleSpeed / Math.max(0.4, params.fieldStrength);
  const fMagLen = 1.25 * (isHall ? 1.0 : vRatio);
  const fElecLen = 1.25;

  if (!params.showHand || params.handStep >= 4) {
    group.add(
      createThickArrow(center, fMagDir, fMagLen, fColor, {
        shaftRadius: 0.06,
        label: 'f 洛伦兹力',
      }),
    );
    group.add(
      createThickArrow(center, fElecDir, fElecLen, COLORS.E, {
        shaftRadius: 0.05,
        label: 'F_E 电场力',
        labelBg: 'rgba(147, 51, 234, 0.92)',
      }),
    );
  }

  // Animated stream of carriers showing deflection!
  const carriers: THREE.Mesh[] = [];
  const carrierGeo = new THREE.SphereGeometry(0.11, 14, 12);
  const carrierMat = new THREE.MeshStandardMaterial({
    color: chargeSign > 0 ? COLORS.POS_Q : COLORS.NEG_Q,
    emissive: chargeSign > 0 ? 0x991b1b : 0x1e3a8a,
    emissiveIntensity: 0.35,
  });
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(carrierGeo, carrierMat);
    group.add(m);
    carriers.push(m);
  }

  // Attach 3D Left Hand at central carrier
  const handQuat = buildLeftHandQuaternion(iEff, bDir);
  if (params.showHand && handQuat) {
    const hand = acquireTeachingHand('left-flat');
    hand.setTranslucent(params.handTranslucent);
    hand.setTeachingStep(params.handStep, 0);
    hand.root.position.copy(center);
    hand.root.quaternion.copy(handQuat);
    hand.root.scale.setScalar(0.9);
    group.add(hand.root);
    hands.push(hand);
  }

  const fpCam = handQuat
    ? computeFirstPersonCameraForHand(center, handQuat, false)
    : { position: new THREE.Vector3(0, -2.5, 5.5), target: center };

  // Compute deflection curve factor for animated particles
  const netYAccel = isHall
    ? fMagDir.y * 0.42 // gentle curve toward accumulation plate
    : (fMagDir.y * vRatio + fElecDir.y) * 0.7;

  const updateDynamic = (t: number, step: 1 | 2 | 3 | 4) => {
    for (let i = 0; i < carriers.length; i++) {
      const u = ((t * 0.42 + i / carriers.length) % 1 + 1) % 1; // 0..1 along flow
      const x = vDir.x > 0 ? -slabL * 0.46 + u * slabL * 0.92 : slabL * 0.46 - u * slabL * 0.92;
      const y = THREE.MathUtils.clamp(netYAccel * u * u * 1.4, -slabH * 0.42, slabH * 0.42);
      const z = ((i % 3) - 1) * 0.24;
      carriers[i].position.set(x, y, z);
    }
    hands.forEach((h) => h.setTeachingStep(step, t));
  };
  updateDynamic(0, params.handStep);

  const isBalanced = !isHall && Math.abs(vRatio - 1.0) < 0.08 && fMagDir.y * fElecDir.y < 0;

  return {
    group,
    hands,
    readout: {
      ruleTitle: isHall ? '霍尔效应 3D 导体板' : '速度选择器（正交电磁场）',
      handName: '左手（判载流子偏转）',
      handColor: 'left',
      formula: isHall
        ? '稳定时 qvB = qU/d ⇒ U_H = Bvd'
        : isBalanced
          ? 'qvB = qE ⇒ v = E/B（匀速直线通过！）'
          : `当前 v / (E/B) = ${vRatio.toFixed(2)}（受力不平衡发生偏转）`,
      bText: describeDirectionZh(bDir),
      ivLabel: isHall ? '载流子电性与漂移' : '入射粒子',
      ivText:
        chargeSign > 0
          ? isHall
            ? '正电荷载流子（向右漂移）'
            : '正电荷 (+q 向右入射)'
          : isHall
            ? '金属自由电子（向左漂移，等效电流向右）'
            : '负电荷 (-q 向右入射)',
      resultLabel: isHall ? '电势高低结论' : '运动状态',
      resultText: isHall
        ? topIsPositive
          ? '上表面电势高 (φ上 > φ下)'
          : '下表面电势高 (φ下 > φ上)'
        : isBalanced
          ? '合力为零，直线匀速飞出'
          : netYAccel > 0
            ? '向上偏转'
            : '向下偏转',
      tip: isHall
        ? '高考必考坑：金属导体靠自由电子导电，电流向右但电子向左！左手四指仍向右，电子向上聚积 → 上板电势反而更低！'
        : '速度选择器只挑速度大小 v = E/B，与粒子的正负电性及质量无关（但反向入射则不能平衡）！',
    },
    cameras: {
      '2d': { position: { x: 0, y: 0, z: 7.4 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 4.5, y: 2.8, z: 5.8 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic,
  };
}

function buildSandboxScene(
  objects: SandboxObject[],
  selectedId: string | null,
  params: SceneParams,
  theme: ThemeMode,
): BuiltSceneResult {
  const group = new THREE.Group();
  const hands: TeachingHand3D[] = [];
  const bColor = theme === 'dark' ? COLORS.B_DARK : COLORS.B;
  const iColor = theme === 'dark' ? COLORS.I_DARK : COLORS.I;
  const fColor = theme === 'dark' ? COLORS.F_DARK : COLORS.F;

  let selectedObj = objects.find((o) => o.id === selectedId) ?? objects[0] ?? null;
  let handQuat: THREE.Quaternion | null = null;
  let handPos = new THREE.Vector3();
  let handIsGrip = false;

  // Support isolating a single magnetic field source (e.g., view ONLY Wire 1's field!)
  const focusId =
    params.sandboxFieldFocusId && objects.some((o) => o.id === params.sandboxFieldFocusId)
      ? params.sandboxFieldFocusId
      : null;
  const activeFieldSources = focusId ? objects.filter((o) => o.id === focusId) : objects;

  const animatedGhosts: {
    mesh: THREE.Object3D;
    basePos: THREE.Vector3;
    baseQuat: THREE.Quaternion;
    transDir: THREE.Vector3;
    transDist: number;
    rotAxis: THREE.Vector3 | null;
    rotAngle: number;
  }[] = [];
  const animatedTracers: { mesh: THREE.Object3D; curve: THREE.CatmullRomCurve3 }[] = [];
  const trendCol = theme === 'dark' ? COLORS.TREND_DARK : COLORS.TREND;

  const makeTrendGhostMaterial = (rootObj: THREE.Object3D, opacity = 0.48) => {
    rootObj.traverse((m) => {
      if (m instanceof THREE.Mesh && m.material instanceof THREE.MeshStandardMaterial) {
        m.material = m.material.clone();
        m.material.color.setHex(trendCol);
        m.material.emissive.setHex(trendCol);
        m.material.emissiveIntensity = 0.25;
        m.material.transparent = true;
        m.material.opacity = opacity;
      }
    });
  };

  // Render every object in sandbox
  for (const obj of objects) {
    const pos = new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z);
    const dir = sphericalToVec3(obj.direction);
    const effDir = dir.clone().multiplyScalar(obj.chargeSign);
    const isSel = selectedObj?.id === obj.id;
    const isFocusedSource = focusId === obj.id;
    const showThisFieldLines = params.showFieldLines && (!focusId || isFocusedSource);
    const node = new THREE.Group();
    node.userData.sandboxId = obj.id;

    if (obj.kind === 'uniform-field') {
      if (showThisFieldLines) {
        node.add(
          createUniformFieldArrows(pos, dir, theme, {
            span: obj.size * 1.3,
            length: obj.size * 1.3,
            grid: 3,
            opacity: isSel || isFocusedSource ? 0.65 : 0.42,
            showBoundingBox: true,
          }),
        );
      } else if (isSel) {
        // Subtle wireframe bounding box so user can still locate a hidden-lines uniform field region
        const boxGeo = new THREE.BoxGeometry(obj.size * 1.3 + 0.6, obj.size * 1.3 + 0.6, obj.size * 1.3 + 0.6);
        const wireBox = new THREE.LineSegments(
          new THREE.EdgesGeometry(boxGeo),
          new THREE.LineBasicMaterial({ color: bColor, transparent: true, opacity: 0.28 }),
        );
        wireBox.position.copy(pos);
        node.add(wireBox);
      }
      // Pickable center handle
      const pick = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        new THREE.MeshStandardMaterial({
          color: bColor,
          transparent: true,
          opacity: isSel ? 0.9 : 0.4,
        }),
      );
      pick.position.copy(pos);
      node.add(pick);
    } else if (obj.kind === 'wire') {
      const isInf = Boolean(obj.infinite);
      const wireLen = isInf ? 5.8 : obj.size * 2.4;
      if (isInf) {
        // Infinite straight wire visual: full-span copper rod (no end-caps) + dashed ∞ extensions
        const infCyl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.088, 0.088, wireLen, 20),
          new THREE.MeshStandardMaterial({ color: COLORS.WIRE, metalness: 0.55, roughness: 0.32 }),
        );
        infCyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        infCyl.position.copy(pos);
        node.add(infCyl);
        for (const s of [-1, 1]) {
          const pStart = pos.clone().addScaledVector(dir, s * (wireLen / 2));
          const pEnd = pos.clone().addScaledVector(dir, s * (wireLen / 2 + 1.4));
          node.add(createDashedSegment(pStart, pEnd, COLORS.WIRE, 0.16, 0.12));
        }
      } else {
        node.add(createCopperWire(pos, dir, wireLen, 0.095));
      }
      node.add(
        createThickArrow(pos.clone().addScaledVector(effDir, -0.5), effDir, 1.45, iColor, {
          shaftRadius: 0.05,
          label: isInf ? `${obj.name} (∞)` : obj.name,
        }),
      );
      // Rich multi-radius 3D concentric magnetic field lines (wide enough to sweep across neighboring rods!)
      if (showThisFieldLines) {
        node.add(
          createWireFieldLines3D(pos, effDir, {
            radii: isFocusedSource ? [0.85, 1.75, 2.75] : [0.75, 1.55],
            axialOffsets: isInf
              ? isFocusedSource
                ? [-1.8, -0.6, 0.6, 1.8]
                : [-1.4, 0, 1.4]
              : isFocusedSource
                ? [-1.0, 0, 1.0]
                : [-0.7, 0.7],
            color: bColor,
            opacity: isFocusedSource ? 0.78 : 0.42,
            tubeRadius: isFocusedSource ? 0.024 : 0.017,
          }),
        );
      }

      // Infinite wire model: uniform center force, torque ignored!
      // Finite wire model: 3-point sampling for BOTH translational force AND rotational torque!
      const sOff = wireLen * 0.34;
      const pPlus = pos.clone().addScaledVector(effDir, sOff);
      const pMinus = pos.clone().addScaledVector(effDir, -sOff);
      const b0 = computeSandboxBField(pos, activeFieldSources, obj.id);
      const f0 = new THREE.Vector3().crossVectors(effDir, b0).multiplyScalar(obj.magnitude);

      let fNet = f0.clone();
      let fPlus = f0.clone();
      let fMinus = f0.clone();
      const torque = new THREE.Vector3();

      if (!isInf) {
        const bPlus = computeSandboxBField(pPlus, activeFieldSources, obj.id);
        const bMinus = computeSandboxBField(pMinus, activeFieldSources, obj.id);
        fPlus = new THREE.Vector3().crossVectors(effDir, bPlus).multiplyScalar(obj.magnitude);
        fMinus = new THREE.Vector3().crossVectors(effDir, bMinus).multiplyScalar(obj.magnitude);
        fNet = f0.clone().add(fPlus).add(fMinus).divideScalar(3);
        const rPlus = effDir.clone().multiplyScalar(sOff);
        const rMinus = effDir.clone().multiplyScalar(-sOff);
        torque
          .crossVectors(rPlus, fPlus)
          .add(new THREE.Vector3().crossVectors(rMinus, fMinus));
      }

      const hasTorque = !isInf && torque.length() > 0.09;
      const hasNetForce = fNet.length() > 0.04;

      if (b0.length() > 0.04) {
        node.add(
          createThickArrow(pos, b0, THREE.MathUtils.clamp(b0.length() * 1.1, 0.6, 1.5), bColor, {
            shaftRadius: 0.036,
            opacity: 0.82,
            label: isSel || focusId ? (focusId ? 'B源' : 'B合') : undefined,
          }),
        );
      }

      if (hasTorque) {
        // Show distinct endpoint forces when rod experiences a rotational couple (e.g., crossed wires!)
        if (fPlus.length() > 0.04) {
          node.add(
            createThickArrow(pPlus, fPlus, THREE.MathUtils.clamp(fPlus.length() * 1.0, 0.65, 1.65), fColor, {
              shaftRadius: 0.056,
              label: isSel ? 'F端1' : undefined,
            }),
          );
        }
        if (fMinus.length() > 0.04) {
          node.add(
            createThickArrow(pMinus, fMinus, THREE.MathUtils.clamp(fMinus.length() * 1.0, 0.65, 1.65), fColor, {
              shaftRadius: 0.056,
              label: isSel ? 'F端2' : undefined,
            }),
          );
        }
      } else if (hasNetForce) {
        node.add(
          createThickArrow(pos, fNet, THREE.MathUtils.clamp(fNet.length() * 1.0, 0.7, 2.0), fColor, {
            shaftRadius: 0.065,
            label: 'F安',
          }),
        );
      }

      // Full Idealized Motion Trend for Wire: BOTH rotation (torque) AND translation (net force)!
      if (params.showMotionTrend && (hasNetForce || hasTorque)) {
        const transDir = hasNetForce ? fNet.clone().normalize() : new THREE.Vector3();
        const rotAxis = hasTorque ? torque.clone().normalize() : null;

        if (hasNetForce && !hasTorque) {
          node.add(
            createMotionTrendIndicator(
              pos.clone().addScaledVector(effDir, -1.05),
              transDir,
              1.2,
              theme,
              isSel ? '平动趋势' : undefined,
            ),
          );
        } else if (hasTorque && rotAxis) {
          // Draw curved violet torque arc around the rod's rotation axis!
          const arcPts: THREE.Vector3[] = [];
          const arcR = Math.min(1.45, wireLen * 0.36);
          for (let k = 0; k <= 18; k++) {
            const ang = (k / 18) * (Math.PI * 0.42);
            const pt = effDir.clone().multiplyScalar(arcR).applyAxisAngle(rotAxis, ang).add(pos);
            arcPts.push(pt);
          }
          group.add(
            new THREE.Mesh(
              new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 24, 0.028, 8, false),
              new THREE.MeshStandardMaterial({ color: trendCol, emissive: trendCol, emissiveIntensity: 0.25 }),
            ),
          );
          if (isSel) {
            const lbl = createTextSprite(hasNetForce ? '转动 + 平动趋势' : '转动趋势', {
              bg: 'rgba(124, 58, 237, 0.94)',
              scale: 0.36,
              fontSize: 32,
            });
            lbl.position.copy(arcPts[arcPts.length - 1]).add(new THREE.Vector3(0, 0.32, 0));
            group.add(lbl);
          }
        }

        const ghost = createCopperWire(new THREE.Vector3(), dir, wireLen * 0.94, 0.082);
        makeTrendGhostMaterial(ghost, 0.48);
        ghost.position.copy(pos);
        group.add(ghost);
        animatedGhosts.push({
          mesh: ghost,
          basePos: pos.clone(),
          baseQuat: new THREE.Quaternion(),
          transDir,
          transDist: hasNetForce ? 0.65 : 0,
          rotAxis,
          rotAngle: hasTorque ? Math.PI * 0.44 : 0,
        });
      }
    } else if (obj.kind === 'loop' || obj.kind === 'solenoid') {
      const isLoop = obj.kind === 'loop';
      const R = isLoop ? obj.size * 0.9 : obj.size * 0.58;
      const len = obj.size * 2.1;

      const buildCoilMesh = (centerPos: THREE.Vector3) => {
        const g = new THREE.Group();
        if (isLoop) {
          const torus = new THREE.Mesh(
            new THREE.TorusGeometry(R, 0.08, 16, 48),
            new THREE.MeshStandardMaterial({ color: COLORS.WIRE, metalness: 0.55, roughness: 0.3 }),
          );
          torus.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), effDir);
          g.add(torus);
        } else {
          const { t1, t2 } = makePerpBasis(effDir);
          const pts: THREE.Vector3[] = [];
          for (let s = 0; s <= 120; s++) {
            const u = s / 120;
            const theta = u * 6 * Math.PI * 2;
            const p = new THREE.Vector3()
              .addScaledVector(effDir, (u - 0.5) * len)
              .addScaledVector(t1, Math.cos(theta) * R)
              .addScaledVector(t2, Math.sin(theta) * R);
            pts.push(p);
          }
          g.add(
            new THREE.Mesh(
              new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.05, 8, false),
              new THREE.MeshStandardMaterial({ color: COLORS.WIRE, metalness: 0.58, roughness: 0.28 }),
            ),
          );
        }
        g.position.copy(centerPos);
        return g;
      };

      node.add(buildCoilMesh(pos));
      node.add(
        createThickArrow(
          isLoop ? pos : pos.clone().addScaledVector(effDir, -len * 0.45),
          effDir,
          isLoop ? 1.4 : len * 1.05,
          bColor,
          {
            shaftRadius: 0.048,
            label: isLoop ? `${obj.name} (N极)` : 'N极',
          },
        ),
      );
      if (showThisFieldLines) {
        node.add(
          createDipoleFieldLines3D(
            pos,
            effDir,
            isLoop ? R : R * 1.2,
            isLoop ? R * 1.1 : len * 0.65,
            bColor,
            isFocusedSource ? 0.75 : 0.48,
          ),
        );
      }

      // Magnetic dipole physics in external field: Torque τ = μ × B_ext & Gradient Force F = ∇(μ · B_ext)!
      const bExt = computeSandboxBField(pos, activeFieldSources, obj.id);
      if (params.showMotionTrend && bExt.length() > 0.04) {
        const mu = effDir.clone().multiplyScalar(obj.magnitude);
        const tau = new THREE.Vector3().crossVectors(mu, bExt);

        // Central-difference gradient of U_neg = μ · B_ext for translational force in non-uniform field
        const eps = 0.22;
        const gradF = new THREE.Vector3(
          mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(eps, 0, 0)), activeFieldSources, obj.id)) -
            mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(-eps, 0, 0)), activeFieldSources, obj.id)),
          mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(0, eps, 0)), activeFieldSources, obj.id)) -
            mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(0, -eps, 0)), activeFieldSources, obj.id)),
          mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(0, 0, eps)), activeFieldSources, obj.id)) -
            mu.dot(computeSandboxBField(pos.clone().add(new THREE.Vector3(0, 0, -eps)), activeFieldSources, obj.id)),
        ).divideScalar(2 * eps);

        const hasRot = tau.length() > 0.06;
        const hasTrans = gradF.length() > 0.08;
        if (hasRot || hasTrans) {
          const rotAxis = hasRot ? tau.clone().normalize() : null;
          const angleToB = effDir.angleTo(bExt.clone().normalize());
          const rotAngle = hasRot ? Math.min(angleToB, Math.PI * 0.5) : 0;
          const transDir = hasTrans ? gradF.clone().normalize() : new THREE.Vector3();

          if (hasTrans) {
            node.add(
              createMotionTrendIndicator(
                pos.clone().add(new THREE.Vector3(0, R + 0.35, 0)),
                transDir,
                1.1,
                theme,
                isSel ? '平动趋势' : undefined,
              ),
            );
          }
          if (hasRot && rotAxis) {
            const arcPts: THREE.Vector3[] = [];
            for (let k = 0; k <= 18; k++) {
              const a = (k / 18) * rotAngle;
              arcPts.push(effDir.clone().multiplyScalar(R + 0.35).applyAxisAngle(rotAxis, a).add(pos));
            }
            group.add(
              new THREE.Mesh(
                new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 24, 0.028, 8, false),
                new THREE.MeshStandardMaterial({ color: trendCol, emissive: trendCol, emissiveIntensity: 0.25 }),
              ),
            );
            if (isSel) {
              const lbl = createTextSprite('磁力矩转动趋势 (N极转向B)', {
                bg: 'rgba(124, 58, 237, 0.94)',
                scale: 0.36,
                fontSize: 32,
              });
              lbl.position.copy(arcPts[arcPts.length - 1]).add(new THREE.Vector3(0, 0.32, 0));
              group.add(lbl);
            }
          }

          const ghostCoil = buildCoilMesh(pos);
          makeTrendGhostMaterial(ghostCoil, 0.44);
          group.add(ghostCoil);
          animatedGhosts.push({
            mesh: ghostCoil,
            basePos: pos.clone(),
            baseQuat: new THREE.Quaternion(),
            transDir,
            transDist: hasTrans ? 0.58 : 0,
            rotAxis,
            rotAngle,
          });
        }
      }
    } else if (obj.kind === 'particle') {
      node.add(createChargeSphere(pos, obj.chargeSign, 0.23, obj.chargeSign > 0 ? '+q' : '-q'));
      node.add(
        createThickArrow(pos, dir, 1.4, iColor, {
          shaftRadius: 0.05,
          label: 'v',
        }),
      );
      const bExt = computeSandboxBField(pos, activeFieldSources, obj.id);
      if (bExt.length() > 0.04) {
        const fVec = new THREE.Vector3().crossVectors(effDir, bExt).multiplyScalar(obj.magnitude);
        if (fVec.length() > 0.04) {
          node.add(
            createThickArrow(pos, fVec, THREE.MathUtils.clamp(fVec.length() * 1.1, 0.7, 2.0), fColor, {
              shaftRadius: 0.065,
              label: 'f洛',
            }),
          );
        }
      }
      // Real 3D RK2 integrated idealized particle trajectory in the superposed B-field (or straight line if B≈0)!
      if (params.showMotionTrend) {
        const trajPts: THREE.Vector3[] = [pos.clone()];
        const curP = pos.clone();
        const curV = dir.clone().multiplyScalar(obj.magnitude * 1.1);
        const dtStep = 0.065;
        for (let k = 0; k < 48; k++) {
          const b1 = computeSandboxBField(curP, activeFieldSources, obj.id);
          const a1 = new THREE.Vector3().crossVectors(curV, b1).multiplyScalar(obj.chargeSign * 1.35);
          const midV = curV.clone().addScaledVector(a1, dtStep * 0.5);
          const midP = curP.clone().addScaledVector(curV, dtStep * 0.5);
          const b2 = computeSandboxBField(midP, activeFieldSources, obj.id);
          const a2 = new THREE.Vector3().crossVectors(midV, b2).multiplyScalar(obj.chargeSign * 1.35);
          curP.addScaledVector(midV, dtStep);
          curV.addScaledVector(a2, dtStep);
          if (curP.length() > 6.8) break;
          trajPts.push(curP.clone());
        }
        if (trajPts.length >= 4) {
          const curve = new THREE.CatmullRomCurve3(trajPts);
          group.add(
            new THREE.Mesh(
              new THREE.TubeGeometry(curve, 56, 0.032, 8, false),
              new THREE.MeshStandardMaterial({
                color: trendCol,
                emissive: trendCol,
                emissiveIntensity: 0.25,
                transparent: true,
                opacity: 0.82,
              }),
            ),
          );
          // Trajectory directional arrowhead at tip
          const tipP = curve.getPointAt(0.98);
          const tipTan = curve.getTangentAt(0.98).normalize();
          const tipCone = new THREE.Mesh(
            new THREE.ConeGeometry(0.1, 0.26, 12),
            new THREE.MeshStandardMaterial({ color: trendCol }),
          );
          tipCone.position.copy(tipP);
          tipCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tipTan);
          group.add(tipCone);
          if (isSel) {
            const lbl = createTextSprite(bExt.length() > 0.04 ? '粒子偏转轨迹' : '匀速直线趋势', {
              bg: 'rgba(124, 58, 237, 0.94)',
              scale: 0.36,
              fontSize: 32,
            });
            lbl.position.copy(tipP).add(new THREE.Vector3(0, 0.32, 0));
            group.add(lbl);
          }
          const tracer = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 14, 12),
            new THREE.MeshStandardMaterial({
              color: obj.chargeSign > 0 ? COLORS.POS_Q : COLORS.NEG_Q,
              emissive: trendCol,
              emissiveIntensity: 0.42,
            }),
          );
          group.add(tracer);
          animatedTracers.push({ mesh: tracer, curve });
        }
      }
    } else if (obj.kind === 'compass') {
      const bNet = computeSandboxBField(pos, activeFieldSources, obj.id);
      const comp = createCompass3D(bNet, 1.05 * obj.size);
      comp.position.copy(pos);
      node.add(comp);
      if (isSel) {
        const sp = createTextSprite(
          bNet.length() > 0.03 ? `B=${bNet.length().toFixed(2)}` : 'B≈0',
          { bg: 'rgba(15,23,42,0.88)', scale: 0.38 },
        );
        sp.position.copy(pos).add(new THREE.Vector3(0, 0.55, 0));
        node.add(sp);
      }
    } else if (obj.kind === 'paper-plane') {
      const bAtPlane = computeSandboxBField(pos, activeFieldSources, obj.id);
      const pp = createPaperPlane(bAtPlane, theme, obj.size * 1.8, params.showLabels);
      pp.position.copy(pos);
      node.add(pp);
    }

    // Tag all descendant meshes so raycasting finds the sandboxId immediately
    node.traverse((child) => {
      child.userData.sandboxId = obj.id;
    });

    // Selection indicator ring
    if (isSel) {
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.5, 28),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        }),
      );
      halo.position.copy(pos);
      halo.rotation.x = -Math.PI / 2;
      group.add(halo);
    }

    group.add(node);
  }

  // Attach 3D Hand to selected object when showHand is enabled!
  let readout: PhysicsReadout = {
    ruleTitle: '3D 自由实验台（多场实时叠加）',
    handName: '点击物体呼出 3D 手',
    handColor: 'none',
    formula: 'B_总(r) = Σ B_匀强 + Σ B_毕奥萨伐尔',
    bText: '选中任意导线/粒子/小磁针查看该处合磁场',
    ivLabel: '当前对象',
    ivText: selectedObj ? selectedObj.name : '空台面（点击右侧添加组件）',
    resultLabel: '受力 / 磁场',
    resultText: '自由拖拽或调整位置与方向',
    tip: '提示：点击 3D 场景中的任意组件选中它，可调节位置、三维角度、切换「左手判力 / 右手判磁」并自由添加新组件！',
  };

  if (selectedObj) {
    const pos = new THREE.Vector3(
      selectedObj.position.x,
      selectedObj.position.y,
      selectedObj.position.z,
    );
    const dir = sphericalToVec3(selectedObj.direction);
    const effDir = dir.clone().multiplyScalar(selectedObj.chargeSign);
    const bNet = computeSandboxBField(pos, activeFieldSources, selectedObj.id);
    handPos.copy(pos);

    if (
      (selectedObj.kind === 'wire' || selectedObj.kind === 'particle') &&
      selectedObj.handRole === 'force'
    ) {
      const decomp = computeCrossDecomp(effDir, bNet);
      const hasField = bNet.length() > 0.04 && !decomp.isParallel;
      if (hasField && params.showDecomposition) {
        group.add(
          createDecompositionOverlay(
            pos,
            effDir,
            bNet.clone().normalize(),
            decomp.bPerp,
            decomp.bParallel,
            decomp.angleDeg,
            theme,
            params.handStep === 1,
          ),
        );
      }
      if (params.showHand && hasField) {
        handQuat = buildLeftHandQuaternion(effDir, bNet);
        if (handQuat) {
          const hand = acquireTeachingHand('left-flat');
          hand.setTranslucent(params.handTranslucent);
          hand.setTeachingStep(params.handStep, 0);
          hand.root.position.copy(pos);
          hand.root.quaternion.copy(handQuat);
          hand.root.scale.setScalar(0.95);
          group.add(hand.root);
          hands.push(hand);
        }
      }
      readout = {
        ruleTitle: `自由实验台 · ${selectedObj.name}`,
        handName: '左手（判所受合磁力）',
        handColor: 'left',
        formula:
          selectedObj.kind === 'wire' ? 'F = I L × B_外合' : 'f = q v × B_外合',
        bText: bNet.length() > 0.04 ? describeDirectionZh(bNet) : '外磁场 B ≈ 0',
        ivLabel: selectedObj.kind === 'wire' ? '电流 I' : '粒子速度 v',
        ivText: describeDirectionZh(dir),
        resultLabel: selectedObj.kind === 'wire' ? '所受安培力 F' : '所受洛伦兹力 f',
        resultText: hasField ? describeDirectionZh(decomp.resultUnit) : '无净磁力 (B≈0 或平行)',
        tip: '已在选中对象处自动叠加周围所有磁场源！可切换「右手判磁」观察它自己激发的磁场。',
      };
    } else if (
      selectedObj.kind === 'wire' ||
      selectedObj.kind === 'loop' ||
      selectedObj.kind === 'solenoid'
    ) {
      handIsGrip = true;
      handQuat = buildRightHandGripQuaternion(effDir);
      if (params.showHand) {
        const pose: HandPoseType =
          selectedObj.kind === 'wire' ? 'right-grip-wire' : 'right-grip-coil';
        const hand = acquireTeachingHand(pose);
        hand.setTranslucent(params.handTranslucent);
        hand.setTeachingStep(params.handStep, 0);
        hand.root.position.copy(pos);
        hand.root.quaternion.copy(handQuat);
        hand.root.scale.setScalar(0.95);
        group.add(hand.root);
        hands.push(hand);
      }
      readout = {
        ruleTitle: `自由实验台 · ${selectedObj.name}`,
        handName: '右手（安培定则判磁场）',
        handColor: 'right',
        formula:
          selectedObj.kind === 'wire'
            ? '大拇指指电流 I，四指绕向即 B'
            : '四指顺绕向电流，大拇指指 N 极',
        bText: selectedObj.kind === 'wire' ? '同心圆环绕导线' : `轴向 N 极：${describeDirectionZh(effDir)}`,
        ivLabel: '轴向 / 电流',
        ivText: describeDirectionZh(effDir),
        resultLabel: '激发磁场特征',
        resultText: '周围所有小磁针与导体已实时响应此磁场',
        tip: '可添加多个小磁针放到任意位置实时探查叠加后的总磁场方向！',
      };
    } else if (selectedObj.kind === 'compass') {
      readout = {
        ruleTitle: `自由实验台 · ${selectedObj.name}`,
        handName: '3D 探测小磁针',
        handColor: 'none',
        formula: `|B_总| = ${bNet.length().toFixed(2)}`,
        bText: bNet.length() > 0.03 ? describeDirectionZh(bNet) : '磁场极弱 (≈0)',
        ivLabel: '小磁针位置',
        ivText: `(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`,
        resultLabel: '红尖 N 极指向',
        resultText: bNet.length() > 0.03 ? describeDirectionZh(bNet) : '无明显偏转',
        tip: '拖动小磁针的 X/Y/Z 坐标，可实时探查螺线管内外或两根导线之间的合磁场方向！',
      };
    }
  }

  const fpCam = handQuat
    ? computeFirstPersonCameraForHand(handPos, handQuat, handIsGrip)
    : { position: new THREE.Vector3(0, 1.8, 6.2), target: handPos };

  return {
    group,
    hands,
    readout,
    cameras: {
      '2d': { position: { x: 0, y: 0, z: 8.2 }, target: { x: 0, y: 0, z: 0 } },
      '3d': { position: { x: 5.4, y: 3.8, z: 6.2 }, target: { x: 0, y: 0, z: 0 } },
      'first-person': { position: toTuple(fpCam.position), target: toTuple(fpCam.target) },
    },
    updateDynamic:
      animatedGhosts.length > 0 || animatedTracers.length > 0
        ? (t, step) => {
            const gU = 0.5 - 0.5 * Math.cos(t * 1.5);
            const tmpQ = new THREE.Quaternion();
            animatedGhosts.forEach((g) => {
              g.mesh.position.copy(g.basePos).addScaledVector(g.transDir, g.transDist * gU);
              if (g.rotAxis && g.rotAngle > 0.01) {
                tmpQ.setFromAxisAngle(g.rotAxis, g.rotAngle * gU);
                g.mesh.quaternion.copy(g.baseQuat).premultiply(tmpQ);
              }
            });
            const pU = (t * 0.35) % 1;
            animatedTracers.forEach((tr) => {
              tr.mesh.position.copy(tr.curve.getPointAt(pU));
            });
            hands.forEach((h) => h.setTeachingStep(step, t));
          }
        : undefined,
  };
}

export function buildSceneContent(
  sceneId: SceneId,
  params: SceneParams,
  theme: ThemeMode,
  sandboxObjects: SandboxObject[],
  selectedSandboxId: string | null,
): BuiltSceneResult {
  let result: BuiltSceneResult;
  switch (sceneId) {
    case 'ampere':
      result = buildAmpereOrLorentz('ampere', params, theme);
      break;
    case 'lorentz':
      result = buildAmpereOrLorentz('lorentz', params, theme);
      break;
    case 'right-hand':
      result = buildRightHandScene(params, theme);
      break;
    case 'ampere-rule':
      result = buildAmpereRuleScene(params, theme);
      break;
    case 'parallel-wires':
      result = buildParallelWiresScene(params, theme);
      break;
    case 'right-then-left':
      result = buildRightThenLeftScene(params, theme);
      break;
    case 'inclined-rail':
      result = buildInclinedRailScene(params, theme);
      break;
    case 'circular-motion':
      result = buildCircularMotionScene(params, theme);
      break;
    case 'hall-effect':
      result = buildHallEffectScene(params, theme);
      break;
    case 'sandbox':
      result = buildSandboxScene(sandboxObjects, selectedSandboxId, params, theme);
      break;
  }

  // Apply wrist roll angle to all 3D hands in scene
  result.hands.forEach((h) => h.setWristRoll(params.wristRoll));

  // Hide all floating 3D text sprites when showLabels is disabled for crystal-clear view
  if (!params.showLabels) {
    result.group.traverse((obj) => {
      if (obj.userData?.isLabel) {
        obj.visible = false;
      }
    });
  }

  return result;
}
