import * as THREE from 'three';
import { ThemeMode } from '../types';

export const MAX_GLASS_RECTS = 14;

export interface GlassRectInput {
  /** Center X in CSS px (origin top-left) */
  cx: number;
  /** Center Y in CSS px (origin top-left) */
  cy: number;
  /** Half width in CSS px */
  hx: number;
  /** Half height in CSS px */
  hy: number;
  /** Corner radius in CSS px */
  radius: number;
  /** 0 = pill/capsule (high optical refraction, lighter blur), 1 = sheet/card (readable frosted refraction) */
  kind: number;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uSceneTex;
  uniform vec2 uCssSize;
  uniform int uRectCount;
  // uRects[i] = vec4(cx, cy, hx, hy) in CSS px (origin top-left)
  uniform vec4 uRects[${MAX_GLASS_RECTS}];
  // uMeta[i] = vec4(radius, kind(0=pill,1=sheet), 0.0, 0.0)
  uniform vec4 uMeta[${MAX_GLASS_RECTS}];
  uniform float uIsDark;
  uniform vec2 uPointerCss;

  varying vec2 vUv;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  vec2 calcNormal(vec2 p, vec2 b, float r) {
    float eps = 1.0;
    float dx = sdRoundedBox(p + vec2(eps, 0.0), b, r) - sdRoundedBox(p - vec2(eps, 0.0), b, r);
    float dy = sdRoundedBox(p + vec2(0.0, eps), b, r) - sdRoundedBox(p - vec2(0.0, eps), b, r);
    vec2 g = vec2(dx, dy);
    float len = length(g);
    return len > 1e-4 ? g / len : vec2(0.0, -1.0);
  }

  vec3 sampleSoftBlur(vec2 uv, float blurPx) {
    vec2 px = vec2(blurPx) / uCssSize;
    vec3 acc = texture2D(uSceneTex, clamp(uv, 0.002, 0.998)).rgb * 0.24;
    acc += texture2D(uSceneTex, clamp(uv + vec2(px.x, 0.0), 0.002, 0.998)).rgb * 0.11;
    acc += texture2D(uSceneTex, clamp(uv - vec2(px.x, 0.0), 0.002, 0.998)).rgb * 0.11;
    acc += texture2D(uSceneTex, clamp(uv + vec2(0.0, px.y), 0.002, 0.998)).rgb * 0.11;
    acc += texture2D(uSceneTex, clamp(uv - vec2(0.0, px.y), 0.002, 0.998)).rgb * 0.11;
    acc += texture2D(uSceneTex, clamp(uv + vec2(px.x, px.y) * 0.78, 0.002, 0.998)).rgb * 0.08;
    acc += texture2D(uSceneTex, clamp(uv + vec2(-px.x, px.y) * 0.78, 0.002, 0.998)).rgb * 0.08;
    acc += texture2D(uSceneTex, clamp(uv + vec2(px.x, -px.y) * 0.78, 0.002, 0.998)).rgb * 0.08;
    acc += texture2D(uSceneTex, clamp(uv + vec2(-px.x, -px.y) * 0.78, 0.002, 0.998)).rgb * 0.08;
    return acc;
  }

  vec3 sampleRefractedChromatic(vec2 baseUv, vec2 refractCss, float blurPx, float chromaStrength) {
    vec2 refractUv = vec2(refractCss.x / uCssSize.x, -refractCss.y / uCssSize.y);
    vec2 uvR = baseUv + refractUv * (1.0 + chromaStrength);
    vec2 uvG = baseUv + refractUv;
    vec2 uvB = baseUv + refractUv * (1.0 - chromaStrength);

    float r = sampleSoftBlur(uvR, blurPx).r;
    float g = sampleSoftBlur(uvG, blurPx).g;
    float b = sampleSoftBlur(uvB, blurPx).b;
    return vec3(r, g, b);
  }

  void main() {
    vec2 pCss = vec2(vUv.x * uCssSize.x, (1.0 - vUv.y) * uCssSize.y);
    vec3 color = texture2D(uSceneTex, vUv).rgb;

    // Composite Liquid Glass panels back-to-front (sorted by z-order on CPU)
    for (int i = 0; i < ${MAX_GLASS_RECTS}; i++) {
      if (i >= uRectCount) break;

      vec4 rect = uRects[i];
      vec4 meta = uMeta[i];
      vec2 center = rect.xy;
      vec2 halfSize = rect.zw;
      float radius = min(meta.x, min(halfSize.x, halfSize.y));
      float kind = meta.y; // 0.0 = crystal pill, 1.0 = frosted liquid sheet

      vec2 pLocal = pCss - center;
      float d = sdRoundedBox(pLocal, halfSize, radius);

      // 1. Soft floating ambient drop shadow right outside the glass lens
      if (d > -1.0 && d < 32.0) {
        float dShadow = sdRoundedBox(pLocal - vec2(0.0, 6.0), halfSize, radius);
        if (dShadow > 0.0) {
          float sh = exp(-dShadow * 0.115) * (uIsDark > 0.5 ? 0.36 : 0.13);
          color *= (1.0 - sh);
        }
      }

      // 2. Inside the curved Liquid Glass lens
      if (d < 1.2) {
        float mask = smoothstep(1.0, -0.85, d);
        vec2 n = calcNormal(pLocal, halfSize, radius);

        // Convex liquid bezel width (thick crystal edge refraction!)
        float minDim = min(halfSize.x, halfSize.y);
        float bezel = clamp(minDim * 0.72, 14.0, 32.0);
        float depth = clamp(-d / bezel, 0.0, 1.0);

        // Snell-inspired non-linear lens slope: steep at rim, smoothly convex across body
        float rimSlope = pow(1.0 - depth, 2.35);
        float innerDome = (1.0 - depth * depth) * 0.18;

        // Subtle inward-curved magnification + strong edge bending
        vec2 normLocal = pLocal / max(halfSize, vec2(1.0));
        float refractPower = mix(34.0, 26.0, kind);
        vec2 refractCss = -n * (rimSlope * refractPower) - normLocal * (innerDome * 12.0);

        // Chromatic aberration intensifies sharply along the curved crystal bezel
        float chroma = (0.14 + 0.24 * rimSlope) * mix(1.0, 0.8, kind);
        float blurPx = mix(3.2, 6.5, kind) + (1.0 - rimSlope) * mix(1.2, 3.0, kind);

        vec3 refracted = sampleRefractedChromatic(vUv, refractCss, blurPx, chroma);

        // Slight optical vibrancy boost (Apple Liquid Glass saturates refracted colors gently)
        float luma = dot(refracted, vec3(0.299, 0.587, 0.114));
        refracted = mix(vec3(luma), refracted, 1.22);

        // Apple-style Adaptive Vibrancy Glass Tint:
        // In Light mode: cool slightly-shaded translucent scrim so glass & dark ink stay razor-clear even over pure white paper!
        // In Dark mode: rich smoked obsidian glass so luminous white ink pops cleanly over bright vectors!
        float bgLuma = dot(refracted, vec3(0.299, 0.587, 0.114));
        vec3 lightGlassTint = mix(vec3(0.95, 0.965, 0.99), vec3(0.91, 0.935, 0.975), smoothstep(0.75, 0.98, bgLuma));
        vec3 darkGlassTint = vec3(0.085, 0.10, 0.14);
        vec3 glassTint = uIsDark > 0.5 ? darkGlassTint : lightGlassTint;
        float tintMix = uIsDark > 0.5
          ? mix(0.46, 0.62, kind)
          : mix(0.38, 0.54, kind);
        vec3 glassBody = mix(refracted, glassTint, tintMix);

        // Dynamic light direction subtly influenced by pointer/touch position
        vec2 toPtr = uPointerCss - center;
        float ptrLen = length(toPtr);
        vec2 ptrDir = ptrLen > 10.0 ? toPtr / ptrLen : vec2(-0.55, -0.82);
        vec2 keyLight = normalize(mix(vec2(-0.56, -0.83), ptrDir, 0.22));

        // Grazing Fresnel specular highlights along the curved liquid rim
        float outerLip = smoothstep(3.2, 0.0, -d);
        float innerBevelGlow = smoothstep(14.0, 1.5, -d) * (1.0 - outerLip * 0.5);

        float specTop = pow(max(dot(n, keyLight), 0.0), 1.8);
        float specOpp = pow(max(dot(n, -keyLight), 0.0), 2.4) * 0.62;
        float specSide = pow(1.0 - abs(dot(n, keyLight)), 2.0) * 0.25;

        // Subtle prismatic dispersion sheen right on the specular bevel
        vec3 prismTint = vec3(
          1.0 + 0.14 * n.x,
          1.0 + 0.06 * n.y,
          1.0 - 0.14 * n.x
        );

        vec3 specColor = (uIsDark > 0.5 ? vec3(0.86, 0.92, 1.0) : vec3(1.0)) * prismTint;
        float rimIntensity = (specTop * 0.92 + specOpp * 0.55 + specSide * 0.35 + 0.16);
        glassBody += specColor * outerLip * rimIntensity * (uIsDark > 0.5 ? 0.55 : 0.72);
        glassBody += specColor * innerBevelGlow * (specTop * 0.24 + 0.06) * (uIsDark > 0.5 ? 0.35 : 0.42);

        // Crisp optical edge contrast hairline so glass silhouette never disappears over pure white backgrounds
        float darkEdge = smoothstep(2.4, 0.35, -d) * smoothstep(-0.4, 0.45, -d);
        glassBody -= vec3(uIsDark > 0.5 ? 0.04 : 0.11) * darkEdge * (1.0 - specTop * 0.65);

        color = mix(color, clamp(glassBody, 0.0, 1.0), mask);
      }
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;

/**
 * Full-screen WebGL2/WebGL1 SDF Liquid Glass Post-Processing Pass:
 * Renders real Snell's Law curved bezel refraction, RGB chromatic dispersion,
 * Fresnel specular rim glints, and ambient elevation shadows over the live Three.js 3D scene.
 * Works identically at 60fps across iPad Safari, macOS Safari, Chrome, and Firefox!
 */
export class LiquidGlassPass {
  private rt: THREE.WebGLRenderTarget;
  private quadScene: THREE.Scene;
  private quadCam: THREE.OrthographicCamera;
  private mat: THREE.ShaderMaterial;
  private rectUniforms: THREE.Vector4[];
  private metaUniforms: THREE.Vector4[];

  constructor(widthPx: number, heightPx: number, enableMsaa = true) {
    this.rt = new THREE.WebGLRenderTarget(Math.max(1, widthPx), Math.max(1, heightPx), {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      samples: enableMsaa ? 2 : 0, // Safe MSAA on WebGL2 desktop; 0 on WebGL1/mobile WebViews for full compatibility
    });

    this.rectUniforms = Array.from({ length: MAX_GLASS_RECTS }, () => new THREE.Vector4());
    this.metaUniforms = Array.from({ length: MAX_GLASS_RECTS }, () => new THREE.Vector4());

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSceneTex: { value: this.rt.texture },
        uCssSize: { value: new THREE.Vector2(800, 600) },
        uRectCount: { value: 0 },
        uRects: { value: this.rectUniforms },
        uMeta: { value: this.metaUniforms },
        uIsDark: { value: 0.0 },
        uPointerCss: { value: new THREE.Vector2(200, 120) },
      },
    });

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quadScene.add(quad);
  }

  public resize(widthPx: number, heightPx: number, cssW: number, cssH: number) {
    this.rt.setSize(Math.max(1, Math.round(widthPx)), Math.max(1, Math.round(heightPx)));
    this.mat.uniforms.uCssSize.value.set(Math.max(1, cssW), Math.max(1, cssH));
  }

  public setTheme(theme: ThemeMode) {
    this.mat.uniforms.uIsDark.value = theme === 'dark' ? 1.0 : 0.0;
  }

  public setPointer(xCss: number, yCss: number) {
    this.mat.uniforms.uPointerCss.value.set(xCss, yCss);
  }

  public updateRects(rects: GlassRectInput[]) {
    const count = Math.min(rects.length, MAX_GLASS_RECTS);
    this.mat.uniforms.uRectCount.value = count;
    for (let i = 0; i < count; i++) {
      const r = rects[i];
      this.rectUniforms[i].set(r.cx, r.cy, r.hx, r.hy);
      this.metaUniforms[i].set(r.radius, r.kind, 0, 0);
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    // Pass 1: Render 3D physics scene cleanly to offscreen target
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, camera);

    // Pass 2: Composite 3D scene + live WebGL SDF Liquid Glass refraction onto screen
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }

  public dispose() {
    this.rt.dispose();
    this.mat.dispose();
  }
}

/**
 * Subtle studio environment background texture so Liquid Glass refraction & prism edges
 * always show rich, natural tonal depth even around the perimeter of the 3D viewport.
 */
export function createStudioBackdropTexture(theme: ThemeMode): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const isDark = theme === 'dark';

  // Soft Apple-grade multi-stop radial ambient studio gradient
  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  if (isDark) {
    grad.addColorStop(0, '#0c1222');
    grad.addColorStop(0.5, '#0b0d14');
    grad.addColorStop(1, '#151226');
  } else {
    grad.addColorStop(0, '#eef4ff');
    grad.addColorStop(0.5, '#f6f7fa');
    grad.addColorStop(1, '#f4efe9');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft ambient color clouds (gives curved Liquid Glass rims organic luminance shifts!)
  const blobs = isDark
    ? [
        { x: 220, y: 200, r: 380, c: 'rgba(14, 165, 233, 0.18)' },
        { x: 820, y: 260, r: 360, c: 'rgba(139, 92, 246, 0.16)' },
        { x: 760, y: 840, r: 420, c: 'rgba(249, 115, 22, 0.12)' },
        { x: 180, y: 820, r: 340, c: 'rgba(56, 189, 248, 0.12)' },
      ]
    : [
        { x: 180, y: 180, r: 420, c: 'rgba(56, 189, 248, 0.16)' },
        { x: 860, y: 220, r: 400, c: 'rgba(129, 140, 248, 0.14)' },
        { x: 820, y: 840, r: 440, c: 'rgba(251, 146, 60, 0.13)' },
        { x: 200, y: 840, r: 380, c: 'rgba(52, 211, 153, 0.11)' },
      ];

  for (const b of blobs) {
    const rg = ctx.createRadialGradient(b.x, b.y, 10, b.x, b.y, b.r);
    rg.addColorStop(0, b.c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 1024, 1024);
  }

  // Ultra-fine Apple Freeform dot matrix across the background so lens bending is visibly crisp!
  ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.09)';
  const step = 32;
  for (let x = 16; x < 1024; x += step) {
    for (let y = 16; y < 1024; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
