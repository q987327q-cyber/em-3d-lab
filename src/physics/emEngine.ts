import * as THREE from 'three';
import { CardinalDir, SandboxObject, SphericalDir } from '../types';

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function sphericalToVec3(dir: SphericalDir): THREE.Vector3 {
  const yaw = dir.yaw * DEG2RAD;
  const pitch = dir.pitch * DEG2RAD;
  const cosP = Math.cos(pitch);
  return new THREE.Vector3(
    cosP * Math.cos(yaw),
    Math.sin(pitch),
    cosP * Math.sin(yaw),
  ).normalize();
}

export function vec3ToSpherical(v: THREE.Vector3): SphericalDir {
  const n = v.clone().normalize();
  const pitch = Math.asin(THREE.MathUtils.clamp(n.y, -1, 1)) * RAD2DEG;
  const yaw = Math.atan2(n.z, n.x) * RAD2DEG;
  return {
    yaw: Math.round(yaw),
    pitch: Math.round(pitch),
  };
}

export function cardinalToSpherical(card: CardinalDir): SphericalDir {
  switch (card) {
    case '+X':
      return { yaw: 0, pitch: 0 };
    case '-X':
      return { yaw: 180, pitch: 0 };
    case '+Y':
      return { yaw: 0, pitch: 90 };
    case '-Y':
      return { yaw: 0, pitch: -90 };
    case '+Z':
      return { yaw: 90, pitch: 0 };
    case '-Z':
      return { yaw: -90, pitch: 0 };
  }
}

export function describeDirectionZh(v: THREE.Vector3): string {
  if (v.lengthSq() < 1e-6) return '零向量 (0)';
  const n = v.clone().normalize();
  const tol = 0.96;
  if (n.x > tol) return '水平向右 (+X)';
  if (n.x < -tol) return '水平向左 (-X)';
  if (n.y > tol) return '竖直向上 (+Y)';
  if (n.y < -tol) return '竖直向下 (-Y)';
  if (n.z > tol) return '垂直纸面向外 (⊙ +Z)';
  if (n.z < -tol) return '垂直纸面向里 (× -Z)';

  const parts: string[] = [];
  if (Math.abs(n.x) > 0.22) parts.push(n.x > 0 ? '右' : '左');
  if (Math.abs(n.y) > 0.22) parts.push(n.y > 0 ? '上' : '下');
  if (Math.abs(n.z) > 0.22) parts.push(n.z > 0 ? '外(⊙)' : '里(×)');
  const label = parts.length > 0 ? `斜向${parts.join('')}` : '三维斜向';
  return `${label} (${n.x.toFixed(2)}, ${n.y.toFixed(2)}, ${n.z.toFixed(2)})`;
}

export interface CrossDecomp {
  /** Unit vector along A (I_eff or v) */
  aUnit: THREE.Vector3;
  /** Unit vector along B */
  bUnit: THREE.Vector3;
  /** Component of B perpendicular to A */
  bPerp: THREE.Vector3;
  /** Component of B parallel to A */
  bParallel: THREE.Vector3;
  /** Component of A perpendicular to B */
  aPerp: THREE.Vector3;
  /** Exact cross product aUnit x bUnit */
  cross: THREE.Vector3;
  /** Unit direction of cross product (zero if parallel) */
  resultUnit: THREE.Vector3;
  /** Angle between A and B in degrees [0..180] */
  angleDeg: number;
  /** sin(theta) in [0..1] */
  sinTheta: number;
  /** True when A and B are nearly parallel/antiparallel */
  isParallel: boolean;
}

export function computeCrossDecomp(
  aVec: THREE.Vector3,
  bVec: THREE.Vector3,
): CrossDecomp {
  const aUnit = aVec.lengthSq() > 1e-8 ? aVec.clone().normalize() : new THREE.Vector3(1, 0, 0);
  const bUnit = bVec.lengthSq() > 1e-8 ? bVec.clone().normalize() : new THREE.Vector3(0, 0, -1);

  const dot = THREE.MathUtils.clamp(aUnit.dot(bUnit), -1, 1);
  const angleRad = Math.acos(dot);
  const angleDeg = angleRad * RAD2DEG;
  const sinTheta = Math.sin(angleRad);

  const bParallel = aUnit.clone().multiplyScalar(dot);
  const bPerp = bUnit.clone().sub(bParallel);
  const aParallel = bUnit.clone().multiplyScalar(dot);
  const aPerp = aUnit.clone().sub(aParallel);

  const cross = new THREE.Vector3().crossVectors(aUnit, bUnit);
  const isParallel = sinTheta < 0.045;
  const resultUnit = isParallel ? new THREE.Vector3(0, 0, 0) : cross.clone().normalize();

  return {
    aUnit,
    bUnit,
    bPerp,
    bParallel,
    aPerp,
    cross,
    resultUnit,
    angleDeg,
    sinTheta,
    isParallel,
  };
}

/**
 * Orthonormal rotation matrix for Left Hand Flat Pose (安培力 / 洛伦兹力):
 * Local frame:
 *   +Y = four fingers (I_eff = I or sign(q)*v)
 *   +Z = palm outward normal (-B_perp), so B enters palm along -Z
 *   -X = LEFT THUMB = F = I_eff x B
 *   +X = Y x Z = -F (right-handed matrix, det = +1)
 */
export function buildLeftHandQuaternion(
  fingersDir: THREE.Vector3,
  bVec: THREE.Vector3,
): THREE.Quaternion | null {
  const decomp = computeCrossDecomp(fingersDir, bVec);
  if (decomp.isParallel) return null;

  const localY = decomp.aUnit.clone().normalize();
  const localZ = decomp.bPerp.clone().normalize().negate(); // palm faces incoming B
  const localX = new THREE.Vector3().crossVectors(localY, localZ).normalize();
  // Re-orthogonalize Z for numerical cleanliness
  localZ.crossVectors(localX, localY).normalize();

  const mat = new THREE.Matrix4().makeBasis(localX, localY, localZ);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

/**
 * Orthonormal rotation matrix for Right Hand Flat Pose (右手定则 · 切割磁感线):
 * Local frame:
 *   +X = RIGHT THUMB = v_perp (conductor motion)
 *   +Z = palm outward normal (-B_perp), so B enters palm along -Z
 *   +Y = four fingers = Z x X = (-B_perp) x v_perp = v_perp x B_perp = E_ind / I_ind
 */
export function buildRightHandFlatQuaternion(
  velDir: THREE.Vector3,
  bVec: THREE.Vector3,
): THREE.Quaternion | null {
  const decomp = computeCrossDecomp(velDir, bVec);
  if (decomp.isParallel) return null;

  const localZ = decomp.bPerp.clone().normalize().negate();
  const localX = decomp.aPerp.clone().normalize();
  const localY = new THREE.Vector3().crossVectors(localZ, localX).normalize();
  localZ.crossVectors(localX, localY).normalize();

  const mat = new THREE.Matrix4().makeBasis(localX, localY, localZ);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

/**
 * Orthonormal rotation matrix for Right Hand Grip Pose (安培定则 · 右手螺旋):
 * Local frame:
 *   +Y = extended RIGHT THUMB (current I for wire, or internal B/N-pole for loop/solenoid)
 *   Four fingers curl in right-hand sense around +Y (from +Z -> +X -> -Z -> -X).
 */
export function buildRightHandGripQuaternion(
  thumbAxis: THREE.Vector3,
  preferredPalmOut?: THREE.Vector3,
): THREE.Quaternion {
  const localY = thumbAxis.clone().normalize();
  const fallbackRef =
    preferredPalmOut && Math.abs(preferredPalmOut.clone().normalize().dot(localY)) < 0.95
      ? preferredPalmOut.clone().normalize()
      : Math.abs(localY.z) < 0.9
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(1, 0, 0);

  const localX = new THREE.Vector3().crossVectors(localY, fallbackRef).normalize();
  const localZ = new THREE.Vector3().crossVectors(localX, localY).normalize();

  const mat = new THREE.Matrix4().makeBasis(localX, localY, localZ);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

/**
 * Compute a natural first-person camera pose looking from behind the wrist
 * toward the palm/fingers so the hand on screen matches the student's own raised hand.
 */
export function computeFirstPersonCameraForHand(
  handPos: THREE.Vector3,
  handQuat: THREE.Quaternion,
  isGrip = false,
): { position: THREE.Vector3; target: THREE.Vector3 } {
  // From behind wrist (-Y) and slightly towards the palm (+Z) so student sees palm & fingers naturally
  const localCam = isGrip
    ? new THREE.Vector3(-1.3, -2.4, 3.6)
    : new THREE.Vector3(0.0, -2.8, 3.8);
  const localTarget = isGrip
    ? new THREE.Vector3(0.0, 0.35, 0.0)
    : new THREE.Vector3(0.0, 0.45, 0.0);

  const worldCam = localCam.clone().applyQuaternion(handQuat).add(handPos);
  const worldTarget = localTarget.clone().applyQuaternion(handQuat).add(handPos);
  return { position: worldCam, target: worldTarget };
}

/** Build an orthonormal basis around a unit axis `u` */
export function makePerpBasis(u: THREE.Vector3): { t1: THREE.Vector3; t2: THREE.Vector3 } {
  const n = u.clone().normalize();
  const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(n, ref).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
  return { t1, t2 };
}

/**
 * Exact Infinite Straight Wire magnetic field (Ampère's Law: B ∝ I / ρ, translation-invariant along axis)
 */
export function fieldOfInfiniteWire(
  r: THREE.Vector3,
  pointOnLine: THREE.Vector3,
  dirUnit: THREE.Vector3,
  current: number,
): THREE.Vector3 {
  const diff = r.clone().sub(pointOnLine);
  const axial = diff.dot(dirUnit);
  const rho = diff.addScaledVector(dirUnit, -axial);
  const rhoSq = rho.lengthSq() + 0.09;
  const cross = new THREE.Vector3().crossVectors(dirUnit, rho);
  return cross.multiplyScalar((1.65 * current) / rhoSq);
}

/**
 * Finite straight wire Biot-Savart magnetic field at point `r`
 */
export function fieldOfStraightWire(
  r: THREE.Vector3,
  center: THREE.Vector3,
  dirUnit: THREE.Vector3,
  length: number,
  current: number,
): THREE.Vector3 {
  const segments = 14;
  const dlScalar = length / segments;
  const dl = dirUnit.clone().multiplyScalar(dlScalar);
  const b = new THREE.Vector3();
  const softenSq = 0.09;

  for (let i = 0; i < segments; i++) {
    const frac = (i + 0.5) / segments - 0.5;
    const segPos = center.clone().addScaledVector(dirUnit, frac * length);
    const diff = r.clone().sub(segPos);
    const distSq = diff.lengthSq() + softenSq;
    const dist = Math.sqrt(distSq);
    const cross = new THREE.Vector3().crossVectors(dl, diff);
    b.addScaledVector(cross, (0.38 * current) / (distSq * dist));
  }
  return b;
}

/**
 * Circular current loop Biot-Savart magnetic field at point `r`.
 * `axisUnit` is the right-hand magnetic dipole / N-pole axis (thumb direction when fingers follow I).
 */
export function fieldOfCurrentLoop(
  r: THREE.Vector3,
  center: THREE.Vector3,
  axisUnit: THREE.Vector3,
  radius: number,
  current: number,
  segments = 24,
): THREE.Vector3 {
  const { t1, t2 } = makePerpBasis(axisUnit);
  const b = new THREE.Vector3();
  const dTheta = (Math.PI * 2) / segments;
  const softenSq = 0.08;

  for (let i = 0; i < segments; i++) {
    const theta = (i + 0.5) * dTheta;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Point on ring: center + R*(cos*t1 + sin*t2)
    // Right-hand tangent around axisUnit = d/dtheta = R*(-sin*t1 + cos*t2)
    // Check: (t1) x (t2) = axisUnit? Let's verify: t1 = axis x ref, t2 = axis x t1 => t1 x t2 = axis! YES!
    const p = center
      .clone()
      .addScaledVector(t1, radius * cosT)
      .addScaledVector(t2, radius * sinT);
    const dl = t1
      .clone()
      .multiplyScalar(-radius * sinT * dTheta)
      .addScaledVector(t2, radius * cosT * dTheta);

    const diff = r.clone().sub(p);
    const distSq = diff.lengthSq() + softenSq;
    const dist = Math.sqrt(distSq);
    const cross = new THREE.Vector3().crossVectors(dl, diff);
    b.addScaledVector(cross, (0.28 * current) / (distSq * dist));
  }
  return b;
}

/**
 * Solenoid magnetic field modeled as a coaxial stack of Biot-Savart loops.
 */
export function fieldOfSolenoid(
  r: THREE.Vector3,
  center: THREE.Vector3,
  axisUnit: THREE.Vector3,
  radius: number,
  length: number,
  current: number,
  turns = 7,
): THREE.Vector3 {
  const b = new THREE.Vector3();
  for (let i = 0; i < turns; i++) {
    const frac = turns > 1 ? i / (turns - 1) - 0.5 : 0;
    const loopCenter = center.clone().addScaledVector(axisUnit, frac * length);
    b.add(fieldOfCurrentLoop(r, loopCenter, axisUnit, radius, current * 0.42, 18));
  }
  return b;
}

/**
 * Compute superposed magnetic field at point `r` from all SandboxObjects (optionally excluding `excludeId`).
 */
export function computeSandboxBField(
  r: THREE.Vector3,
  objects: SandboxObject[],
  excludeId?: string,
): THREE.Vector3 {
  const total = new THREE.Vector3();

  for (const obj of objects) {
    if (obj.id === excludeId) continue;
    const pos = new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z);
    const dir = sphericalToVec3(obj.direction);

    if (obj.kind === 'uniform-field') {
      const half = obj.size;
      if (
        Math.abs(r.x - pos.x) <= half &&
        Math.abs(r.y - pos.y) <= half &&
        Math.abs(r.z - pos.z) <= half
      ) {
        total.addScaledVector(dir, obj.magnitude);
      }
    } else if (obj.kind === 'wire') {
      if (obj.infinite) {
        total.add(fieldOfInfiniteWire(r, pos, dir, obj.magnitude * obj.chargeSign));
      } else {
        total.add(
          fieldOfStraightWire(r, pos, dir, obj.size * 2.4, obj.magnitude * obj.chargeSign),
        );
      }
    } else if (obj.kind === 'loop') {
      total.add(
        fieldOfCurrentLoop(r, pos, dir, obj.size * 0.9, obj.magnitude * obj.chargeSign),
      );
    } else if (obj.kind === 'solenoid') {
      total.add(
        fieldOfSolenoid(
          r,
          pos,
          dir,
          obj.size * 0.58,
          obj.size * 2.1,
          obj.magnitude * obj.chargeSign,
        ),
      );
    }
  }
  return total;
}
