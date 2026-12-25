import * as THREE from 'three';
import { HandPoseType } from '../types';

function createCuffLabelTexture(text: string, bgColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top/bottom white trim
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(0, 0, canvas.width, 8);
  ctx.fillRect(0, canvas.height - 8, canvas.width, 8);

  // Repeat label twice around cylinder so it's readable from both palm & back sides
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 66);
  ctx.fillText(text, 384, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPalmRingTexture(color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Outer dashed target ring
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.setLineDash([20, 12]);
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // Inner solid ring
  ctx.setLineDash([]);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 52, 0, Math.PI * 2);
  ctx.stroke();

  // Center text
  ctx.fillStyle = color;
  ctx.font = 'bold 42px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('掌心', 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface HandStyle {
  skin: number;
  skinEmissive: number;
  nail: number;
  cuffHex: string;
  cuffText: string;
  highlightHex: number;
}

function getHandStyle(pose: HandPoseType): HandStyle {
  if (pose === 'left-flat') {
    return {
      skin: 0xf4b692,
      skinEmissive: 0x3b1506,
      nail: 0xfff1e6,
      cuffHex: '#ea580c',
      cuffText: '左手 · 判力',
      highlightHex: 0xf97316,
    };
  }
  if (pose === 'right-flat') {
    return {
      skin: 0x9bd5f7,
      skinEmissive: 0x082a45,
      nail: 0xeff8ff,
      cuffHex: '#0284c7',
      cuffText: '右手 · 判电',
      highlightHex: 0x0ea5e9,
    };
  }
  return {
    skin: 0x9bd5f7,
    skinEmissive: 0x082a45,
    nail: 0xeff8ff,
    cuffHex: '#0284c7',
    cuffText: '右手 · 安培',
    highlightHex: 0x0ea5e9,
  };
}

/**
 * Procedural articulated 3D Teaching Hand with crystal-clear anatomy:
 * - Distinct palm (+Z) vs back of hand (-Z, with fingernails & knuckle joints)
 * - Colored wrist cuff with readable Chinese badge on both sides
 * - Exact physics coordinate frame:
 *   - `left-flat`:  +Y = 4 fingers (I_eff), +Z = palm normal (-B_perp), -X = LEFT THUMB (F)
 *   - `right-flat`: +Y = 4 fingers (I_ind), +Z = palm normal (-B_perp), +X = RIGHT THUMB (v)
 *   - `right-grip-wire` / `right-grip-coil`: +Y = extended RIGHT THUMB, 4 fingers curl right-handed around +Y
 */
export class TeachingHand3D {
  public readonly root: THREE.Group;
  private innerPivot: THREE.Group;
  private pose: HandPoseType;
  private skinMat: THREE.MeshStandardMaterial;
  private thumbMat: THREE.MeshStandardMaterial;
  private fingersMat: THREE.MeshStandardMaterial;
  private nailMat: THREE.MeshStandardMaterial;
  private cuffMat: THREE.MeshStandardMaterial;
  private palmBadgeMat?: THREE.MeshBasicMaterial;
  private palmGlowMesh?: THREE.Mesh;
  private thumbGroup: THREE.Group;
  private fingersGroup: THREE.Group;
  private textures: THREE.Texture[] = [];

  constructor(pose: HandPoseType) {
    this.pose = pose;
    this.root = new THREE.Group();
    this.innerPivot = new THREE.Group();
    this.root.add(this.innerPivot);
    const style = getHandStyle(pose);

    this.skinMat = new THREE.MeshStandardMaterial({
      color: style.skin,
      roughness: 0.48,
      metalness: 0.04,
      transparent: true,
      opacity: 0.78,
    });
    this.thumbMat = this.skinMat.clone();
    this.fingersMat = this.skinMat.clone();
    this.nailMat = new THREE.MeshStandardMaterial({
      color: style.nail,
      roughness: 0.25,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
    });

    const cuffTex = createCuffLabelTexture(style.cuffText, style.cuffHex);
    this.textures.push(cuffTex);
    this.cuffMat = new THREE.MeshStandardMaterial({
      map: cuffTex,
      roughness: 0.4,
      metalness: 0.08,
      transparent: true,
      opacity: 0.96,
    });

    this.thumbGroup = new THREE.Group();
    this.fingersGroup = new THREE.Group();

    if (pose === 'left-flat' || pose === 'right-flat') {
      this.buildFlatHand(pose === 'left-flat' ? -1 : 1, style);
    } else {
      this.buildGripHand(pose === 'right-grip-coil', style);
    }
  }

  private addFingerSegment(
    parent: THREE.Object3D,
    radiusBottom: number,
    radiusTop: number,
    length: number,
    yStart: number,
    mat: THREE.Material,
  ) {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusTop, radiusBottom, length, 14),
      mat,
    );
    cyl.position.y = yStart + length / 2;
    parent.add(cyl);

    const joint = new THREE.Mesh(new THREE.SphereGeometry(radiusTop * 1.03, 12, 10), mat);
    joint.position.y = yStart + length;
    parent.add(joint);
  }

  private buildFlatHand(thumbSide: -1 | 1, style: HandStyle) {
    // 1. Sculpted rounded palm centered at (0, 0, 0)
    const palmGeo = new THREE.BoxGeometry(0.96, 1.02, 0.22, 4, 4, 2);
    // Softly round edges by slightly scaling outer vertices
    const pos = palmGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const edgeFactor = Math.max(Math.abs(vx) / 0.48, Math.abs(vy) / 0.51);
      if (edgeFactor > 0.8) {
        pos.setZ(i, vz * 0.72);
      }
      if (vy < -0.35) {
        pos.setX(i, vx * 0.86);
      }
    }
    palmGeo.computeVertexNormals();
    const palmMesh = new THREE.Mesh(palmGeo, this.skinMat);
    palmMesh.position.set(0, -0.02, 0);
    this.innerPivot.add(palmMesh);

    // Thenar muscle pad on palm (+Z) near thumb base for clear anatomical realism
    const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), this.skinMat);
    thenar.scale.set(1.0, 1.35, 0.58);
    thenar.position.set(thumbSide * 0.28, -0.22, 0.08);
    this.innerPivot.add(thenar);

    // Palm target ring badge on +Z face (clearly shows where B enters palm!)
    const palmTex = createPalmRingTexture(style.cuffHex);
    this.textures.push(palmTex);
    this.palmBadgeMat = new THREE.MeshBasicMaterial({
      map: palmTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.palmGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), this.palmBadgeMat);
    this.palmGlowMesh.position.set(0, 0.02, 0.13);
    this.innerPivot.add(this.palmGlowMesh);

    // 2. Wrist & labeled cuff at -Y
    const wrist = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.35, 0.34, 20),
      this.skinMat,
    );
    wrist.scale.set(1.18, 1.0, 0.58);
    wrist.position.set(0, -0.64, 0);
    this.innerPivot.add(wrist);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.4, 0.44, 28, 1, false),
      this.cuffMat,
    );
    cuff.scale.set(1.22, 1.0, 0.64);
    cuff.position.set(0, -0.96, 0);
    // Align text to face +Z and -Z cleanly
    cuff.rotation.y = Math.PI / 2;
    this.innerPivot.add(cuff);

    // 3. Four straight fingers pointing strictly along +Y
    // Index is closest to thumbSide, Pinky is farthest
    const fingerSpecs = [
      { x: thumbSide * 0.34, len: 0.88, r: 0.095 }, // Index
      { x: thumbSide * 0.11, len: 0.98, r: 0.098 }, // Middle
      { x: -thumbSide * 0.12, len: 0.90, r: 0.092 }, // Ring
      { x: -thumbSide * 0.34, len: 0.72, r: 0.080 }, // Pinky
    ];

    for (const f of fingerSpecs) {
      const fNode = new THREE.Group();
      fNode.position.set(f.x, 0.48, 0);

      // Base knuckle (prominent on back of hand -Z)
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(f.r * 1.12, 12, 10), this.fingersMat);
      knuckle.position.set(0, 0, -0.02);
      fNode.add(knuckle);

      // 3 phalanges
      const l1 = f.len * 0.44;
      const l2 = f.len * 0.31;
      const l3 = f.len * 0.25;
      this.addFingerSegment(fNode, f.r, f.r * 0.92, l1, 0, this.fingersMat);
      this.addFingerSegment(fNode, f.r * 0.92, f.r * 0.84, l2, l1, this.fingersMat);
      this.addFingerSegment(fNode, f.r * 0.84, f.r * 0.74, l3, l1 + l2, this.fingersMat);

      // Crisp fingernail on BACK of fingertip (-Z) so back vs palm is unmistakable!
      const nail = new THREE.Mesh(
        new THREE.BoxGeometry(f.r * 1.25, l3 * 0.82, 0.025),
        this.nailMat,
      );
      nail.position.set(0, l1 + l2 + l3 * 0.56, -f.r * 0.72);
      fNode.add(nail);

      this.fingersGroup.add(fNode);
    }
    this.innerPivot.add(this.fingersGroup);

    // 4. Extended Thumb pointing strictly at 90 degrees along `thumbSide * X`!
    // Left hand: thumbSide = -1 -> points along -X (= F!)
    // Right hand: thumbSide = +1 -> points along +X (= v!)
    const tPivot = new THREE.Group();
    tPivot.position.set(thumbSide * 0.44, -0.14, 0.02);
    // Rotate so local +Y of thumb points along `thumbSide * +X`
    tPivot.rotation.z = -thumbSide * (Math.PI / 2);

    const tBase = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), this.thumbMat);
    tPivot.add(tBase);
    this.addFingerSegment(tPivot, 0.13, 0.115, 0.36, 0, this.thumbMat);
    this.addFingerSegment(tPivot, 0.115, 0.098, 0.32, 0.36, this.thumbMat);

    // Thumbnail on back of thumb (-Z)
    const tNail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.028), this.nailMat);
    tNail.position.set(0, 0.56, -0.095);
    tPivot.add(tNail);

    this.thumbGroup.add(tPivot);
    this.innerPivot.add(this.thumbGroup);
  }

  private buildGripHand(isCoil: boolean, style: HandStyle) {
    // Right-hand grip around +Y axis:
    // Four fingers wrap in right-hand curl around +Y:
    // angle theta increases from +Z (0) -> +X (pi/2) -> -Z (pi) -> -X (3pi/2)
    // Wait: check cross product of radius (0,0,1) and tangent (1,0,0): (0,0,1) x (1,0,0) = (0,+1,0) = +Y!
    const gripRadius = isCoil ? 0.92 : 0.42;

    // Palm base positioned around angle ~ -0.7 rad (back-left side of cylinder)
    const palmArc = new THREE.Group();
    const palmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(gripRadius + 0.16, gripRadius + 0.16, 0.86, 20, 1, true, -1.65, 1.55),
      this.skinMat,
    );
    palmMesh.material = this.skinMat.clone();
    (palmMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    palmArc.add(palmMesh);

    // Solid outer palm pad
    const palmPad = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.82, 0.68), this.skinMat);
    palmPad.position.set(-gripRadius - 0.12, -0.04, 0.18);
    palmPad.rotation.y = 0.25;
    palmArc.add(palmPad);
    this.innerPivot.add(palmArc);

    // Wrist & cuff extending to -X / +Z side
    const wristGroup = new THREE.Group();
    wristGroup.position.set(-gripRadius - 0.58, -0.35, 0.22);
    wristGroup.rotation.z = Math.PI / 2 - 0.35;
    wristGroup.rotation.x = 0.2;

    const wrist = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.32, 0.45, 18),
      this.skinMat,
    );
    wrist.scale.set(1.1, 1.0, 0.68);
    wristGroup.add(wrist);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.37, 0.44, 24),
      this.cuffMat,
    );
    cuff.scale.set(1.15, 1.0, 0.72);
    cuff.position.y = -0.36;
    wristGroup.add(cuff);
    this.innerPivot.add(wristGroup);

    // Four curved fingers wrapping in right-hand sense around +Y!
    const yLevels = [0.28, 0.08, -0.12, -0.32];
    const fingerRadii = [0.092, 0.095, 0.09, 0.078];
    const arcSpan = isCoil ? 2.45 : 3.35;
    const startAngle = -0.35; // starts near +Z and curls toward +X -> -Z -> -X

    for (let fIdx = 0; fIdx < 4; fIdx++) {
      const y = yLevels[fIdx];
      const r = fingerRadii[fIdx];
      const pts: THREE.Vector3[] = [];
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const theta = startAngle + (arcSpan * s) / steps;
        const rad = gripRadius + (s === 0 ? 0.12 : 0.06);
        pts.push(new THREE.Vector3(Math.sin(theta) * rad, y, Math.cos(theta) * rad));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, r, 10, false), this.fingersMat);
      this.fingersGroup.add(tube);

      // Rounded fingertip cap + nail on outer rim
      const tip = pts[pts.length - 1];
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.98, 10, 10), this.fingersMat);
      cap.position.copy(tip);
      this.fingersGroup.add(cap);

      const outDir = new THREE.Vector3(tip.x, 0, tip.z).normalize();
      const nail = new THREE.Mesh(new THREE.SphereGeometry(r * 0.65, 8, 8), this.nailMat);
      nail.scale.set(1.0, 0.8, 0.4);
      nail.position.copy(tip).addScaledVector(outDir, r * 0.62);
      this.fingersGroup.add(nail);
    }

    // Add curved directional chevron arrows outside the curled fingers to emphasize curl sense!
    const arrowMat = new THREE.MeshStandardMaterial({
      color: style.highlightHex,
      emissive: style.highlightHex,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });
    const tipTheta = startAngle + arcSpan + 0.16;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 12), arrowMat);
    const arrowR = gripRadius + 0.12;
    cone.position.set(Math.sin(tipTheta) * arrowR, 0.02, Math.cos(tipTheta) * arrowR);
    // Tangent along increasing theta: (cos(theta), 0, -sin(theta))
    const tang = new THREE.Vector3(Math.cos(tipTheta), 0, -Math.sin(tipTheta)).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
    this.fingersGroup.add(cone);

    this.innerPivot.add(this.fingersGroup);

    // Extended RIGHT THUMB pointing straight up along +Y!
    const thumbPivot = new THREE.Group();
    thumbPivot.position.set(-gripRadius * 0.45, 0.35, gripRadius * 0.88);
    const tBase = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), this.thumbMat);
    thumbPivot.add(tBase);
    this.addFingerSegment(thumbPivot, 0.125, 0.11, 0.42, 0, this.thumbMat);
    this.addFingerSegment(thumbPivot, 0.11, 0.095, 0.38, 0.42, this.thumbMat);

    const tNail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.03), this.nailMat);
    tNail.position.set(0, 0.64, 0.095);
    thumbPivot.add(tNail);

    this.thumbGroup.add(thumbPivot);
    this.innerPivot.add(this.thumbGroup);
  }

  /**
   * Animate wrist roll from 0° (pre-twist, fingers aligned with I/v, palm sideways)
   * to 90° (palm squarely catching B_perp, thumb pointing along F).
   */
  public setWristRoll(rollDeg: number) {
    const clamped = THREE.MathUtils.clamp(rollDeg, 0, 90);
    const twistRad = ((90 - clamped) * Math.PI) / 180;
    this.innerPivot.rotation.set(0, 0, 0);
    if (this.pose === 'left-flat') {
      // Rotate around four-finger axis (+Y) so fingers stay locked to I while palm swings 90° into B_perp
      this.innerPivot.rotation.y = -twistRad;
    } else if (this.pose === 'right-flat') {
      // Rotate around right-thumb axis (+X) so thumb stays locked to v while palm swings 90° into B_perp
      this.innerPivot.rotation.x = twistRad;
    } else {
      this.innerPivot.rotation.y = -twistRad * 0.55;
    }
  }

  public setTranslucent(translucent: boolean) {
    const op = translucent ? 0.64 : 0.96;
    this.skinMat.opacity = op;
    this.thumbMat.opacity = op;
    this.fingersMat.opacity = op;
    this.nailMat.opacity = translucent ? 0.78 : 1.0;
    this.skinMat.depthWrite = !translucent;
    this.thumbMat.depthWrite = !translucent;
    this.fingersMat.depthWrite = !translucent;
  }

  /**
   * Highlight anatomical parts according to 4-step teaching flow:
   * - step 1: Decompose oblique B -> B_perp + B_parallel (palm target softly visible for reference)
   * - step 2: Palm / Grip emphasized (B_perp enters palm perpendicularly!)
   * - step 3: Four fingers (left-hand) / Thumb (right-hand flat) / Curl emphasized
   * - step 4: Result finger (Thumb for left-hand, Four fingers for right-hand) glows vividly!
   */
  public setTeachingStep(step: 1 | 2 | 3 | 4, timeSec = 0) {
    const pulse = 0.28 + 0.18 * Math.sin(timeSec * 5.0);
    const baseEmissive = new THREE.Color(0x000000);
    this.skinMat.emissive.copy(baseEmissive);
    this.skinMat.emissiveIntensity = 0;
    this.thumbMat.emissive.copy(baseEmissive);
    this.thumbMat.emissiveIntensity = 0;
    this.fingersMat.emissive.copy(baseEmissive);
    this.fingersMat.emissiveIntensity = 0;

    if (this.palmGlowMesh && this.palmBadgeMat) {
      this.palmBadgeMat.opacity = step === 2 ? 0.99 : step === 1 ? 0.85 : 0.62;
      const s = step === 2 ? 1.04 + 0.1 * Math.sin(timeSec * 5.5) : 1.0;
      this.palmGlowMesh.scale.set(s, s, 1);
    }

    if (this.pose === 'left-flat') {
      if (step === 2) {
        this.skinMat.emissive.setHex(0x0284c7);
        this.skinMat.emissiveIntensity = pulse * 0.55;
      } else if (step === 3) {
        this.fingersMat.emissive.setHex(0x16a34a);
        this.fingersMat.emissiveIntensity = pulse;
      } else if (step === 4) {
        this.thumbMat.emissive.setHex(0xef4444);
        this.thumbMat.emissiveIntensity = pulse + 0.15;
      }
    } else if (this.pose === 'right-flat') {
      if (step === 2) {
        this.skinMat.emissive.setHex(0x0284c7);
        this.skinMat.emissiveIntensity = pulse * 0.55;
      } else if (step === 3) {
        this.thumbMat.emissive.setHex(0x16a34a);
        this.thumbMat.emissiveIntensity = pulse;
      } else if (step === 4) {
        this.fingersMat.emissive.setHex(0xef4444);
        this.fingersMat.emissiveIntensity = pulse + 0.15;
      }
    } else {
      // Grip poses
      if (step === 3) {
        this.fingersMat.emissive.setHex(0x0ea5e9);
        this.fingersMat.emissiveIntensity = pulse;
      } else if (step === 4) {
        this.thumbMat.emissive.setHex(0xef4444);
        this.thumbMat.emissiveIntensity = pulse + 0.12;
      }
    }
  }

  public dispose() {
    this.textures.forEach((t) => t.dispose());
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
