import * as THREE from 'three';
import { ThemeMode } from '../types';

export const COLORS = {
  B: 0x0284c7, // Vivid cyan-blue for Magnetic Field B
  B_DARK: 0x38bdf8,
  I: 0x16a34a, // Vivid green for Current / Velocity I or v
  I_DARK: 0x4ade80,
  F: 0xdc2626, // Bold crimson red for Force F / Induced result
  F_DARK: 0xf87171,
  TREND: 0x7c3aed, // Distinct violet for idealized Motion Trend / Trajectory
  TREND_DARK: 0xa78bfa,
  E: 0x9333ea, // Purple for Electric Field E
  GRAVITY: 0x64748b, // Slate for gravity mg
  NORMAL: 0xd97706, // Amber for normal force N
  NEG_EQUIV: 0xf59e0b, // Orange-gold for negative charge -v effective current
  WIRE: 0xb45309, // Copper conductor
  RAIL: 0x64748b, // Metallic rail
  POS_Q: 0xef4444, // Red +q
  NEG_Q: 0x2563eb, // Blue -q
};

const textSpriteTexCache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>();
const paperTexCache = new Map<string, THREE.CanvasTexture>();

export function createTextSprite(
  text: string,
  options?: {
    bg?: string;
    fg?: string;
    border?: string;
    scale?: number;
    fontSize?: number;
  },
): THREE.Sprite {
  const fontSize = options?.fontSize ?? 42;
  const bg = options?.bg ?? 'rgba(15, 23, 42, 0.88)';
  const fg = options?.fg ?? '#ffffff';
  const border = options?.border ?? '';
  const cacheKey = `${text}|${bg}|${fg}|${border}|${fontSize}`;

  let entry = textSpriteTexCache.get(cacheKey);
  if (!entry) {
    const paddingX = 22;
    const paddingY = 12;

    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d')!;
    const font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
    mCtx.font = font;
    const textWidth = mCtx.measureText(text).width;

    const w = Math.max(96, Math.ceil(textWidth + paddingX * 2));
    const h = Math.ceil(fontSize + paddingY * 2);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const r = Math.min(18, h / 2);
    ctx.beginPath();
    ctx.roundRect(3, 3, w - 6, h - 6, r);
    ctx.fillStyle = bg;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    ctx.font = font;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.userData.cached = true;
    tex.needsUpdate = true;

    entry = { tex, aspect: w / h };
    if (textSpriteTexCache.size >= 180) {
      // Evict oldest entry when cache grows large (e.g. many distinct oblique degree angles)
      const oldestKey = textSpriteTexCache.keys().next().value;
      if (oldestKey !== undefined) {
        const old = textSpriteTexCache.get(oldestKey);
        if (old) {
          old.tex.userData.cached = false;
          old.tex.dispose();
        }
        textSpriteTexCache.delete(oldestKey);
      }
    }
    textSpriteTexCache.set(cacheKey, entry);
  }

  const mat = new THREE.SpriteMaterial({
    map: entry.tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  const scale = options?.scale ?? 0.58;
  sprite.scale.set(entry.aspect * scale, scale, 1);
  sprite.renderOrder = 20;
  sprite.userData.isLabel = true;
  return sprite;
}

export function createThickArrow(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  color: number,
  options?: {
    shaftRadius?: number;
    headLength?: number;
    headRadius?: number;
    label?: string;
    labelBg?: string;
    opacity?: number;
  },
): THREE.Group {
  const group = new THREE.Group();
  if (dir.lengthSq() < 1e-8 || length < 0.05) return group;

  const unit = dir.clone().normalize();
  const shaftR = options?.shaftRadius ?? 0.055;
  const headL = Math.min(options?.headLength ?? 0.36, length * 0.45);
  const headR = options?.headRadius ?? shaftR * 2.55;
  const shaftL = Math.max(0.02, length - headL);

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.12,
    transparent: (options?.opacity ?? 1) < 1,
    opacity: options?.opacity ?? 1,
  });

  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(shaftR, shaftR, shaftL, 14),
    mat,
  );
  shaft.position.y = shaftL / 2;

  const head = new THREE.Mesh(new THREE.ConeGeometry(headR, headL, 18), mat);
  head.position.y = shaftL + headL / 2;

  const inner = new THREE.Group();
  inner.add(shaft);
  inner.add(head);
  inner.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
  inner.position.copy(origin);
  group.add(inner);

  if (options?.label) {
    const hexStr = '#' + color.toString(16).padStart(6, '0');
    const sprite = createTextSprite(options.label, {
      bg: options.labelBg ?? hexStr,
      fg: '#ffffff',
      scale: 0.5,
      fontSize: 38,
    });
    sprite.position.copy(origin).addScaledVector(unit, length + 0.36);
    group.add(sprite);
  }

  return group;
}

export function createDashedSegment(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  color: number,
  dashSize = 0.18,
  gapSize = 0.12,
): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
  const mat = new THREE.LineDashedMaterial({
    color,
    dashSize,
    gapSize,
    transparent: true,
    opacity: 0.9,
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  return line;
}

/**
 * 2D Textbook Reference Paper Plane (z=0 XY plane) showing × (into page) or ⊙ (out of page)
 */
export function createPaperPlane(
  bVec: THREE.Vector3,
  theme: ThemeMode,
  size = 6.2,
  showText = true,
): THREE.Group {
  const group = new THREE.Group();
  const bz = bVec.z;
  const mode = Math.abs(bz) > 0.2 ? (bz < 0 ? 'into' : 'out') : 'xy';
  const cacheKey = `${theme}|${mode}|${showText ? 1 : 0}`;

  let tex = paperTexCache.get(cacheKey);
  if (!tex) {
    // High-res 1024x1024 cached globally (drawn once per mode/theme) + mipmaps & anisotropy for zero-shimmer sharp lines!
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(1024 / 768, 1024 / 768);

    const isDark = theme === 'dark';
    ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.36)' : 'rgba(255, 255, 255, 0.56)';
    ctx.fillRect(0, 0, 768, 768);

    // Subtle paper border
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 760, 760);

    // Grid lines
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.16)';
    ctx.lineWidth = 2;
    const step = 96;
    for (let i = step; i < 768; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 768);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(768, i);
      ctx.stroke();
    }

    // Draw × or ⊙ markers if B has significant Z component
    const symbolColor = isDark ? 'rgba(56, 189, 248, 0.85)' : 'rgba(2, 132, 199, 0.78)';
    if (mode !== 'xy') {
      const isInto = mode === 'into';
      ctx.strokeStyle = symbolColor;
      ctx.fillStyle = symbolColor;
      ctx.lineWidth = 5;

      const coords = [128, 288, 480, 640];
      for (const cx of coords) {
        for (const cy of coords) {
          if (isInto) {
            const r = 18;
            ctx.beginPath();
            ctx.moveTo(cx - r, cy - r);
            ctx.lineTo(cx + r, cy + r);
            ctx.moveTo(cx + r, cy - r);
            ctx.lineTo(cx - r, cy + r);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(cx, cy, 20, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, 6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    if (showText) {
      ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.75)' : 'rgba(51, 65, 85, 0.75)';
      ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const zNote =
        mode === 'into'
          ? '2D 习题纸面（× 垂直纸面向里）'
          : mode === 'out'
            ? '2D 习题纸面（⊙ 垂直纸面向外）'
            : '2D 习题纸面 (XY平面)';
      ctx.fillText(zNote, 24, 20);
    }

    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.userData.cached = true;
    paperTexCache.set(cacheKey, tex);
  }

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  group.add(plane);
  return group;
}

/**
 * 3D Uniform magnetic field arrow lattice
 */
export function createUniformFieldArrows(
  center: THREE.Vector3,
  bDir: THREE.Vector3,
  theme: ThemeMode,
  options?: {
    span?: number;
    length?: number;
    grid?: number;
    opacity?: number;
    showBoundingBox?: boolean;
  },
): THREE.Group {
  const group = new THREE.Group();
  const unit = bDir.clone().normalize();
  const span = options?.span ?? 3.6;
  const length = options?.length ?? 3.6;
  const grid = options?.grid ?? 3;
  const color = theme === 'dark' ? COLORS.B_DARK : COLORS.B;
  const opacity = options?.opacity ?? 0.52;

  const ref = Math.abs(unit.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(unit, ref).normalize();
  const t2 = new THREE.Vector3().crossVectors(unit, t1).normalize();

  const half = span / 2;
  for (let i = 0; i < grid; i++) {
    const u = grid > 1 ? (i / (grid - 1) - 0.5) * 2 * half : 0;
    for (let j = 0; j < grid; j++) {
      const v = grid > 1 ? (j / (grid - 1) - 0.5) * 2 * half : 0;
      const start = center
        .clone()
        .addScaledVector(t1, u)
        .addScaledVector(t2, v)
        .addScaledVector(unit, -length / 2);
      const arr = createThickArrow(start, unit, length, color, {
        shaftRadius: 0.028,
        headLength: 0.26,
        headRadius: 0.095,
        opacity,
      });
      group.add(arr);
    }
  }

  if (options?.showBoundingBox) {
    const boxGeo = new THREE.BoxGeometry(span + 0.6, span + 0.6, span + 0.6);
    const edges = new THREE.EdgesGeometry(boxGeo);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.45,
      }),
    );
    line.position.copy(center);
    group.add(line);
  }

  // Label one prominent B vector
  const labelPos = center
    .clone()
    .addScaledVector(t1, half)
    .addScaledVector(t2, half)
    .addScaledVector(unit, length * 0.52);
  const bSprite = createTextSprite('B 磁场', {
    bg: theme === 'dark' ? 'rgba(14, 165, 233, 0.92)' : 'rgba(2, 132, 199, 0.92)',
    scale: 0.48,
    fontSize: 36,
  });
  bSprite.position.copy(labelPos);
  group.add(bSprite);

  return group;
}

/**
 * 3D Magnetic Compass Needle (Red tip = N pole pointing strictly along bVec, Blue/Silver = S pole)
 */
export function createCompass3D(bVec: THREE.Vector3, scale = 1.0): THREE.Group {
  const group = new THREE.Group();
  const hasField = bVec.lengthSq() > 1e-5;
  const dir = hasField ? bVec.clone().normalize() : new THREE.Vector3(0, 1, 0);

  // Subtle metallic housing ring
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.36 * scale, 0.025 * scale, 10, 24),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5, roughness: 0.35 }),
  );
  // Orient ring slightly so needle sits nicely inside
  group.add(ring);

  const needle = new THREE.Group();
  const halfLen = 0.34 * scale;
  const rad = 0.08 * scale;

  const nCone = new THREE.Mesh(
    new THREE.ConeGeometry(rad, halfLen, 12),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    }),
  );
  nCone.position.y = halfLen / 2;

  const sCone = new THREE.Mesh(
    new THREE.ConeGeometry(rad, halfLen, 12),
    new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.35,
    }),
  );
  sCone.rotation.x = Math.PI;
  sCone.position.y = -halfLen / 2;

  const pivot = new THREE.Mesh(
    new THREE.SphereGeometry(0.065 * scale, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.25 }),
  );

  needle.add(nCone, sCone, pivot);
  needle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  ring.quaternion.copy(needle.quaternion);
  ring.rotateX(Math.PI / 2);

  group.add(needle);
  return group;
}

/**
 * High-clarity 3D Magnetic Field Decomposition Overlay on the PALM-FACING incoming side:
 * Visualizes oblique B splitting into:
 *   - B_perp = B·sin(θ): plunges strictly 90° into the palm center (produces force!)
 *   - B_parallel = B·cos(θ): glides parallel to fingers/wire (produces F = 0!)
 * Complete with translucent decomposition plane, right-angle ∟ symbol, angle sector θ,
 * and flanking B_perp piercing rays so the decomposition is never hidden behind the hand.
 */
export function createDecompositionOverlay(
  origin: THREE.Vector3,
  aUnit: THREE.Vector3,
  bUnit: THREE.Vector3,
  bPerp: THREE.Vector3,
  bParallel: THREE.Vector3,
  angleDeg: number,
  theme: ThemeMode,
  emphasize = false,
): THREE.Group {
  const group = new THREE.Group();
  const isNearPerp = Math.abs(angleDeg - 90) < 3;
  const isParallel = Math.sin((angleDeg * Math.PI) / 180) < 0.045;
  if (isNearPerp || isParallel) return group;

  const L = 2.65;
  const bPerpLen = bPerp.length() * L;
  const bParLen = bParallel.length() * L;
  const bPerpHat = bPerp.clone().normalize();
  const bParHat = bParallel.clone().normalize();

  // Anchor is upstream on the PALM-FACING side so B flies directly INTO the palm center (origin)!
  const anchor = origin.clone().addScaledVector(bUnit, -L);
  // midPoint = anchor + B_parallel * L -> sits directly in front of the palm along -B_perp!
  const midPoint = anchor.clone().addScaledVector(bParallel, L);
  // footPoint = anchor + B_perp * L = origin - B_parallel * L -> lies along the wire/fingers axis!
  const footPoint = anchor.clone().addScaledVector(bPerp, L);

  // 1. Translucent decomposition plane (filled right triangle: anchor -> midPoint -> origin)
  const triGeo = new THREE.BufferGeometry().setFromPoints([anchor, midPoint, origin]);
  triGeo.computeVertexNormals();
  const triMat = new THREE.MeshBasicMaterial({
    color: emphasize ? 0x0ea5e9 : 0x38bdf8,
    transparent: true,
    opacity: emphasize ? 0.22 : 0.13,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(triGeo, triMat));

  // Complete rectangle dashed guides (anchor -> footPoint -> origin)
  group.add(createDashedSegment(anchor, footPoint, 0x06b6d4, 0.14, 0.1));
  group.add(createDashedSegment(footPoint, origin, 0xf59e0b, 0.14, 0.1));

  // Normal perpendicular to the decomposition plane (parallel to Force F axis) for clean vertical label staggering
  const planeNormal = new THREE.Vector3().crossVectors(aUnit, bPerpHat).normalize();

  // 2. Original oblique magnetic field vector B (anchor -> origin)
  const bMainColor = theme === 'dark' ? 0x60a5fa : 0x1d4ed8;
  group.add(
    createThickArrow(anchor, bUnit, L, bMainColor, {
      shaftRadius: emphasize ? 0.058 : 0.048,
      headLength: 0.34,
      headRadius: 0.145,
    }),
  );
  const bMidLabelPos = anchor
    .clone()
    .lerp(origin, 0.35)
    .addScaledVector(bPerpHat, -0.42)
    .addScaledVector(planeNormal, 0.35);
  const bOrigSprite = createTextSprite('B 原磁场', {
    bg: 'rgba(29, 78, 216, 0.94)',
    scale: 0.34,
    fontSize: 32,
  });
  bOrigSprite.position.copy(bMidLabelPos);
  group.add(bOrigSprite);

  // 3. EFFECTIVE perpendicular component B_perp (midPoint -> origin: plunges 90° straight into palm!)
  if (bPerpLen > 0.12) {
    const perpColor = 0x06b6d4;
    group.add(
      createThickArrow(midPoint, bPerpHat, bPerpLen, perpColor, {
        shaftRadius: emphasize ? 0.072 : 0.058,
        headLength: 0.36,
        headRadius: 0.165,
      }),
    );
    const perpLabelPos = midPoint
      .clone()
      .lerp(origin, 0.45)
      .addScaledVector(bParHat, 0.48)
      .addScaledVector(planeNormal, 0.42);
    const perpSprite = createTextSprite(`B⊥ 穿掌 (${Math.sin((angleDeg * Math.PI) / 180).toFixed(2)}B)`, {
      bg: 'rgba(8, 145, 178, 0.96)',
      scale: 0.35,
      fontSize: 32,
    });
    perpSprite.position.copy(perpLabelPos);
    group.add(perpSprite);

    // Add 2 flanking perpendicular piercing rays entering palm area so "perpendicular piercing" is unmistakable
    for (const s of [-0.42, 0.42]) {
      const rayStart = midPoint.clone().addScaledVector(planeNormal, s);
      group.add(
        createThickArrow(rayStart, bPerpHat, bPerpLen * 0.92, perpColor, {
          shaftRadius: 0.024,
          headLength: 0.2,
          headRadius: 0.075,
          opacity: emphasize ? 0.85 : 0.58,
        }),
      );
    }
  }

  // 4. INEFFECTIVE parallel component B_parallel (anchor -> midPoint: parallel to I/v, F = 0!)
  if (bParLen > 0.12) {
    const parColor = 0xf59e0b;
    group.add(
      createThickArrow(anchor, bParHat, bParLen, parColor, {
        shaftRadius: emphasize ? 0.054 : 0.044,
        headLength: 0.3,
        headRadius: 0.13,
        opacity: emphasize ? 0.95 : 0.82,
      }),
    );
    const parLabelPos = anchor
      .clone()
      .lerp(midPoint, 0.52)
      .addScaledVector(bPerpHat, -0.32)
      .addScaledVector(planeNormal, -0.48);
    const parSprite = createTextSprite('B∥ (F=0)', {
      bg: 'rgba(217, 119, 6, 0.95)',
      scale: 0.34,
      fontSize: 32,
    });
    parSprite.position.copy(parLabelPos);
    group.add(parSprite);
  }

  // 5. Crisp 90° right-angle symbol ∟ at midPoint between (-bParHat) and (+bPerpHat)
  const sq = Math.min(0.32, bPerpLen * 0.35, bParLen * 0.35);
  if (sq > 0.08) {
    const p1 = midPoint.clone().addScaledVector(bParHat, -sq);
    const p2 = p1.clone().addScaledVector(bPerpHat, sq);
    const p3 = midPoint.clone().addScaledVector(bPerpHat, sq);
    const rightAngleGeo = new THREE.BufferGeometry().setFromPoints([p1, p2, p3]);
    group.add(
      new THREE.Line(
        rightAngleGeo,
        new THREE.LineBasicMaterial({ color: 0x06b6d4 }),
      ),
    );
  }

  // 6. Angle sector arc θ at anchor (between bParHat and bUnit)
  const arcR = Math.min(0.85, bParLen * 0.65, L * 0.42);
  if (arcR > 0.22) {
    const arcPts: THREE.Vector3[] = [];
    const fanVerts: THREE.Vector3[] = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const dir = bParHat.clone().lerp(bUnit, t).normalize();
      arcPts.push(anchor.clone().addScaledVector(dir, arcR));
    }
    for (let i = 0; i < steps; i++) {
      fanVerts.push(anchor.clone(), arcPts[i], arcPts[i + 1]);
    }
    const fanGeo = new THREE.BufferGeometry().setFromPoints(fanVerts);
    group.add(
      new THREE.Mesh(
        fanGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arcPts),
        new THREE.LineBasicMaterial({ color: theme === 'dark' ? 0xfbbf24 : 0xd97706 }),
      ),
    );

    const midDir = bParHat.clone().add(bUnit).normalize();
    const angleLabel = createTextSprite(`θ=${Math.round(angleDeg)}°`, {
      bg: 'rgba(217, 119, 6, 0.94)',
      scale: 0.29,
      fontSize: 30,
    });
    angleLabel.position
      .copy(anchor)
      .addScaledVector(midDir, arcR + 0.26)
      .addScaledVector(planeNormal, -0.15);
    group.add(angleLabel);
  }

  return group;
}

/**
 * Multi-radius 3D concentric magnetic field lines with directional arrowheads around a straight wire.
 * Curl follows exact Right-Hand Grip Rule around `dirUnit`.
 */
export function createWireFieldLines3D(
  center: THREE.Vector3,
  dirUnit: THREE.Vector3,
  options?: {
    radii?: number[];
    axialOffsets?: number[];
    color?: number;
    opacity?: number;
    tubeRadius?: number;
    conesPerRing?: number;
  },
): THREE.Group {
  const group = new THREE.Group();
  const unit = dirUnit.clone().normalize();
  const radii = options?.radii ?? [0.75, 1.45, 2.35];
  const axialOffsets = options?.axialOffsets ?? [-0.8, 0, 0.8];
  const color = options?.color ?? COLORS.B;
  const opacity = options?.opacity ?? 0.68;
  const tubeRadius = options?.tubeRadius ?? 0.022;
  const conesPerRing = options?.conesPerRing ?? 4;

  // Local group where +Y aligns with `unit`; right-hand curl around +Y goes +Z -> +X -> -Z -> -X
  const local = new THREE.Group();
  local.position.copy(center);
  local.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);

  const ringMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.16,
    transparent: true,
    opacity,
    roughness: 0.35,
  });
  const coneMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.24,
    transparent: true,
    opacity: Math.min(1, opacity + 0.18),
    roughness: 0.3,
  });

  for (const r of radii) {
    for (const y of axialOffsets) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tubeRadius, 8, 52), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      local.add(ring);

      for (let k = 0; k < conesPerRing; k++) {
        const ang = (k * Math.PI * 2) / conesPerRing + 0.22;
        const p = new THREE.Vector3(Math.sin(ang) * r, y, Math.cos(ang) * r);
        const tang = new THREE.Vector3(Math.cos(ang), 0, -Math.sin(ang)).normalize();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(tubeRadius * 3.6, tubeRadius * 10, 10), coneMat);
        cone.position.copy(p);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
        local.add(cone);
      }
    }
  }

  group.add(local);
  return group;
}

/**
 * 3D dipole magnetic field lines for a circular current loop or solenoid (axisUnit = N-pole direction).
 */
export function createDipoleFieldLines3D(
  center: THREE.Vector3,
  axisUnit: THREE.Vector3,
  loopRadius: number,
  axialStretch: number,
  color = COLORS.B,
  opacity = 0.56,
): THREE.Group {
  const group = new THREE.Group();
  const unit = axisUnit.clone().normalize();
  const local = new THREE.Group();
  local.position.copy(center);
  local.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);

  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.14,
    transparent: true,
    opacity,
  });

  // Central internal field line pointing +Y (S -> N inside)
  local.add(
    createThickArrow(new THREE.Vector3(0, -axialStretch * 1.15, 0), new THREE.Vector3(0, 1, 0), axialStretch * 2.3, color, {
      shaftRadius: 0.028,
      headLength: 0.24,
      headRadius: 0.09,
      opacity: Math.min(1, opacity + 0.2),
    }),
  );

  // 4 meridional return loops around the axis
  for (const planeRot of [0, Math.PI / 2]) {
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 32; s++) {
        const theta = (s / 32) * Math.PI * 2;
        const x = side * (loopRadius * 0.92 + loopRadius * 0.95 * Math.cos(theta));
        const y = axialStretch * 1.18 * Math.sin(theta);
        pts.push(new THREE.Vector3(x, y, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), planeRot));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      local.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.017, 7, true), mat));

      // Arrowhead on outer return leg (going -Y from N -> S outside!)
      const outPt = new THREE.Vector3(
        side * (loopRadius * 1.87),
        0,
        0,
      ).applyAxisAngle(new THREE.Vector3(0, 1, 0), planeRot);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 10), mat);
      cone.position.copy(outPt);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0));
      local.add(cone);
    }
  }

  group.add(local);
  return group;
}

/**
 * Distinct dashed/chevron Motion Trend indicator (violet) so students clearly distinguish
 * Force F (red) vs Idealized Motion Trend / Displacement direction (violet).
 */
export function createMotionTrendIndicator(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  theme: ThemeMode,
  label?: string,
): THREE.Group {
  const group = new THREE.Group();
  if (dir.lengthSq() < 1e-6 || length < 0.1) return group;
  const unit = dir.clone().normalize();
  const color = theme === 'dark' ? COLORS.TREND_DARK : COLORS.TREND;
  const end = origin.clone().addScaledVector(unit, length);

  group.add(createDashedSegment(origin, end, color, 0.16, 0.1));

  // Double chevron cones along trajectory for clear "motion trend" feel
  const coneMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.28,
    roughness: 0.3,
  });
  for (const frac of [0.65, 1.0]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 12), coneMat);
    cone.position.copy(origin).addScaledVector(unit, length * frac);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit);
    group.add(cone);
  }

  if (label) {
    const sp = createTextSprite(label, {
      bg: 'rgba(124, 58, 237, 0.94)',
      scale: 0.4,
      fontSize: 33,
    });
    sp.position.copy(end).addScaledVector(unit, 0.36);
    group.add(sp);
  }

  return group;
}

/**
 * Cleanly dispose geometries, materials, and non-cached canvas textures inside a group.
 * Pooled 3D hand subtrees and cached CanvasTextures are intentionally preserved for 60fps slider updates.
 */
export function disposeObject3D(root: THREE.Object3D) {
  const walk = (obj: THREE.Object3D) => {
    if (obj.userData?.isPooledHand) return;
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Sprite) {
      if ('geometry' in obj && obj.geometry) {
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if ('map' in m && m.map && !(m.map as THREE.Texture).userData?.cached) {
          (m.map as THREE.Texture).dispose();
        }
        m.dispose();
      }
    }
    for (const child of obj.children) {
      walk(child);
    }
  };
  walk(root);
}
