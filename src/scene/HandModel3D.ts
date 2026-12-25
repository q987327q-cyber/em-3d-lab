import * as THREE from 'three';
import { HandPoseType } from '../types';

/**
 * Mirror any BufferGeometry across the X=0 plane while preserving outward triangle winding & smooth normals.
 */
function mirrorGeometryX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, -pos.getX(i));
  }
  pos.needsUpdate = true;

  if (geo.index) {
    const arr = geo.index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    geo.index.needsUpdate = true;
  } else {
    const attrNames = Object.keys(geo.attributes);
    for (const name of attrNames) {
      const attr = geo.attributes[name] as THREE.BufferAttribute;
      const itemSize = attr.itemSize;
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < itemSize; k++) {
          const i1 = (i + 1) * itemSize + k;
          const i2 = (i + 2) * itemSize + k;
          const tmp = attr.array[i1];
          (attr.array as Float32Array)[i1] = attr.array[i2];
          (attr.array as Float32Array)[i2] = tmp;
        }
      }
      attr.needsUpdate = true;
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Apply natural anatomical two-tone vertex colors:
 * - Palm / inner face (+Z or radially inward for grip): bright luminous ivory-cream (#fff3e8)
 * - Back of hand / dorsal face (-Z or radially outward for grip): deeper warm sun-tanned apricot (#cf8c65)
 * This makes palm vs back of hand 100% unmistakable in 0.1s from every camera angle!
 */
function applyPalmBackVertexColors(
  geo: THREE.BufferGeometry,
  mode: 'flat-z' | 'grip-radial',
  palmHex = 0xfff6ee,
  backHex = 0xdba07c,
): THREE.BufferGeometry {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const palmCol = new THREE.Color(palmHex);
  const backCol = new THREE.Color(backHex);
  const tmpCol = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let palmness = 0.5;
    if (mode === 'flat-z') {
      // Combine surface normal Z with vertex Z so even beveled rims grade smoothly
      const nz = norm.getZ(i);
      const pz = pos.getZ(i);
      const signal = nz * 0.78 + THREE.MathUtils.clamp(pz * 5.0, -1, 1) * 0.22;
      palmness = THREE.MathUtils.smoothstep(signal, -0.32, 0.32);
    } else {
      // Grip hand: normal pointing INWARD toward Y-axis is palm; OUTWARD away from Y-axis is back of hand!
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const nx = norm.getX(i);
      const nz = norm.getZ(i);
      const len = Math.hypot(px, pz) || 1;
      const dotOut = (px * nx + pz * nz) / len;
      palmness = THREE.MathUtils.smoothstep(-dotOut, -0.35, 0.35);
    }

    tmpCol.copy(backCol).lerp(palmCol, palmness);
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Build a smooth variable-radius organic tube with hemispherical rounded caps along any 3D curve.
 */
function createTaperedOrganicTube(
  curve: THREE.CatmullRomCurve3,
  radiusFn: (t: number) => number,
  tubularSegs = 28,
  radialSegs = 20,
  flattenScaleB = 0.88,
  capStart = true,
  capEnd = true,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const points = curve.getSpacedPoints(tubularSegs);

  const rings: { center: THREE.Vector3; N: THREE.Vector3; B: THREE.Vector3; r: number }[] = [];

  if (capStart) {
    const r0 = radiusFn(0);
    const t0 = frames.tangents[0];
    const capSteps = 4;
    for (let c = capSteps; c >= 1; c--) {
      const phi = (c / capSteps) * (Math.PI / 2);
      const scaleR = Math.cos(phi);
      const offset = -Math.sin(phi) * r0 * 0.78;
      rings.push({
        center: points[0].clone().addScaledVector(t0, offset),
        N: frames.normals[0],
        B: frames.binormals[0],
        r: Math.max(0.0005, r0 * scaleR),
      });
    }
  }

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    rings.push({
      center: points[i],
      N: frames.normals[i],
      B: frames.binormals[i],
      r: Math.max(0.0005, radiusFn(t)),
    });
  }

  if (capEnd) {
    const r1 = radiusFn(1);
    const t1 = frames.tangents[tubularSegs];
    const capSteps = 6;
    for (let c = 1; c <= capSteps; c++) {
      const phi = (c / capSteps) * (Math.PI / 2);
      const scaleR = Math.cos(phi);
      const offset = Math.sin(phi) * r1 * 0.92;
      rings.push({
        center: points[tubularSegs].clone().addScaledVector(t1, offset),
        N: frames.normals[tubularSegs],
        B: frames.binormals[tubularSegs],
        r: Math.max(0.0005, r1 * scaleR),
      });
    }
  }

  const ringCount = rings.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const { center, N, B, r } = rings[i];
    const vCoord = i / (ringCount - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta) * flattenScaleB;
      const vx = center.x + r * (cosT * N.x + sinT * B.x);
      const vy = center.y + r * (cosT * N.y + sinT * B.y);
      const vz = center.z + r * (cosT * N.z + sinT * B.z);
      positions.push(vx, vy, vz);
      uvs.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth single-shell sculpted finger with subtle natural cupping toward +Z (palm side)
 * and distinct two-tone palm (+Z) vs dorsal (-Z) coloring.
 */
function createSculptedFingerGeometry(length: number, baseR: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const yStart = -0.055;
  const totalLen = length - yStart;
  const domeStartT = 0.86;
  const shaftSteps = 22;

  pts.push(new THREE.Vector2(0.0005, yStart));
  pts.push(new THREE.Vector2(baseR * 1.04, yStart + 0.015));

  for (let i = 0; i <= shaftSteps; i++) {
    const t = (i / shaftSteps) * domeStartT;
    const y = yStart + t * totalLen;
    const taper = 1.03 - 0.23 * t;
    const pip = 0.032 * Math.exp(-Math.pow((t - 0.44) / 0.07, 2));
    const dip = 0.022 * Math.exp(-Math.pow((t - 0.73) / 0.06, 2));
    const r = baseR * (taper + pip + dip);
    pts.push(new THREE.Vector2(r, y));
  }

  const domeBaseY = yStart + domeStartT * totalLen;
  const domeHeight = length - domeBaseY;
  const domeBaseR = pts[pts.length - 1].x;
  const domeSteps = 8;
  for (let k = 1; k <= domeSteps; k++) {
    const phi = (k / domeSteps) * (Math.PI / 2);
    const r = Math.max(0.0005, domeBaseR * Math.cos(phi));
    const y = domeBaseY + domeHeight * Math.sin(phi);
    pts.push(new THREE.Vector2(r, y));
  }

  const geo = new THREE.LatheGeometry(pts, 26);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y - yStart) / totalLen, 0, 1);

    let nz = z * 0.87;
    // Gentle anatomical fingertip curve slightly toward palm (+Z) — reinforces palm vs back direction!
    nz += 0.038 * t * t;
    // Soft palmar fingerpad fullness on +Z near tip
    if (z > 0 && t > 0.72) {
      const pad = Math.exp(-Math.pow((t - 0.87) / 0.1, 2));
      nz += baseR * 0.13 * pad * (z / Math.max(baseR, 0.01));
    }
    pos.setXYZ(i, x, y, nz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return applyPalmBackVertexColors(geo, 'flat-z');
}

/**
 * Curved high-contrast realistic fingernail that hugs the dorsal (-Z) fingertip cleanly.
 */
function createCurvedNailGeometry(width: number, length: number, cylRadius: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const r = Math.min(hw * 0.72, hl * 0.55);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hl);
  shape.lineTo(hw - r, -hl);
  shape.quadraticCurveTo(hw, -hl, hw, -hl + r);
  shape.lineTo(hw, hl - r * 1.15);
  shape.quadraticCurveTo(hw, hl, 0, hl + r * 0.15);
  shape.quadraticCurveTo(-hw, hl, -hw, hl - r * 1.15);
  shape.lineTo(-hw, -hl + r);
  shape.quadraticCurveTo(-hw, -hl, -hw + r, -hl);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.006);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = x / cylRadius;
    const rad = cylRadius + z;
    const bx = Math.sin(angle) * rad;
    const bz = -(Math.cos(angle) * rad - cylRadius);
    const tipCurve = (y / Math.max(length, 0.01)) * (y / Math.max(length, 0.01)) * 0.008;
    pos.setXYZ(i, bx, y, bz + tipCurve);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Subtle curved horizontal finger-joint flexion crease band placed on the +Z (palm) side of a finger.
 */
function createFingerCreaseArcGeometry(radius: number): THREE.BufferGeometry {
  const segs = 12;
  const halfAngle = 0.82;
  const halfThick = 0.012;
  const rZ = radius * 0.89;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const a = -halfAngle + (2 * halfAngle * i) / segs;
    const x = Math.sin(a) * radius * 0.98;
    const z = Math.cos(a) * rZ + 0.005;
    positions.push(x, -halfThick, z);
    positions.push(x, halfThick, z);
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 2, k + 1);
    indices.push(k + 1, k + 2, k + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Single watertight organically sculpted palm with two-tone palm (+Z) vs dorsal (-Z) shading.
 */
function createSculptedPalmGeometry(thumbSide: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.29, -0.49);
  shape.quadraticCurveTo(0.0, -0.53, 0.29, -0.49);
  shape.bezierCurveTo(0.43, -0.42, 0.51, -0.26, 0.52, -0.11);
  shape.bezierCurveTo(0.51, 0.03, 0.45, 0.13, 0.44, 0.23);
  shape.bezierCurveTo(0.43, 0.33, 0.41, 0.40, 0.34, 0.44);
  shape.bezierCurveTo(0.24, 0.48, 0.15, 0.49, 0.06, 0.48);
  shape.bezierCurveTo(-0.04, 0.47, -0.13, 0.45, -0.21, 0.42);
  shape.bezierCurveTo(-0.30, 0.39, -0.37, 0.35, -0.41, 0.28);
  shape.bezierCurveTo(-0.45, 0.16, -0.45, -0.06, -0.40, -0.24);
  shape.bezierCurveTo(-0.37, -0.36, -0.34, -0.44, -0.29, -0.49);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.088,
    bevelSize: 0.066,
    bevelSegments: 7,
    curveSegments: 24,
  });
  geo.translate(0, 0, -0.03);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    if (z > 0) {
      // Palm (+Z): soft thenar mound, hypothenar pad, central palm hollow, distal palmar cushion
      const thenar = 0.062 * Math.exp(-((x - 0.25) ** 2 / 0.055 + (y + 0.19) ** 2 / 0.07));
      const hypo = 0.034 * Math.exp(-((x + 0.28) ** 2 / 0.035 + (y + 0.16) ** 2 / 0.07));
      const hollow = -0.026 * Math.exp(-(x ** 2 / 0.065 + (y - 0.02) ** 2 / 0.065));
      const padTop = 0.018 * Math.exp(-((y - 0.31) ** 2 / 0.022 + x ** 2 / 0.22));
      const weight = THREE.MathUtils.smoothstep(z, 0.01, 0.08);
      z += (thenar + hypo + hollow + padTop) * weight;
    } else {
      // Back of hand (-Z): smooth convex dorsal arch + distinct dorsal knuckle bumps!
      const dorsalArch = -0.034 * Math.exp(-(x ** 2 / 0.20 + (y - 0.02) ** 2 / 0.22));
      const k1 = -0.022 * Math.exp(-((x - 0.31) ** 2 / 0.008 + (y - 0.39) ** 2 / 0.009));
      const k2 = -0.024 * Math.exp(-((x - 0.10) ** 2 / 0.008 + (y - 0.42) ** 2 / 0.009));
      const k3 = -0.022 * Math.exp(-((x + 0.10) ** 2 / 0.008 + (y - 0.39) ** 2 / 0.009));
      const k4 = -0.018 * Math.exp(-((x + 0.30) ** 2 / 0.008 + (y - 0.34) ** 2 / 0.009));
      const weight = THREE.MathUtils.smoothstep(-z, 0.01, 0.08);
      z += (dorsalArch + k1 + k2 + k3 + k4) * weight;
    }
    pos.setZ(i, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  if (thumbSide === -1) {
    mirrorGeometryX(geo);
  }
  return applyPalmBackVertexColors(geo, 'flat-z');
}

/**
 * Smooth sculpted thumb rooted cleanly at the outer thenar edge (ZERO bulge through front palm!)
 * pointing strictly along 90° horizontal (+X / -X) with two-tone palm/dorsal shading.
 */
function createSculptedThumbGeometry(thumbSide: -1 | 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.49, -0.15, 0.002),
    new THREE.Vector3(0.60, -0.12, 0.008),
    new THREE.Vector3(0.75, -0.11, 0.014),
    new THREE.Vector3(0.94, -0.11, 0.020),
    new THREE.Vector3(1.12, -0.11, 0.024),
  ]);

  const geo = createTaperedOrganicTube(
    curve,
    (t) => {
      const ipContour = 0.008 * Math.exp(-Math.pow((t - 0.58) / 0.09, 2));
      return 0.124 - 0.024 * t + ipContour;
    },
    26,
    22,
    0.86,
    true,
    true,
  );

  if (thumbSide === -1) {
    mirrorGeometryX(geo);
  }
  return applyPalmBackVertexColors(geo, 'flat-z');
}

/**
 * Smooth tapered wrist with matching two-tone palm/dorsal coloring.
 */
function createSculptedWristGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0005, -0.98),
    new THREE.Vector2(0.325, -0.96),
    new THREE.Vector2(0.315, -0.80),
    new THREE.Vector2(0.305, -0.64),
    new THREE.Vector2(0.335, -0.48),
    new THREE.Vector2(0.365, -0.34),
    new THREE.Vector2(0.0005, -0.33),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.scale(1.12, 1.0, 0.60);
  geo.computeVertexNormals();
  return applyPalmBackVertexColors(geo, 'flat-z');
}

/**
 * Sleek Apple-Watch-style rounded silicone/ceramic teaching wristband.
 */
function createRoundedCuffGeometry(height = 0.45, radius = 0.365): THREE.BufferGeometry {
  const halfH = height * 0.5;
  const bevel = 0.055;
  const pts: THREE.Vector2[] = [];

  pts.push(new THREE.Vector2(radius * 0.80, -halfH));
  pts.push(new THREE.Vector2(radius - bevel * 0.4, -halfH));
  pts.push(new THREE.Vector2(radius, -halfH + bevel * 0.55));
  pts.push(new THREE.Vector2(radius + 0.008, -halfH + bevel));
  pts.push(new THREE.Vector2(radius + 0.012, 0));
  pts.push(new THREE.Vector2(radius + 0.008, halfH - bevel));
  pts.push(new THREE.Vector2(radius, halfH - bevel * 0.55));
  pts.push(new THREE.Vector2(radius - bevel * 0.4, halfH));
  pts.push(new THREE.Vector2(radius * 0.80, halfH));

  const geo = new THREE.LatheGeometry(pts, 40);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solid beveled curved palm shell for Right-Hand Grip (Ampere's screw rule) with radial inner/outer two-tone shading.
 */
function createGripPalmGeometry(gripRadius: number): THREE.BufferGeometry {
  const rIn = gripRadius + 0.03;
  const rOut = gripRadius + 0.23;
  const aStart = -1.78;
  const aEnd = -0.22;
  const arcSegs = 18;

  const shape = new THREE.Shape();
  for (let i = 0; i <= arcSegs; i++) {
    const a = aStart + ((aEnd - aStart) * i) / arcSegs;
    const px = Math.sin(a) * rOut;
    const py = Math.cos(a) * rOut;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  for (let i = arcSegs; i >= 0; i--) {
    const a = aStart + ((aEnd - aStart) * i) / arcSegs;
    const px = Math.sin(a) * rIn;
    const py = Math.cos(a) * rIn;
    shape.lineTo(px, py);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.60,
    bevelEnabled: true,
    bevelThickness: 0.095,
    bevelSize: 0.058,
    bevelSegments: 7,
    curveSegments: 18,
  });
  geo.translate(0, 0, -0.30);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);
    const yNorm = Math.min(1, Math.abs(sz) / 0.395);
    const pillow = 1 - 0.06 * yNorm * yNorm;
    pos.setXYZ(i, sx * pillow, sz, sy * pillow);
  }
  pos.needsUpdate = true;

  const attrNames = Object.keys(geo.attributes);
  for (const name of attrNames) {
    const attr = geo.attributes[name] as THREE.BufferAttribute;
    const itemSize = attr.itemSize;
    for (let i = 0; i < attr.count; i += 3) {
      for (let k = 0; k < itemSize; k++) {
        const i1 = (i + 1) * itemSize + k;
        const i2 = (i + 2) * itemSize + k;
        const tmp = attr.array[i1];
        (attr.array as Float32Array)[i1] = attr.array[i2];
        (attr.array as Float32Array)[i2] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return applyPalmBackVertexColors(geo, 'grip-radial');
}

function createCuffLabelTexture(text: string, bgColor: string, accentLight: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, accentLight);
  grad.addColorStop(0.5, bgColor);
  grad.addColorStop(1, bgColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fillRect(0, 22, canvas.width, 8);
  ctx.fillRect(0, canvas.height - 30, canvas.width, 8);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 56px -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.20)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillText(text, 256, 130);
  ctx.fillText(text, 768, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-clarity PALM-SIDE (+Z ONLY) overlay:
 * - Unmistakable classic anatomical palm crease lines (感情线, 智慧线, 生命线)
 * - Crisp target reticle + high-contrast「掌心」badge
 */
function createPalmDetailTexture(accentHex: string, thumbSide: -1 | 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // 1. Crisp, unmistakable anatomical palm crease lines (mirrored properly for left vs right hand!)
  ctx.save();
  if (thumbSide === -1) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  ctx.strokeStyle = 'rgba(138, 66, 38, 0.56)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  // Heart line (感情线 - upper palm curving up toward index/middle)
  ctx.beginPath();
  ctx.moveTo(64, 152);
  ctx.quadraticCurveTo(215, 168, 378, 118);
  ctx.stroke();
  // Head line (智慧线 - mid palm sweeping from thumb side toward hypothenar)
  ctx.beginPath();
  ctx.moveTo(426, 206);
  ctx.quadraticCurveTo(270, 224, 128, 254);
  ctx.stroke();
  // Life line (生命线 - deep curve cradling the thenar muscle pad on thumb side +X)
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(424, 212);
  ctx.quadraticCurveTo(308, 310, 326, 446);
  ctx.stroke();
  ctx.restore();

  // 2. Clean Apple-style optical target reticle for B_perp entering palm
  ctx.save();
  const discGrad = ctx.createRadialGradient(256, 256, 24, 256, 256, 158);
  discGrad.addColorStop(0, 'rgba(255,255,255,0.82)');
  discGrad.addColorStop(0.55, 'rgba(255,255,255,0.42)');
  discGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.arc(256, 256, 158, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 11;
  ctx.setLineDash([28, 16]);
  ctx.beginPath();
  ctx.arc(256, 256, 134, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.lineWidth = 6;
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.arc(256, 256, 82, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.fillStyle = accentHex;
  ctx.font = '800 66px -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeText('掌心', 256, 258);
  ctx.fillText('掌心', 256, 258);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-clarity BACK-OF-HAND (-Z ONLY) overlay:
 * - Four curved knuckle crest lines + radiating dorsal metacarpal tendon lines
 * - Clean understated「手背」badge so students NEVER confuse back of hand with palm!
 */
function createBackOfHandTexture(thumbSide: -1 | 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Back plane is rotated Y = PI so local +X points toward -X world
  ctx.save();
  if (thumbSide === 1) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }

  // 1. Subtle radiating dorsal metacarpal tendon lines from wrist toward the 4 knuckles
  const knucklePts = [
    { x: 112, y: 86 },
    { x: 204, y: 70 },
    { x: 300, y: 82 },
    { x: 392, y: 112 },
  ];
  ctx.strokeStyle = 'rgba(110, 56, 30, 0.34)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  for (const kp of knucklePts) {
    ctx.beginPath();
    ctx.moveTo(256 + (kp.x - 256) * 0.36, 430);
    ctx.quadraticCurveTo(256 + (kp.x - 256) * 0.72, 260, kp.x, kp.y + 24);
    ctx.stroke();

    // Knuckle highlight dome + crease arc
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 56, 30, 0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(kp.x, kp.y + 12, 24, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 2. Clean understated pill badge reading「手背」placed slightly toward wrist so central B arrow never covers the text!
  ctx.save();
  const bw = 186;
  const bh = 80;
  const bx = (512 - bw) / 2;
  const by = 296;
  ctx.fillStyle = 'rgba(72, 42, 26, 0.50)';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 41);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 245, 238, 0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 248, 242, 0.96)';
  ctx.font = '700 54px -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('手背', 256, by + bh / 2 + 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface HandStyle {
  baseEmissive: number;
  sheen: number;
  nail: number;
  cuffHex: string;
  cuffLightHex: string;
  cuffText: string;
  highlightHex: number;
}

function getHandStyle(pose: HandPoseType): HandStyle {
  if (pose === 'left-flat') {
    return {
      baseEmissive: 0x5c3420,
      sheen: 0xfff5ed,
      nail: 0xffffff,
      cuffHex: '#ea580c',
      cuffLightHex: '#fb923c',
      cuffText: '左手 · 判力',
      highlightHex: 0xf97316,
    };
  }
  if (pose === 'right-flat') {
    return {
      baseEmissive: 0x5c3420,
      sheen: 0xfff5ed,
      nail: 0xffffff,
      cuffHex: '#0284c7',
      cuffLightHex: '#38bdf8',
      cuffText: '右手 · 判电',
      highlightHex: 0x0ea5e9,
    };
  }
  return {
    baseEmissive: 0x5c3420,
    sheen: 0xfff5ed,
    nail: 0xffffff,
    cuffHex: '#0284c7',
    cuffLightHex: '#38bdf8',
    cuffText: '右手 · 安培',
    highlightHex: 0x0ea5e9,
  };
}

/**
 * Sculpted, unmistakable 3D Teaching Hand with crystal-clear PALM (+Z) vs BACK-OF-HAND (-Z) distinction:
 * - Natural two-tone vertex shading: bright luminous cream palm vs richer warm tanned back of hand
 * - Palm-only anatomical creases, finger-pad joint creases & crisp「掌心」target reticle
 * - Back-only bright porcelain fingernails, dorsal knuckle/tendon contours &「手背」badge
 * - Two-pass depth-prepass translucency eliminating internal X-ray seam artifacts
 */
export class TeachingHand3D {
  public readonly root: THREE.Group;
  public readonly pose: HandPoseType;
  private innerPivot: THREE.Group;
  private baseEmissiveColor: THREE.Color;
  private skinMat: THREE.MeshStandardMaterial;
  private thumbMat: THREE.MeshStandardMaterial;
  private fingersMat: THREE.MeshStandardMaterial;
  private nailMat: THREE.MeshStandardMaterial;
  private creaseMat: THREE.MeshBasicMaterial;
  private cuffMat: THREE.MeshStandardMaterial;
  private depthPrepassMat: THREE.MeshBasicMaterial;
  private depthPrepassMeshes: THREE.Mesh[] = [];
  private shadedOrganicMeshes: THREE.Mesh[] = [];
  private palmBadgeMat?: THREE.MeshBasicMaterial;
  private palmGlowMesh?: THREE.Mesh;
  private thumbGroup: THREE.Group;
  private fingersGroup: THREE.Group;
  private textures: THREE.Texture[] = [];

  constructor(pose: HandPoseType) {
    this.pose = pose;
    this.root = new THREE.Group();
    this.root.userData.isPooledHand = true;
    this.innerPivot = new THREE.Group();
    this.root.add(this.innerPivot);
    const style = getHandStyle(pose);
    this.baseEmissiveColor = new THREE.Color(style.baseEmissive);

    // Fast, smooth vertex-colored satin clay skin (MeshStandardMaterial avoids expensive dual-lobe clearcoat/sheen on mobile GPUs!)
    this.skinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: this.baseEmissiveColor.clone(),
      emissiveIntensity: 0.25,
      roughness: 0.48,
      metalness: 0.02,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });
    this.thumbMat = this.skinMat.clone();
    this.fingersMat = this.skinMat.clone();

    // Bright porcelain-white glossy fingernails so back-of-hand (-Z) is unmistakable!
    this.nailMat = new THREE.MeshStandardMaterial({
      color: style.nail,
      emissive: new THREE.Color(0x6b6058),
      emissiveIntensity: 0.34,
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
    });

    // Subtle warm-brown palm-side finger joint flexion crease lines (only visible on +Z palm side!)
    this.creaseMat = new THREE.MeshBasicMaterial({
      color: 0x9c5234,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    const cuffTex = createCuffLabelTexture(style.cuffText, style.cuffHex, style.cuffLightHex);
    this.textures.push(cuffTex);
    this.cuffMat = new THREE.MeshStandardMaterial({
      map: cuffTex,
      roughness: 0.36,
      metalness: 0.08,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
    });

    this.depthPrepassMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    this.thumbGroup = new THREE.Group();
    this.fingersGroup = new THREE.Group();

    if (pose === 'left-flat' || pose === 'right-flat') {
      this.buildFlatHand(pose === 'left-flat' ? -1 : 1, style);
    } else {
      this.buildGripHand(pose === 'right-grip-coil', style);
    }
  }

  private addOrganicMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    setup?: (m: THREE.Mesh) => void,
  ): THREE.Mesh {
    const prepass = new THREE.Mesh(geo, this.depthPrepassMat);
    prepass.renderOrder = 10;
    if (setup) setup(prepass);
    parent.add(prepass);
    this.depthPrepassMeshes.push(prepass);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 11;
    if (setup) setup(mesh);
    parent.add(mesh);
    this.shadedOrganicMeshes.push(mesh);
    return mesh;
  }

  private buildFlatHand(thumbSide: -1 | 1, style: HandStyle) {
    // 1. Single watertight sculpted organic palm (bright cream +Z palm, warmer tan -Z back)
    const palmGeo = createSculptedPalmGeometry(thumbSide);
    this.addOrganicMesh(this.innerPivot, palmGeo, this.skinMat);

    // PALM-ONLY (+Z) overlay: crisp palm creases + unclipped「掌心」target reticle
    const palmTex = createPalmDetailTexture(style.cuffHex, thumbSide);
    this.textures.push(palmTex);
    this.palmBadgeMat = new THREE.MeshBasicMaterial({
      map: palmTex,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.palmGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), this.palmBadgeMat);
    this.palmGlowMesh.position.set(0, -0.02, 0.168);
    this.palmGlowMesh.renderOrder = 13;
    this.innerPivot.add(this.palmGlowMesh);

    // BACK-ONLY (-Z) overlay: dorsal knuckle arches, tendons & clean「手背」badge
    const backTex = createBackOfHandTexture(thumbSide);
    this.textures.push(backTex);
    const backBadgeMat = new THREE.MeshBasicMaterial({
      map: backTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), backBadgeMat);
    backMesh.position.set(0, 0.0, -0.165);
    backMesh.rotation.y = Math.PI; // Faces strictly toward -Z!
    backMesh.renderOrder = 13;
    this.innerPivot.add(backMesh);

    // 2. Smooth tapered wrist + Apple-Watch-style rounded ceramic cuff
    const wristGeo = createSculptedWristGeometry();
    this.addOrganicMesh(this.innerPivot, wristGeo, this.skinMat);

    const cuffGeo = createRoundedCuffGeometry(0.45, 0.365);
    const cuff = new THREE.Mesh(cuffGeo, this.cuffMat);
    cuff.scale.set(1.16, 1.0, 0.65);
    cuff.position.set(0, -0.94, 0);
    cuff.rotation.y = Math.PI / 2;
    cuff.renderOrder = 12;
    this.innerPivot.add(cuff);

    // 3. Four continuous sculpted fingers held cleanly together along +Y
    const fingerSpecs = [
      { x: thumbSide * 0.315, yBase: 0.43, len: 0.88, r: 0.106 }, // Index
      { x: thumbSide * 0.105, yBase: 0.47, len: 0.98, r: 0.108 }, // Middle
      { x: -thumbSide * 0.105, yBase: 0.44, len: 0.90, r: 0.102 }, // Ring
      { x: -thumbSide * 0.305, yBase: 0.37, len: 0.73, r: 0.089 }, // Pinky
    ];

    for (const f of fingerSpecs) {
      const fNode = new THREE.Group();
      fNode.position.set(f.x, f.yBase, 0);

      const fingerGeo = createSculptedFingerGeometry(f.len, f.r);
      this.addOrganicMesh(fNode, fingerGeo, this.fingersMat);

      // Palm-side (+Z) finger joint flexion creases (PIP & DIP) — instantly signals palm side!
      const pipT = 0.43;
      const dipT = 0.71;
      for (const jt of [pipT, dipT]) {
        const yPos = f.len * jt;
        const rAtJoint = f.r * (1.02 - 0.22 * jt);
        const creaseGeo = createFingerCreaseArcGeometry(rAtJoint);
        const crease = new THREE.Mesh(creaseGeo, this.creaseMat);
        crease.position.set(0, yPos, 0.038 * jt * jt);
        crease.renderOrder = 13;
        fNode.add(crease);
      }

      // High-contrast bright white curved fingernail hugging the dorsal (-Z) fingertip!
      const nailW = f.r * 1.24;
      const nailL = f.len * 0.19;
      const nailGeo = createCurvedNailGeometry(nailW, nailL, f.r * 0.86);
      this.addOrganicMesh(fNode, nailGeo, this.nailMat, (m) => {
        m.position.set(0, f.len - nailL * 0.58, -f.r * 0.69 + 0.03);
      });

      this.fingersGroup.add(fNode);
    }
    this.innerPivot.add(this.fingersGroup);

    // 4. Seamless sculpted thumb sweeping out of thenar edge strictly along thumbSide * +X (90°)
    const thumbGeo = createSculptedThumbGeometry(thumbSide);
    this.addOrganicMesh(this.thumbGroup, thumbGeo, this.thumbMat);

    // Palm-side (+Z) thumb IP joint crease
    const tCreaseGeo = createFingerCreaseArcGeometry(0.112);
    const tCrease = new THREE.Mesh(tCreaseGeo, this.creaseMat);
    tCrease.position.set(thumbSide * 0.84, -0.11, 0.018);
    tCrease.rotation.z = -thumbSide * (Math.PI / 2);
    tCrease.renderOrder = 13;
    this.thumbGroup.add(tCrease);

    // High-contrast glossy white thumbnail clearly visible on the dorsal (-Z) side of thumb tip
    const tNailGeo = createCurvedNailGeometry(0.132, 0.19, 0.102);
    this.addOrganicMesh(this.thumbGroup, tNailGeo, this.nailMat, (m) => {
      m.position.set(thumbSide * 1.03, -0.11, -0.078);
      m.rotation.z = -thumbSide * (Math.PI / 2);
    });

    this.innerPivot.add(this.thumbGroup);
  }

  private buildGripHand(isCoil: boolean, style: HandStyle) {
    const gripRadius = isCoil ? 0.92 : 0.42;

    // 1. Solid beveled sculpted curved palm (pale inner grip surface, warmer tan outer dorsal hand!)
    const palmGeo = createGripPalmGeometry(gripRadius);
    this.addOrganicMesh(this.innerPivot, palmGeo, this.skinMat);

    // 2. Smooth connected wrist & clearly visible Apple-Blue teaching cuff extending to lower-left
    const wristGroup = new THREE.Group();
    const wAngle = -1.42;
    const wR = gripRadius + 0.18;
    wristGroup.position.set(Math.sin(wAngle) * wR - 0.18, -0.34, Math.cos(wAngle) * wR + 0.12);
    wristGroup.rotation.z = Math.PI / 2 - 0.42;
    wristGroup.rotation.x = 0.12;

    const wristGeo = createSculptedWristGeometry();
    this.addOrganicMesh(wristGroup, wristGeo, this.skinMat, (m) => {
      m.scale.setScalar(0.86);
      m.position.y = 0.24;
    });

    const cuffGeo = createRoundedCuffGeometry(0.44, 0.34);
    const cuff = new THREE.Mesh(cuffGeo, this.cuffMat);
    cuff.scale.set(1.12, 1.0, 0.68);
    cuff.position.y = -0.52;
    cuff.rotation.y = Math.PI / 2;
    cuff.renderOrder = 12;
    wristGroup.add(cuff);
    this.innerPivot.add(wristGroup);

    // 3. Four smoothly tapered curled fingers with inner/outer two-tone coloring + crisp dorsal nails
    const yLevels = [0.26, 0.085, -0.09, -0.26];
    const fingerRadii = [0.096, 0.10, 0.093, 0.082];
    const arcSpan = isCoil ? 2.48 : 3.35;
    const startAngle = -0.36;

    for (let fIdx = 0; fIdx < 4; fIdx++) {
      const y = yLevels[fIdx];
      const baseR = fingerRadii[fIdx];
      const pts: THREE.Vector3[] = [];
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const theta = startAngle + arcSpan * u;
        const rad = gripRadius + 0.12 - 0.03 * Math.sin(u * Math.PI);
        pts.push(new THREE.Vector3(Math.sin(theta) * rad, y, Math.cos(theta) * rad));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = applyPalmBackVertexColors(
        createTaperedOrganicTube(
          curve,
          (t) => {
            const taper = 1.04 - 0.24 * t;
            const pip = 0.03 * Math.exp(-Math.pow((t - 0.42) / 0.08, 2));
            const dip = 0.02 * Math.exp(-Math.pow((t - 0.74) / 0.07, 2));
            return baseR * (taper + pip + dip);
          },
          26,
          18,
          0.88,
          false,
          true,
        ),
        'grip-radial',
      );
      this.addOrganicMesh(this.fingersGroup, tubeGeo, this.fingersMat);

      const tipTheta = startAngle + arcSpan - 0.06;
      const tipRad = gripRadius + 0.12 - 0.03 * Math.sin(0.96 * Math.PI) + baseR * 0.72;
      const nailGeo = createCurvedNailGeometry(baseR * 1.18, baseR * 1.5, baseR * 0.9);
      this.addOrganicMesh(this.fingersGroup, nailGeo, this.nailMat, (m) => {
        m.position.set(Math.sin(tipTheta) * tipRad, y, Math.cos(tipTheta) * tipRad);
        const outDir = new THREE.Vector3(Math.sin(tipTheta), 0, Math.cos(tipTheta)).normalize();
        const tang = new THREE.Vector3(Math.cos(tipTheta), 0, -Math.sin(tipTheta)).normalize();
        const xAxis = new THREE.Vector3().crossVectors(tang, outDir.clone().negate()).normalize();
        const mat4 = new THREE.Matrix4().makeBasis(xAxis, tang, outDir.clone().negate());
        m.quaternion.setFromRotationMatrix(mat4);
      });
    }

    const arrowMat = new THREE.MeshPhysicalMaterial({
      color: style.highlightHex,
      emissive: style.highlightHex,
      emissiveIntensity: 0.35,
      roughness: 0.28,
      clearcoat: 0.3,
    });
    const tipTheta = startAngle + arcSpan + 0.20;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.26, 16), arrowMat);
    const arrowR = gripRadius + 0.13;
    cone.position.set(Math.sin(tipTheta) * arrowR, 0.01, Math.cos(tipTheta) * arrowR);
    const tang = new THREE.Vector3(Math.cos(tipTheta), 0, -Math.sin(tipTheta)).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
    cone.renderOrder = 12;
    this.fingersGroup.add(cone);

    this.innerPivot.add(this.fingersGroup);

    // 4. Seamless connected extended RIGHT THUMB (+Y)
    const tAng = -0.58;
    const tR = gripRadius + 0.14;
    const tx0 = Math.sin(tAng) * tR;
    const tz0 = Math.cos(tAng) * tR;
    const txTip = Math.sin(-0.42) * (gripRadius + 0.12);
    const tzTip = Math.cos(-0.42) * (gripRadius + 0.12);

    const thumbCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx0, 0.12, tz0),
      new THREE.Vector3((tx0 + txTip) * 0.5, 0.36, (tz0 + tzTip) * 0.5 + 0.03),
      new THREE.Vector3(txTip, 0.56, tzTip),
      new THREE.Vector3(txTip, 0.84, tzTip),
      new THREE.Vector3(txTip, 1.08, tzTip),
    ]);
    const thumbGeo = applyPalmBackVertexColors(
      createTaperedOrganicTube(
        thumbCurve,
        (t) => 0.122 - 0.025 * t + 0.038 * Math.exp(-Math.pow(t / 0.24, 2)),
        26,
        20,
        0.86,
        false,
        true,
      ),
      'grip-radial',
    );
    this.addOrganicMesh(this.thumbGroup, thumbGeo, this.thumbMat);

    const tNailGeo = createCurvedNailGeometry(0.106, 0.15, 0.096);
    this.addOrganicMesh(this.thumbGroup, tNailGeo, this.nailMat, (m) => {
      const dorsalDir = new THREE.Vector3(-0.78, 0, 0.62).normalize();
      m.position.set(txTip + dorsalDir.x * 0.078, 0.99, tzTip + dorsalDir.z * 0.078);
      const yAxis = new THREE.Vector3(0, 1, 0);
      const zAxis = dorsalDir.clone().negate();
      const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
      const mat4 = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
      m.quaternion.setFromRotationMatrix(mat4);
    });

    this.innerPivot.add(this.thumbGroup);
  }

  public setWristRoll(rollDeg: number) {
    const clamped = THREE.MathUtils.clamp(rollDeg, 0, 90);
    const twistRad = ((90 - clamped) * Math.PI) / 180;
    this.innerPivot.rotation.set(0, 0, 0);
    if (this.pose === 'left-flat') {
      this.innerPivot.rotation.y = -twistRad;
    } else if (this.pose === 'right-flat') {
      this.innerPivot.rotation.x = twistRad;
    } else {
      this.innerPivot.rotation.y = -twistRad * 0.55;
    }
  }

  public setTranslucent(translucent: boolean) {
    this.depthPrepassMeshes.forEach((m) => {
      m.visible = translucent;
    });
    this.shadedOrganicMeshes.forEach((m) => {
      m.renderOrder = translucent ? 11 : 0;
    });

    const op = translucent ? 0.84 : 1.0;
    const mats = [this.skinMat, this.thumbMat, this.fingersMat];
    for (const mat of mats) {
      mat.transparent = translucent;
      mat.opacity = op;
      mat.depthWrite = !translucent;
      mat.needsUpdate = true;
    }
    this.nailMat.transparent = translucent;
    this.nailMat.opacity = translucent ? 0.95 : 1.0;
    this.nailMat.depthWrite = !translucent;
    this.nailMat.needsUpdate = true;
  }

  public setTeachingStep(step: 1 | 2 | 3 | 4, timeSec = 0) {
    const pulse = 0.14 + 0.09 * Math.sin(timeSec * 4.5);
    this.skinMat.emissive.copy(this.baseEmissiveColor);
    this.skinMat.emissiveIntensity = 0.24;
    this.thumbMat.emissive.copy(this.baseEmissiveColor);
    this.thumbMat.emissiveIntensity = 0.24;
    this.fingersMat.emissive.copy(this.baseEmissiveColor);
    this.fingersMat.emissiveIntensity = 0.24;

    if (this.palmGlowMesh && this.palmBadgeMat) {
      this.palmBadgeMat.opacity = step === 2 ? 1.0 : step === 1 ? 0.92 : 0.84;
      const s = step === 2 ? 1.04 + 0.08 * Math.sin(timeSec * 5.0) : 1.0;
      this.palmGlowMesh.scale.set(s, s, 1);
    }

    if (this.pose === 'left-flat') {
      if (step === 2) {
        this.skinMat.emissive.setHex(0x38bdf8);
        this.skinMat.emissiveIntensity = 0.20 + pulse * 0.45;
      } else if (step === 3) {
        this.fingersMat.emissive.setHex(0x22c55e);
        this.fingersMat.emissiveIntensity = 0.22 + pulse * 0.6;
      } else if (step === 4) {
        this.thumbMat.emissive.setHex(0xf43f5e);
        this.thumbMat.emissiveIntensity = 0.24 + pulse * 0.65;
      }
    } else if (this.pose === 'right-flat') {
      if (step === 2) {
        this.skinMat.emissive.setHex(0x38bdf8);
        this.skinMat.emissiveIntensity = 0.20 + pulse * 0.45;
      } else if (step === 3) {
        this.thumbMat.emissive.setHex(0x22c55e);
        this.thumbMat.emissiveIntensity = 0.22 + pulse * 0.6;
      } else if (step === 4) {
        this.fingersMat.emissive.setHex(0xf43f5e);
        this.fingersMat.emissiveIntensity = 0.24 + pulse * 0.65;
      }
    } else {
      if (step === 3) {
        this.fingersMat.emissive.setHex(0x38bdf8);
        this.fingersMat.emissiveIntensity = 0.22 + pulse * 0.6;
      } else if (step === 4) {
        this.thumbMat.emissive.setHex(0xf43f5e);
        this.thumbMat.emissiveIntensity = 0.24 + pulse * 0.65;
      }
    }
  }

  public dispose() {
    this.textures.forEach((t) => t.dispose());
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geos.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => mats.add(m));
        } else {
          mats.add(obj.material);
        }
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }
}

const handPool: Record<HandPoseType, TeachingHand3D[]> = {
  'left-flat': [],
  'right-flat': [],
  'right-grip-wire': [],
  'right-grip-coil': [],
};

/**
 * Reuse cached sculpted 3D hands across angle/parameter updates so dragging Yaw/Pitch sliders
 * NEVER reconstructs ExtrudeGeometry / LatheGeometry / CanvasTextures!
 */
export function acquireTeachingHand(pose: HandPoseType): TeachingHand3D {
  const bucket = handPool[pose];
  const hand = bucket.pop() ?? new TeachingHand3D(pose);
  hand.root.position.set(0, 0, 0);
  hand.root.quaternion.identity();
  hand.root.scale.set(1, 1, 1);
  hand.root.visible = true;
  return hand;
}

export function releaseTeachingHand(hand: TeachingHand3D) {
  hand.root.parent?.remove(hand.root);
  const bucket = handPool[hand.pose];
  if (bucket.length < 3) {
    bucket.push(hand);
  } else {
    hand.dispose();
  }
}
