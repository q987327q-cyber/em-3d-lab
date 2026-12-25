import React, { useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  CameraPose,
  CameraPreset,
  PhysicsReadout,
  SandboxObject,
  SceneId,
  SceneParams,
  ThemeMode,
  Vec3Tuple,
} from '../types';
import { buildSceneContent, BuiltSceneResult } from '../scene/buildSceneContent';
import { releaseTeachingHand } from '../scene/HandModel3D';
import { disposeObject3D } from '../scene/primitives3D';
import {
  createStudioBackdropTexture,
  GlassRectInput,
  LiquidGlassPass,
} from '../scene/LiquidGlassPass';

export interface Viewport3DHandle {
  flyToPreset: (preset: CameraPreset) => void;
  setCameraPose: (pose: CameraPose, instant?: boolean) => void;
  getCameraPose: () => CameraPose;
  getPresetPose: (preset: CameraPreset) => CameraPose;
  renderDeterministicFrame: (
    pose: CameraPose,
    physicsTime: number,
    handStep: 1 | 2 | 3 | 4,
    wristRollDeg?: number,
  ) => HTMLCanvasElement | null;
}

interface Viewport3DProps {
  sceneId: SceneId;
  params: SceneParams;
  theme: ThemeMode;
  sandboxObjects: SandboxObject[];
  selectedSandboxId: string | null;
  annotationActive: boolean;
  sheetOpen?: boolean;
  onSelectSandboxObject?: (id: string) => void;
  onMoveSandboxObject?: (id: string, pos: Vec3Tuple) => void;
  onReadoutChange?: (readout: PhysicsReadout) => void;
}

export const Viewport3D = React.forwardRef<Viewport3DHandle, Viewport3DProps>(
  (
    {
      sceneId,
      params,
      theme,
      sandboxObjects,
      selectedSandboxId,
      annotationActive,
      sheetOpen = false,
      onSelectSandboxObject,
      onMoveSandboxObject,
      onReadoutChange,
    },
    ref,
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const contentGroupRef = useRef<THREE.Group | null>(null);
    const gridRef = useRef<THREE.GridHelper | null>(null);
    const builtRef = useRef<BuiltSceneResult | null>(null);
    const glassPassRef = useRef<LiquidGlassPass | null>(null);
    const backdropTexRef = useRef<THREE.CanvasTexture | null>(null);

    // Smooth camera transition state
    const camAnimRef = useRef<{
      active: boolean;
      startPos: THREE.Vector3;
      endPos: THREE.Vector3;
      startTarget: THREE.Vector3;
      endTarget: THREE.Vector3;
      progress: number;
    }>({
      active: false,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      startTarget: new THREE.Vector3(),
      endTarget: new THREE.Vector3(),
      progress: 1,
    });

    // Live smooth wrist-roll interpolation so stepping 0° -> 90° animates fluidly!
    const liveWristRollRef = useRef(params.wristRoll);

    const paramsRef = useRef(params);
    paramsRef.current = params;
    const isPlayingRef = useRef(params.isPlaying);
    isPlayingRef.current = params.isPlaying;
    const onSelectRef = useRef(onSelectSandboxObject);
    onSelectRef.current = onSelectSandboxObject;
    const onMoveRef = useRef(onMoveSandboxObject);
    onMoveRef.current = onMoveSandboxObject;
    const sceneIdRef = useRef(sceneId);
    sceneIdRef.current = sceneId;
    const annotationRef = useRef(annotationActive);
    annotationRef.current = annotationActive;
    const sheetOpenRef = useRef(sheetOpen);
    sheetOpenRef.current = sheetOpen;
    const viewOffsetRef = useRef({ x: 0, y: 0, forceSync: true });
    const sceneDirtyRef = useRef(true);
    const rebuildRafRef = useRef<number | null>(null);
    const prevRebuildSigRef = useRef<string>('');
    const selectedSandboxIdRef = useRef(selectedSandboxId);
    selectedSandboxIdRef.current = selectedSandboxId;
    const sandboxObjectsRef = useRef(sandboxObjects);
    sandboxObjectsRef.current = sandboxObjects;

    const physicsTimeRef = useRef(0);
    const lastSceneIdRef = useRef<SceneId | null>(null);

    // Initialize Three.js WebGL scene once
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const scene = new THREE.Scene();
      sceneRef.current = scene;

      const width = Math.max(container.clientWidth, 320);
      const height = Math.max(container.clientHeight, 240);
      const initAspect = width / height;
      const computeResponsiveFov = (aspect: number) =>
        aspect < 1.0 ? THREE.MathUtils.clamp(40 / Math.pow(aspect, 0.52), 40, 66) : 40;
      const camera = new THREE.PerspectiveCamera(
        computeResponsiveFov(initAspect),
        initAspect,
        0.1,
        100,
      );
      camera.position.set(5.4, 5.0, 6.4);
      cameraRef.current = camera;

      const isCoarsePointer =
        typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

      // Full sharp retina DPR (up to 2.0 on all phones/iPads/desktops), only capping nonsensical 4K oversampling
      // if a browser reports a fake ~980x2100 virtual desktop viewport exceeding the physical screen (>2.6M px).
      const computeSafeDpr = (w: number, h: number) => {
        const rawDpr = window.devicePixelRatio || 1;
        if (!isCoarsePointer) return Math.min(rawDpr, 2);
        const maxPixels = 2_600_000;
        const budgetDpr = Math.sqrt(maxPixels / Math.max(1, w * h));
        return THREE.MathUtils.clamp(Math.min(rawDpr, 2, budgetDpr), 1.15, 2);
      };

      const renderer = new THREE.WebGLRenderer({
        antialias: !isCoarsePointer, // Pass 2 is a 1:1 quad; real 3D AA is done via 4x WebGL2 MSAA on Pass 1 below!
        alpha: false,
        preserveDrawingBuffer: false, // Huge mobile TBDR GPU win; GIF capture renders synchronously before drawImage
        powerPreference: 'high-performance',
      });
      const dpr = computeSafeDpr(width, height);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height);
      renderer.domElement.style.touchAction = 'none';
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      // Enable true 4x Hardware MSAA on WebGL2 (runs in fast on-chip tile memory on iPhone/iPad/Xiaomi GPUs!)
      // for razor-sharp, jaggy-free 3D lines, arrows, and hand edges with minimal bandwidth cost!
      const msaaSamples = renderer.capabilities.isWebGL2
        ? Math.min(4, renderer.capabilities.maxSamples || 4)
        : 0;
      const glassPass = new LiquidGlassPass(width * dpr, height * dpr, msaaSamples);
      glassPass.resize(width * dpr, height * dpr, width, height);
      glassPassRef.current = glassPass;

      // Cache container rect so pointermove/touchmove NEVER triggers synchronous DOM layout thrashing!
      let cachedContainerRect = container.getBoundingClientRect();

      const onWindowPointerMove = (e: PointerEvent) => {
        if (isCoarsePointer) return; // Skip specular pointer tracking while finger-orbiting on mobile
        glassPass.setPointer(e.clientX - cachedContainerRect.left, e.clientY - cachedContainerRect.top);
        sceneDirtyRef.current = true;
      };
      window.addEventListener('pointermove', onWindowPointerMove, { passive: true });

      // Apple-style clean soft studio lighting
      const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.05);
      scene.add(hemi);

      const dirKey = new THREE.DirectionalLight(0xffffff, 0.98);
      dirKey.position.set(6, 10, 8);
      scene.add(dirKey);

      const dirFill = new THREE.DirectionalLight(0xe0f2fe, 0.5);
      dirFill.position.set(-7, -2, -6);
      scene.add(dirFill);

      const dirRim = new THREE.DirectionalLight(0xfffbeb, 0.32);
      dirRim.position.set(0, 6, -8);
      scene.add(dirRim);

      // Subtle Apple Freeform reference floor grid
      const grid = new THREE.GridHelper(14, 14, 0xc7c7cc, 0xd1d1d6);
      grid.position.y = -2.5;
      (grid.material as THREE.Material).transparent = true;
      (grid.material as THREE.Material).opacity = 0.28;
      scene.add(grid);
      gridRef.current = grid;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = isCoarsePointer ? 0.11 : 0.075;
      controls.minDistance = 2.6;
      controls.maxDistance = 19;
      controls.rotateSpeed = isCoarsePointer ? 0.92 : 0.82;
      controls.panSpeed = 0.82;
      controlsRef.current = controls;

      const onControlStart = () => {
        camAnimRef.current.active = false;
      };
      controls.addEventListener('start', onControlStart);

      // Sandbox tap-to-select + direct 3D object dragging!
      const raycaster = new THREE.Raycaster();
      const dragPlane = new THREE.Plane();
      const dragOffset = new THREE.Vector3();
      const dragIntersect = new THREE.Vector3();
      let pointerDownPos = { x: 0, y: 0 };
      let draggingId: string | null = null;
      let lastMoveSent = 0;

      const getNdc = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        return new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
      };

      const onPointerDown = (e: PointerEvent) => {
        pointerDownPos = { x: e.clientX, y: e.clientY };
        draggingId = null;
        if (sceneIdRef.current !== 'sandbox' || annotationRef.current) return;
        if (!contentGroupRef.current) return;

        raycaster.setFromCamera(getNdc(e), camera);
        const hits = raycaster.intersectObjects(contentGroupRef.current.children, true);
        for (const hit of hits) {
          const sid = hit.object.userData?.sandboxId as string | undefined;
          if (!sid) continue;
          const obj = sandboxObjectsRef.current.find((o) => o.id === sid);
          if (!obj) continue;
          // If user grabs the already-selected movable object, start smooth 3D direct drag!
          if (sid === selectedSandboxIdRef.current && obj.kind !== 'uniform-field') {
            draggingId = sid;
            controls.enabled = false;
            const objPos = new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z);
            const camDir = new THREE.Vector3();
            camera.getWorldDirection(camDir);
            dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), objPos);
            if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
              dragOffset.copy(objPos).sub(dragIntersect);
            } else {
              dragOffset.set(0, 0, 0);
            }
            renderer.domElement.style.cursor = 'grabbing';
          }
          break;
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!draggingId) return;
        const now = performance.now();
        if (now - lastMoveSent < 28) return; // Smooth ~35Hz React update throttle
        lastMoveSent = now;
        raycaster.setFromCamera(getNdc(e), camera);
        if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
          const next = dragIntersect.clone().add(dragOffset);
          onMoveRef.current?.(draggingId, {
            x: Math.round(THREE.MathUtils.clamp(next.x, -3.5, 3.5) * 10) / 10,
            y: Math.round(THREE.MathUtils.clamp(next.y, -2.5, 2.5) * 10) / 10,
            z: Math.round(THREE.MathUtils.clamp(next.z, -3.0, 3.0) * 10) / 10,
          });
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (draggingId) {
          draggingId = null;
          controls.enabled = !annotationRef.current;
          renderer.domElement.style.cursor = annotationRef.current ? 'crosshair' : 'grab';
          return;
        }
        if (sceneIdRef.current !== 'sandbox' || annotationRef.current) return;
        const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (dist > 8) return;
        raycaster.setFromCamera(getNdc(e), camera);
        if (!contentGroupRef.current) return;
        const hits = raycaster.intersectObjects(contentGroupRef.current.children, true);
        for (const hit of hits) {
          const sid = hit.object.userData?.sandboxId;
          if (sid) {
            onSelectRef.current?.(sid);
            break;
          }
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);

      // Event-driven Liquid Glass rect cache: ZERO getBoundingClientRect() / querySelectorAll during 3D orbiting!
      let glassRectsDirtyUntil = performance.now() + 450;
      const markGlassRectsDirty = (durationMs = 340) => {
        const target = performance.now() + durationMs;
        if (target > glassRectsDirtyUntil) glassRectsDirtyUntil = target;
      };

      const ro = new ResizeObserver(() => {
        if (!container || !rendererRef.current || !cameraRef.current) return;
        const w = Math.max(container.clientWidth, 100);
        const h = Math.max(container.clientHeight, 100);
        const curDpr = computeSafeDpr(w, h);
        const aspect = w / h;
        cameraRef.current.aspect = aspect;
        cameraRef.current.fov = computeResponsiveFov(aspect);
        cameraRef.current.updateProjectionMatrix();
        viewOffsetRef.current.forceSync = true;
        sceneDirtyRef.current = true;
        rendererRef.current.setPixelRatio(curDpr);
        rendererRef.current.setSize(w, h);
        glassPassRef.current?.resize(w * curDpr, h * curDpr, w, h);
        cachedContainerRect = container.getBoundingClientRect();
        markGlassRectsDirty(360);
      });
      ro.observe(container);

      const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const targetEl = m.target instanceof Element ? m.target : m.target.parentElement;
          // Ignore internal slider value updates inside scrollable drawers so slider drags trigger ZERO layout thrashing!
          if (targetEl?.closest('.sheet-scroll')) continue;
          markGlassRectsDirty(320);
          break;
        }
      });
      const appRoot = container.closest('.spatial-app') || document.body;
      mo.observe(appRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'data-mobile', 'data-theme'],
      });

      const onWindowResize = () => {
        cachedContainerRect = container.getBoundingClientRect();
        markGlassRectsDirty(360);
      };
      window.addEventListener('resize', onWindowResize, { passive: true });

      const collectGlassRects = (): GlassRectInput[] => {
        cachedContainerRect = container.getBoundingClientRect();
        const uiZoom =
          parseFloat(document.documentElement.style.getPropertyValue('--ui-zoom')) || 1;
        const nodes = document.querySelectorAll<HTMLElement>('[data-liquid-glass]');
        const items: (GlassRectInput & { order: number })[] = [];
        nodes.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) return;
          const kindAttr = el.dataset.liquidGlass;
          const radiusAttr = Number(el.dataset.glassRadius || '22') * uiZoom;
          const order = kindAttr === 'popover' ? 2 : kindAttr === 'pill' ? 1 : 0;
          items.push({
            cx: r.left - cachedContainerRect.left + r.width * 0.5,
            cy: r.top - cachedContainerRect.top + r.height * 0.5,
            hx: r.width * 0.5,
            hy: r.height * 0.5,
            radius: radiusAttr,
            kind: kindAttr === 'pill' ? 0 : 1,
            order,
          });
        });
        items.sort((a, b) => a.order - b.order);
        return items;
      };

      let rafId = 0;
      let prevMs = performance.now();
      let lastGlassMeasureMs = -100;
      let lastRenderMs = -100;
      const prevCamPos = new THREE.Vector3().copy(camera.position);
      const prevCamTarget = new THREE.Vector3().copy(controls.target);

      const tick = (nowMs: number) => {
        rafId = requestAnimationFrame(tick);
        const dt = Math.min((nowMs - prevMs) / 1000, 0.05);
        prevMs = nowMs;

        if (isPlayingRef.current) {
          physicsTimeRef.current += dt;
        }

        // Smooth camera fly-to
        let needsActiveFrame = sceneDirtyRef.current;
        const ca = camAnimRef.current;
        if (ca.active) {
          needsActiveFrame = true;
          ca.progress = Math.min(1, ca.progress + dt * 2.4);
          const ease = 1 - Math.pow(1 - ca.progress, 3);
          camera.position.lerpVectors(ca.startPos, ca.endPos, ease);
          controls.target.lerpVectors(ca.startTarget, ca.endTarget, ease);
          if (ca.progress >= 1) {
            ca.active = false;
          }
        }

        // Smooth wrist-roll interpolation in live mode!
        const targetRoll = paramsRef.current.wristRoll;
        const rollDiff = targetRoll - liveWristRollRef.current;
        if (Math.abs(rollDiff) > 0.15) {
          liveWristRollRef.current += rollDiff * Math.min(1, dt * 8.5);
          needsActiveFrame = true;
        } else {
          liveWristRollRef.current = targetRoll;
        }

        controls.update();

        // Detect live orbiting / damping inertia
        if (
          prevCamPos.distanceToSquared(camera.position) > 1e-8 ||
          prevCamTarget.distanceToSquared(controls.target) > 1e-8
        ) {
          prevCamPos.copy(camera.position);
          prevCamTarget.copy(controls.target);
          needsActiveFrame = true;
        }

        // Smooth optical camera viewport offset so open bottom/side sheets NEVER occlude the 3D hand!
        const cssW = Math.max(container.clientWidth, 100);
        const cssH = Math.max(container.clientHeight, 100);
        const isMobileStage = cssW <= 768 || (isCoarsePointer && cssH > cssW * 1.2);
        let targetOffX = 0;
        let targetOffY = 0;
        if (sheetOpenRef.current) {
          if (isMobileStage) {
            targetOffY = cssH * 0.215;
          } else {
            targetOffX = Math.min(156, cssW * 0.145);
          }
        }
        const vo = viewOffsetRef.current;
        const offEase = Math.min(1, dt * 10.5);
        const nextX = vo.x + (targetOffX - vo.x) * offEase;
        const nextY = vo.y + (targetOffY - vo.y) * offEase;
        const moved = Math.abs(nextX - vo.x) > 0.08 || Math.abs(nextY - vo.y) > 0.08;
        if (moved || vo.forceSync) {
          needsActiveFrame = true;
          vo.x = Math.abs(targetOffX - nextX) < 0.25 ? targetOffX : nextX;
          vo.y = Math.abs(targetOffY - nextY) < 0.25 ? targetOffY : nextY;
          vo.forceSync = false;
          if (Math.abs(vo.x) > 0.35 || Math.abs(vo.y) > 0.35) {
            camera.setViewOffset(cssW, cssH, vo.x, vo.y, cssW, cssH);
          } else if (camera.view && camera.view.enabled) {
            camera.clearViewOffset();
          }
        }

        const built = builtRef.current;
        const hasDynamicMotion = isPlayingRef.current && Boolean(built?.updateDynamic);
        const glassAnimating = nowMs <= glassRectsDirtyUntil;
        if (hasDynamicMotion || glassAnimating) {
          needsActiveFrame = true;
        }

        // Thermal-guard smart throttling: full 60/120fps whenever orbiting, animating, or sliding;
        // gently pace static idle breathing pulse at ~15fps so mobile GPUs stay cool & never thermal-throttle!
        if (!needsActiveFrame && nowMs - lastRenderMs < 66) {
          return;
        }
        lastRenderMs = nowMs;
        sceneDirtyRef.current = false;

        if (built) {
          built.hands.forEach((h) => h.setWristRoll(liveWristRollRef.current));
          if (built.updateDynamic) {
            built.updateDynamic(physicsTimeRef.current, paramsRef.current.handStep);
          } else {
            built.hands.forEach((h) =>
              h.setTeachingStep(paramsRef.current.handStep, physicsTimeRef.current),
            );
          }
        }

        if (glassPassRef.current) {
          // Only query DOM rects during UI transitions/resizes (throttled to ~30Hz), ZERO DOM queries while orbiting!
          if (glassAnimating && nowMs - lastGlassMeasureMs >= 32) {
            lastGlassMeasureMs = nowMs;
            glassPassRef.current.updateRects(collectGlassRects());
          }
          glassPassRef.current.render(renderer, scene, camera);
        } else {
          renderer.render(scene, camera);
        }
      };
      rafId = requestAnimationFrame(tick);

      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
        mo.disconnect();
        window.removeEventListener('resize', onWindowResize);
        window.removeEventListener('pointermove', onWindowPointerMove);
        controls.removeEventListener('start', onControlStart);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        controls.dispose();
        glassPassRef.current?.dispose();
        backdropTexRef.current?.dispose();
        if (builtRef.current) {
          builtRef.current.hands.forEach((h) => releaseTeachingHand(h));
          builtRef.current = null;
        }
        if (contentGroupRef.current) {
          disposeObject3D(contentGroupRef.current);
        }
        if (rebuildRafRef.current !== null) {
          cancelAnimationFrame(rebuildRafRef.current);
          rebuildRafRef.current = null;
        }
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    useEffect(() => {
      if (controlsRef.current) {
        controlsRef.current.enabled = !annotationActive;
      }
    }, [annotationActive]);

    // Update theme studio backdrop & grid colors so Liquid Glass refraction pops cleanly!
    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene) return;
      const isDark = theme === 'dark';
      backdropTexRef.current?.dispose();
      const tex = createStudioBackdropTexture(theme);
      backdropTexRef.current = tex;
      scene.background = tex;
      glassPassRef.current?.setTheme(theme);
      sceneDirtyRef.current = true;

      if (gridRef.current) {
        scene.remove(gridRef.current);
        gridRef.current.geometry.dispose();
        const newGrid = new THREE.GridHelper(
          14,
          14,
          isDark ? 0x2e3446 : 0xb8c0cc,
          isDark ? 0x1d2230 : 0xd2d8e2,
        );
        newGrid.position.y = -2.5;
        (newGrid.material as THREE.Material).transparent = true;
        (newGrid.material as THREE.Material).opacity = isDark ? 0.42 : 0.36;
        scene.add(newGrid);
        gridRef.current = newGrid;
      }
    }, [theme]);

    // Rebuild 3D content cleanly (rAF-coalesced + skips no-op playback/wristRoll ticks + reuses pooled 3D hands!)
    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene) return;

      // Structural signature excludes `isPlaying` and intermediate `wristRoll < 85` changes (handled dynamically in tick!)
      const { isPlaying: _ignorePlaying, wristRoll, ...structuralParams } = params;
      const rebuildSig = JSON.stringify({
        sceneId,
        theme,
        selectedSandboxId,
        sandboxObjects,
        structuralParams,
        wristRevealed: wristRoll >= 85 ? 1 : 0,
      });

      if (rebuildSig === prevRebuildSigRef.current && builtRef.current) {
        return;
      }
      prevRebuildSigRef.current = rebuildSig;

      if (rebuildRafRef.current !== null) {
        cancelAnimationFrame(rebuildRafRef.current);
      }

      const runRebuild = () => {
        rebuildRafRef.current = null;
        const activeScene = sceneRef.current;
        if (!activeScene) return;

        // Return existing 3D hands to pool BEFORE disposing the rest of the scene group!
        if (builtRef.current) {
          builtRef.current.hands.forEach((h) => releaseTeachingHand(h));
        }
        if (contentGroupRef.current) {
          activeScene.remove(contentGroupRef.current);
          disposeObject3D(contentGroupRef.current);
        }

        const built = buildSceneContent(
          sceneId,
          params,
          theme,
          sandboxObjects,
          selectedSandboxId,
        );
        builtRef.current = built;
        contentGroupRef.current = built.group;
        built.hands.forEach((h) => h.setWristRoll(liveWristRollRef.current));
        activeScene.add(built.group);
        sceneDirtyRef.current = true;
        onReadoutChange?.(built.readout);

        if (built.updateDynamic) {
          built.updateDynamic(physicsTimeRef.current, params.handStep);
        }

        if (lastSceneIdRef.current !== sceneId) {
          lastSceneIdRef.current = sceneId;
          liveWristRollRef.current = params.wristRoll;
          const targetPose = built.cameras['3d'];
          if (cameraRef.current && controlsRef.current) {
            camAnimRef.current = {
              active: true,
              startPos: cameraRef.current.position.clone(),
              endPos: new THREE.Vector3(
                targetPose.position.x,
                targetPose.position.y,
                targetPose.position.z,
              ),
              startTarget: controlsRef.current.target.clone(),
              endTarget: new THREE.Vector3(
                targetPose.target.x,
                targetPose.target.y,
                targetPose.target.z,
              ),
              progress: 0,
            };
          }
        }
      };

      // First scene load runs immediately; continuous angle slider moves coalesce smoothly to 1 rebuild per frame!
      if (!builtRef.current || lastSceneIdRef.current !== sceneId) {
        runRebuild();
      } else {
        rebuildRafRef.current = requestAnimationFrame(runRebuild);
      }
    }, [sceneId, params, theme, sandboxObjects, selectedSandboxId, onReadoutChange]);

    useImperativeHandle(ref, () => ({
      flyToPreset: (preset: CameraPreset) => {
        const built = builtRef.current;
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!built || !camera || !controls) return;
        const pose = built.cameras[preset];
        camAnimRef.current = {
          active: true,
          startPos: camera.position.clone(),
          endPos: new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z),
          startTarget: controls.target.clone(),
          endTarget: new THREE.Vector3(pose.target.x, pose.target.y, pose.target.z),
          progress: 0,
        };
      },
      setCameraPose: (pose: CameraPose, instant = false) => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) return;
        if (instant) {
          camAnimRef.current.active = false;
          camera.position.set(pose.position.x, pose.position.y, pose.position.z);
          controls.target.set(pose.target.x, pose.target.y, pose.target.z);
          controls.update();
        } else {
          camAnimRef.current = {
            active: true,
            startPos: camera.position.clone(),
            endPos: new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z),
            startTarget: controls.target.clone(),
            endTarget: new THREE.Vector3(pose.target.x, pose.target.y, pose.target.z),
            progress: 0,
          };
        }
      },
      getCameraPose: (): CameraPose => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) {
          return { position: { x: 5.4, y: 5.0, z: 6.4 }, target: { x: 0, y: 0, z: 0 } };
        }
        return {
          position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
          target: { x: controls.target.x, y: controls.target.y, z: controls.target.z },
        };
      },
      getPresetPose: (preset: CameraPreset): CameraPose => {
        const built = builtRef.current;
        if (!built) {
          return { position: { x: 5.4, y: 5.0, z: 6.4 }, target: { x: 0, y: 0, z: 0 } };
        }
        return built.cameras[preset];
      },
      renderDeterministicFrame: (
        pose: CameraPose,
        physicsTime: number,
        handStep: 1 | 2 | 3 | 4,
        wristRollDeg?: number,
      ) => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        const built = builtRef.current;
        if (!renderer || !scene || !camera || !controls) return null;

        const hadViewOffset = Boolean(camera.view && camera.view.enabled);
        if (hadViewOffset) camera.clearViewOffset();

        camAnimRef.current.active = false;
        camera.position.set(pose.position.x, pose.position.y, pose.position.z);
        controls.target.set(pose.target.x, pose.target.y, pose.target.z);
        camera.lookAt(controls.target);
        camera.updateMatrixWorld();

        if (built) {
          if (typeof wristRollDeg === 'number') {
            built.hands.forEach((h) => h.setWristRoll(wristRollDeg));
          }
          if (built.updateDynamic) {
            built.updateDynamic(physicsTime, handStep);
          } else {
            built.hands.forEach((h) => h.setTeachingStep(handStep, physicsTime));
          }
        }
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        if (hadViewOffset) {
          viewOffsetRef.current.forceSync = true;
        }
        return renderer.domElement;
      },
    }));

    return (
      <div
        ref={containerRef}
        className="viewport-3d-host"
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          touchAction: 'none',
          cursor: annotationActive ? 'crosshair' : 'grab',
        }}
      />
    );
  },
);
