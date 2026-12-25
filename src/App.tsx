import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Film,
  Hand,
  Magnet,
  Moon,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  Tag,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CameraPreset,
  GifStep,
  PhysicsReadout,
  SandboxObject,
  SandboxObjKind,
  SCENE_CATALOG,
  SceneId,
  SceneParams,
  ThemeMode,
  Vec3Tuple,
} from './types';
import {
  createDefaultGifSteps,
  getDefaultParamsForScene,
  SANDBOX_TEMPLATES,
} from './scene/defaultData';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { AnnotationLayer } from './components/AnnotationLayer';
import { ControlPanel } from './components/ControlPanel';
import { GifStudioDrawer } from './components/GifStudioDrawer';
import { exportStoryboardToGif } from './gif/gifExporter';

interface LiveTeachingStage {
  label: string;
  camera?: CameraPreset;
  patch: Partial<SceneParams>;
}

const SCENE_GROUPS: { title: string; ids: SceneId[] }[] = [
  { title: '基础定则（左力右电 · 安培）', ids: ['ampere', 'lorentz', 'right-hand', 'ampere-rule'] },
  {
    title: '高中物理高频难点专题',
    ids: ['parallel-wires', 'right-then-left', 'inclined-rail', 'circular-motion', 'hall-effect'],
  },
  { title: '自由空间搭建', ids: ['sandbox'] },
];

function detectMobilePortraitLayout(): { isMobile: boolean; uiScale: number } {
  if (typeof window === 'undefined') return { isMobile: false, uiScale: 1 };
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const isTallPortrait = h > w * 1.2;
  // Detect BOTH standard mobile viewports (<= 768px) AND Xiaomi/Android browsers stuck in ~980px desktop viewport on portrait phones!
  const isFakeDesktopPhone = isCoarse && isTallPortrait && w > 640;
  const isMobile = w <= 768 || isFakeDesktopPhone;
  const uiScale = isFakeDesktopPhone ? Math.min(2.35, Math.max(1.35, w / 395)) : 1;
  return { isMobile, uiScale };
}

export const App: React.FC = () => {
  const [sceneId, setSceneId] = useState<SceneId>('ampere');
  const [params, setParams] = useState<SceneParams>(() => getDefaultParamsForScene('ampere'));
  // Auto-follow phone/tablet system dark mode so Xiaomi/iOS Dark Mode never clashes with a white canvas!
  const [theme, setTheme] = useState<ThemeMode>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light',
  );
  const [inspectorOpen, setInspectorOpen] = useState(() => {
    const { isMobile } = detectMobilePortraitLayout();
    return !isMobile && (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);
  });
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false);
  const [readoutExpanded, setReadoutExpanded] = useState(() => !detectMobilePortraitLayout().isMobile);
  const [annotationActive, setAnnotationActive] = useState(false);
  const [activeCamPreset, setActiveCamPreset] = useState<CameraPreset>('3d');
  const [readout, setReadout] = useState<PhysicsReadout | null>(null);
  const [liveStageIdx, setLiveStageIdx] = useState(4); // Default on final revealed stage

  // Free Sandbox state
  const [sandboxObjects, setSandboxObjects] = useState<SandboxObject[]>(() =>
    SANDBOX_TEMPLATES[0].objects.map((o) => ({
      ...o,
      position: { ...o.position },
      direction: { ...o.direction },
    })),
  );
  const [selectedSandboxId, setSelectedSandboxId] = useState<string | null>('w2');

  // GIF Studio state
  const [gifOpen, setGifOpen] = useState(false);
  const [gifStepsByScene, setGifStepsByScene] = useState<Partial<Record<SceneId, GifStep[]>>>({});
  const [isExportingGif, setIsExportingGif] = useState(false);
  const [gifProgress, setGifProgress] = useState(0);
  const [gifProgressText, setGifProgressText] = useState('');
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [gifBlob, setGifBlob] = useState<Blob | null>(null);

  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  const activeMeta = useMemo(
    () => SCENE_CATALOG.find((s) => s.id === sceneId) ?? SCENE_CATALOG[0],
    [sceneId],
  );
  const activeSceneIdx = useMemo(
    () => SCENE_CATALOG.findIndex((s) => s.id === sceneId),
    [sceneId],
  );

  // Keynote-style 5-step classroom progression for core rule scenes!
  const liveStages: LiveTeachingStage[] | null = useMemo(() => {
    if (sceneId === 'ampere' || sceneId === 'lorentz' || sceneId === 'right-hand') {
      const isOblique = Boolean(readout?.isOblique);
      return [
        {
          label: '1/5 观察条件',
          camera: '2d',
          patch: { showHand: false, showDecomposition: false, handStep: 1, wristRoll: 0 },
        },
        {
          label: isOblique ? '2/5 分解磁场 B' : '2/5 立体看磁场',
          camera: '3d',
          patch: { showHand: false, showDecomposition: true, handStep: 1, wristRoll: 0 },
        },
        {
          label: '3/5 伸手对方向',
          camera: '3d',
          patch: { showHand: true, showDecomposition: true, handStep: 3, wristRoll: 0 },
        },
        {
          label: '4/5 转腕 90° 穿掌',
          camera: '3d',
          patch: { showHand: true, showDecomposition: true, handStep: 2, wristRoll: 90 },
        },
        {
          label: '5/5 揭晓结果',
          camera: '3d',
          patch: { showHand: true, showDecomposition: true, handStep: 4, wristRoll: 90 },
        },
      ];
    }
    if (sceneId === 'parallel-wires') {
      return [
        {
          label: '1/5 观察双杆电流',
          camera: '3d',
          patch: {
            showHand: false,
            showFieldLines: false,
            showMotionTrend: false,
            parallelFocus: 'rod1-to-rod2',
            handStep: 1,
          },
        },
        {
          label: '2/5 右手看杆 1 磁场',
          camera: '3d',
          patch: {
            showHand: true,
            showFieldLines: true,
            showMotionTrend: false,
            parallelFocus: 'rod1-to-rod2',
            handStep: 2,
            wristRoll: 90,
          },
        },
        {
          label: '3/5 左手对准杆 2',
          camera: '3d',
          patch: {
            showHand: true,
            showFieldLines: true,
            showMotionTrend: false,
            parallelFocus: 'rod1-to-rod2',
            handStep: 3,
            wristRoll: 0,
          },
        },
        {
          label: '4/5 转腕判杆 2 受力',
          camera: '3d',
          patch: {
            showHand: true,
            showFieldLines: true,
            showMotionTrend: false,
            parallelFocus: 'rod1-to-rod2',
            handStep: 4,
            wristRoll: 90,
          },
        },
        {
          label: '5/5 查看运动趋势',
          camera: '3d',
          patch: {
            showHand: false,
            showFieldLines: true,
            showMotionTrend: true,
            parallelFocus: 'both',
            handStep: 4,
            wristRoll: 90,
          },
        },
      ];
    }
    if (sceneId === 'right-then-left') {
      return [
        {
          label: '1/4 观察切割',
          camera: '2d',
          patch: { showHand: false, rtlPhase: 'right', handStep: 1, wristRoll: 90 },
        },
        {
          label: '2/4 ① 右手判电流',
          camera: '3d',
          patch: { showHand: true, rtlPhase: 'right', handStep: 4, wristRoll: 90 },
        },
        {
          label: '3/4 ② 左手判安培力',
          camera: '3d',
          patch: { showHand: true, rtlPhase: 'left', handStep: 4, wristRoll: 90 },
        },
        {
          label: '4/4 左力右电同显',
          camera: '3d',
          patch: { showHand: true, rtlPhase: 'both', handStep: 4, wristRoll: 90 },
        },
      ];
    }
    if (sceneId === 'inclined-rail') {
      return [
        {
          label: '1/3 立体斜面',
          camera: '3d',
          patch: { showHand: false, handStep: 1, wristRoll: 90 },
        },
        {
          label: '2/3 左手判安培力',
          camera: '3d',
          patch: { showHand: true, handStep: 4, wristRoll: 90 },
        },
        {
          label: '3/3 2D 侧视受力',
          camera: '2d',
          patch: { showHand: true, handStep: 4, wristRoll: 90 },
        },
      ];
    }
    return null;
  }, [sceneId, readout?.isOblique]);

  const currentGifSteps = gifStepsByScene[sceneId] ?? createDefaultGifSteps(sceneId, params);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark only' : 'light only';
  }, [theme]);

  // Keep mobile portrait detection & fake-980px Android/Xiaomi UI scaling live on resize/orientation change!
  useEffect(() => {
    const syncLayout = () => {
      const { isMobile, uiScale } = detectMobilePortraitLayout();
      document.documentElement.setAttribute('data-mobile', isMobile ? '1' : '0');
      document.documentElement.style.setProperty('--ui-zoom', String(uiScale));
    };
    syncLayout();
    window.addEventListener('resize', syncLayout);
    window.addEventListener('orientationchange', syncLayout);
    return () => {
      window.removeEventListener('resize', syncLayout);
      window.removeEventListener('orientationchange', syncLayout);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (gifUrl) URL.revokeObjectURL(gifUrl);
    };
  }, [gifUrl]);

  const handleSelectScene = (nextId: SceneId) => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setSceneId(nextId);
    setSceneMenuOpen(false);
    setParams((prev) => ({
      ...getDefaultParamsForScene(nextId),
      showLabels: prev.showLabels,
      handTranslucent: prev.handTranslucent,
    }));
    setActiveCamPreset('3d');
    setLiveStageIdx(nextId === 'inclined-rail' ? 2 : nextId === 'right-then-left' ? 3 : 4);
    if (gifUrl) {
      URL.revokeObjectURL(gifUrl);
      setGifUrl(null);
      setGifBlob(null);
    }
  };

  const handleStepScene = (delta: -1 | 1) => {
    const nextIdx = (activeSceneIdx + delta + SCENE_CATALOG.length) % SCENE_CATALOG.length;
    handleSelectScene(SCENE_CATALOG[nextIdx].id);
  };

  const handlePatchParams = useCallback((patch: Partial<SceneParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
    if (patch.handStep === 1) {
      setLiveStageIdx(1);
    } else if (patch.handStep === 2) {
      setLiveStageIdx(3);
    } else if (patch.handStep === 3) {
      setLiveStageIdx(2);
    } else if (patch.handStep === 4) {
      setLiveStageIdx(4);
    }
  }, []);

  const handleCameraPreset = (preset: CameraPreset) => {
    setActiveCamPreset(preset);
    viewportRef.current?.flyToPreset(preset);
  };

  const applyLiveStage = (idx: number) => {
    if (!liveStages) return;
    const clamped = Math.max(0, Math.min(liveStages.length - 1, idx));
    const st = liveStages[clamped];
    setLiveStageIdx(clamped);
    setParams((prev) => ({ ...prev, ...st.patch }));
    if (st.camera) {
      setActiveCamPreset(st.camera);
      viewportRef.current?.flyToPreset(st.camera);
    }
  };

  // Sandbox operations
  const handleAddSandboxObject = (kind: SandboxObjKind, infiniteWire?: boolean) => {
    const id = `${kind}-${Date.now().toString(36)}`;
    const count = sandboxObjects.filter((o) => o.kind === kind).length + 1;
    const offset = ((sandboxObjects.length % 5) - 2) * 0.7;
    const nameMap: Record<SandboxObjKind, string> = {
      'uniform-field': `匀强磁场 ${count}`,
      wire: infiniteWire ? `无限长导线 ${count}` : `有限长导线 ${count}`,
      loop: `环形线圈 ${count}`,
      solenoid: `通电螺线管 ${count}`,
      particle: `带电粒子 ${count}`,
      compass: `小磁针 ${count}`,
      'paper-plane': `2D 纸面 ${count}`,
    };
    const obj: SandboxObject = {
      id,
      kind,
      name: nameMap[kind],
      position: { x: kind === 'uniform-field' ? 0 : offset, y: 0, z: kind === 'compass' ? 1.0 : 0 },
      direction:
        kind === 'uniform-field'
          ? { yaw: -90, pitch: 0 }
          : kind === 'wire'
            ? { yaw: 0, pitch: 90 }
            : { yaw: 0, pitch: 0 },
      magnitude: kind === 'uniform-field' ? 1.2 : 1.5,
      chargeSign: 1,
      size: kind === 'uniform-field' ? 3.2 : kind === 'compass' ? 1.0 : 1.5,
      handRole: kind === 'wire' || kind === 'particle' ? 'force' : 'field',
      infinite: kind === 'wire' ? Boolean(infiniteWire) : undefined,
    };
    setSandboxObjects((prev) => [...prev, obj]);
    setSelectedSandboxId(id);
  };

  const handleUpdateSandboxObject = useCallback((id: string, patch: Partial<SandboxObject>) => {
    setSandboxObjects((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  }, []);

  const handleMoveSandboxObject = useCallback((id: string, pos: Vec3Tuple) => {
    setSandboxObjects((prev) => prev.map((o) => (o.id === id ? { ...o, position: pos } : o)));
  }, []);

  const handleDeleteSandboxObject = (id: string) => {
    setSandboxObjects((prev) => {
      const next = prev.filter((o) => o.id !== id);
      if (selectedSandboxId === id) {
        setSelectedSandboxId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleDuplicateSandboxObject = (id: string) => {
    const src = sandboxObjects.find((o) => o.id === id);
    if (!src) return;
    const copy: SandboxObject = {
      ...src,
      id: `${src.kind}-${Date.now().toString(36)}`,
      name: `${src.name} 副本`,
      position: { x: src.position.x + 0.8, y: src.position.y, z: src.position.z },
      direction: { ...src.direction },
    };
    setSandboxObjects((prev) => [...prev, copy]);
    setSelectedSandboxId(copy.id);
  };

  // GIF Studio callbacks
  const updateCurrentSteps = (next: GifStep[]) => {
    setGifStepsByScene((prev) => ({ ...prev, [sceneId]: next }));
  };

  const handleCaptureCurrentStep = () => {
    const camPose = viewportRef.current?.getCameraPose();
    const stepNum = currentGifSteps.length + 1;
    const newStep: GifStep = {
      id: `snap-${Date.now().toString(36)}`,
      title: `自定义快照 ${stepNum}`,
      caption: `第${stepNum}步：${readout?.resultLabel ?? '演示'} ${readout?.resultText ?? ''}`.slice(0, 34),
      durationSec: 1.4,
      customCamera: camPose,
      overrides: { ...params },
      animatePhysics: sceneId === 'circular-motion' || sceneId === 'hall-effect',
    };
    updateCurrentSteps([...currentGifSteps, newStep]);
  };

  const handlePreviewStep = (step: GifStep) => {
    setParams((prev) => ({ ...prev, ...step.overrides }));
    if (step.customCamera) {
      viewportRef.current?.setCameraPose(step.customCamera, false);
    } else if (step.cameraPreset) {
      setActiveCamPreset(step.cameraPreset);
      viewportRef.current?.flyToPreset(step.cameraPreset);
    }
  };

  const handlePreviewAll = () => {
    if (previewTimerRef.current) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    const steps = currentGifSteps;
    if (steps.length === 0) return;
    const runIdx = (idx: number) => {
      if (idx >= steps.length) return;
      handlePreviewStep(steps[idx]);
      previewTimerRef.current = window.setTimeout(
        () => runIdx(idx + 1),
        Math.round(steps[idx].durationSec * 1000),
      );
    };
    runIdx(0);
  };

  const handleExportGif = async () => {
    if (!viewportRef.current || isExportingGif) return;
    setIsExportingGif(true);
    setGifProgress(2);
    setGifProgressText('准备渲染分步动画...');
    if (gifUrl) {
      URL.revokeObjectURL(gifUrl);
      setGifUrl(null);
      setGifBlob(null);
    }

    const baseSnapshot = { ...params };

    try {
      const blob = await exportStoryboardToGif({
        steps: currentGifSteps,
        baseParams: baseSnapshot,
        theme,
        viewport: viewportRef.current,
        applyStepParams: async (next) => {
          setParams(next);
        },
        onProgress: (pct, txt) => {
          setGifProgress(pct);
          setGifProgressText(txt);
        },
      });
      const url = URL.createObjectURL(blob);
      setGifBlob(blob);
      setGifUrl(url);
    } catch (err) {
      setGifProgressText(err instanceof Error ? `导出失败：${err.message}` : '导出失败');
    } finally {
      setIsExportingGif(false);
    }
  };

  const hasAnimation =
    sceneId === 'circular-motion' ||
    sceneId === 'hall-effect' ||
    sceneId === 'right-hand' ||
    sceneId === 'right-then-left' ||
    ((sceneId === 'parallel-wires' ||
      sceneId === 'ampere' ||
      sceneId === 'lorentz' ||
      sceneId === 'inclined-rail' ||
      sceneId === 'sandbox') &&
      params.showMotionTrend);

  const safeStageIdx = liveStages ? Math.min(liveStageIdx, liveStages.length - 1) : 0;

  return (
    <div className="spatial-app">
      {/* 100% Edge-to-Edge Immersive 3D Canvas */}
      <main className="spatial-stage">
        <Viewport3D
          ref={viewportRef}
          sceneId={sceneId}
          params={params}
          theme={theme}
          sandboxObjects={sandboxObjects}
          selectedSandboxId={selectedSandboxId}
          annotationActive={annotationActive}
          onSelectSandboxObject={(id) => setSelectedSandboxId(id)}
          onMoveSandboxObject={handleMoveSandboxObject}
          onReadoutChange={setReadout}
        />

        <AnnotationLayer
          active={annotationActive}
          onClose={() => setAnnotationActive(false)}
        />
      </main>

      {/* Top-Left Floating Spatial Cluster: Scene Picker Capsule + Collapsible Physics HUD */}
      <div className="floating-top-left">
        <div
          className="scene-pill-wrap glass-surface"
          data-liquid-glass="pill"
          data-glass-radius="999"
        >
          <button
            type="button"
            className="pill-nav-arrow"
            onClick={() => handleStepScene(-1)}
            title="上一个教学场景"
            aria-label="上一个教学场景"
          >
            <ChevronLeft size={16} />
          </button>

          <button
            type="button"
            className="scene-trigger-btn"
            onClick={() => setSceneMenuOpen((v) => !v)}
            aria-expanded={sceneMenuOpen}
          >
            <span className={`rule-dot ${activeMeta.badgeType}`} />
            <span className="scene-title-desktop">{activeMeta.title}</span>
            <span className="scene-title-mobile">{activeMeta.shortName}</span>
            <span className="scene-trigger-badge">{activeMeta.badge}</span>
            <ChevronDown size={14} style={{ opacity: 0.65 }} />
          </button>

          <button
            type="button"
            className="pill-nav-arrow"
            onClick={() => handleStepScene(1)}
            title="下一个教学场景"
            aria-label="下一个教学场景"
          >
            <ChevronRight size={16} />
          </button>

          {/* Apple Grouped Popover Scene Switcher */}
          {sceneMenuOpen && (
            <>
              <div className="popover-backdrop" onClick={() => setSceneMenuOpen(false)} />
              <div
                className="scene-popover glass-sheet"
                role="menu"
                data-liquid-glass="popover"
                data-glass-radius="22"
              >
                {SCENE_GROUPS.map((grp) => (
                  <div key={grp.title} className="popover-group">
                    <div className="popover-group-title">{grp.title}</div>
                    <div className="popover-grid">
                      {grp.ids.map((id) => {
                        const meta = SCENE_CATALOG.find((s) => s.id === id)!;
                        return (
                          <button
                            key={id}
                            type="button"
                            className={`popover-item ${sceneId === id ? 'active' : ''}`}
                            onClick={() => handleSelectScene(id)}
                          >
                            <div className="popover-item-head">
                              <span className="popover-item-title">
                                <span className={`rule-dot ${meta.badgeType}`} />
                                {meta.shortName}
                              </span>
                              <span className="scene-trigger-badge">{meta.badge}</span>
                            </div>
                            <span className="popover-item-desc">{meta.description}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Collapsible Physics Readout Glass Card */}
        {readout && (
          <aside
            className={`hud-card glass-surface ${readoutExpanded ? '' : 'collapsed'}`}
            data-liquid-glass={readoutExpanded ? 'sheet' : 'pill'}
            data-glass-radius={readoutExpanded ? '20' : '999'}
          >
            <div
              className="hud-head"
              onClick={() => setReadoutExpanded((v) => !v)}
              role="button"
              tabIndex={0}
              title={readoutExpanded ? '点击收起物理读数' : '点击展开物理读数'}
            >
              {readoutExpanded ? (
                <span className={`hud-hand-pill ${readout.handColor}`}>{readout.handName}</span>
              ) : (
                <span className="hud-formula-inline">{readout.resultText}</span>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, opacity: 0.65 }}>
                {readoutExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </div>
            </div>

            {readoutExpanded && (
              <div className="hud-body">
                <div className="hud-formula-box">{readout.formula}</div>

                {readout.isOblique && readout.bPerpText && (
                  <div className="hud-decomp">
                    <div className="hud-decomp-title">
                      斜交磁场正交分解（θ = {readout.angleDeg}°）
                    </div>
                    <div className="hud-decomp-perp">
                      <strong>有效 B⊥：</strong>
                      <span>{readout.bPerpText}</span>
                    </div>
                    <div className="hud-decomp-par">
                      <strong>无效 B∥：</strong>
                      <span>{readout.bParallelText}</span>
                    </div>
                  </div>
                )}

                <div className="hud-kv">
                  <span className="hud-k">磁场 B</span>
                  <span className="hud-v">{readout.bText}</span>
                  <span className="hud-k">{readout.ivLabel}</span>
                  <span className="hud-v">{readout.ivText}</span>
                  <span className="hud-k">{readout.resultLabel}</span>
                  <span className="hud-v emphasis">{readout.resultText}</span>
                </div>

                <div className="hud-tip">{readout.tip}</div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Top-Right Floating Liquid Glass Utility Capsule */}
      <div className="floating-top-right">
        <div
          className="utility-capsule glass-surface"
          data-liquid-glass="pill"
          data-glass-radius="999"
        >
          <button
            type="button"
            className={`glass-icon-btn ${!params.showLabels ? 'active' : ''}`}
            onClick={() => handlePatchParams({ showLabels: !params.showLabels })}
            title="随时隐藏或显示全部 3D 悬浮文字标注（全场景通用）"
          >
            <Tag size={15} />
            <span className="btn-txt">{params.showLabels ? '去掉标注' : '显示标注'}</span>
          </button>

          <button
            type="button"
            className={`glass-icon-btn ${annotationActive ? 'active' : ''}`}
            onClick={() => setAnnotationActive((v) => !v)}
            title="开启屏幕批注画笔（适配 Apple Pencil）"
          >
            <Pencil size={15} />
            <span className="btn-txt">批注</span>
          </button>

          <button
            type="button"
            className={`glass-icon-btn ${gifOpen ? 'active' : ''}`}
            onClick={() => {
              setGifOpen((v) => {
                const next = !v;
                if (next) setInspectorOpen(false);
                return next;
              });
            }}
            title="分步动画编排与一键导出 GIF"
          >
            <Film size={15} />
            <span className="btn-txt">导出 GIF</span>
          </button>

          <span className="capsule-divider" />

          <button
            type="button"
            className={`glass-icon-btn ${inspectorOpen ? 'active-soft' : ''}`}
            onClick={() => {
              setInspectorOpen((v) => {
                const next = !v;
                if (next) setGifOpen(false);
                return next;
              });
            }}
            title={inspectorOpen ? '收起参数面板' : '展开参数面板'}
          >
            <SlidersHorizontal size={15} />
            <span className="btn-txt">参数</span>
          </button>

          <button
            type="button"
            className="glass-icon-btn icon-only"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            title="切换浅色液态玻璃 / 深色黑板模式"
            aria-label="切换明暗主题"
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </div>

      {/* Bottom-Left Subtle Spatial Axis Orientation Legend */}
      <div
        className="axis-legend glass-surface"
        aria-hidden="true"
        data-liquid-glass="pill"
        data-glass-radius="999"
      >
        <span>→ +X右</span>
        <span>↑ +Y上</span>
        <span>⊙ 向外 / × 向里</span>
      </div>

      {/* Bottom-Center Floating Classroom Dock: Camera Pill + Keynote Stepper Pill */}
      <div
        className={`bottom-dock-wrap ${inspectorOpen || gifOpen ? 'sheet-open-mobile-hide' : ''}`}
        role="toolbar"
        aria-label="视角与课堂步进控制"
      >
        <div
          className="dock-capsule glass-surface"
          data-liquid-glass="pill"
          data-glass-radius="999"
        >
          <button
            type="button"
            className={`dock-seg-btn ${activeCamPreset === '2d' ? 'active' : ''}`}
            onClick={() => handleCameraPreset('2d')}
          >
            <Square size={13} /> <span className="dock-txt-full">2D 正视</span>
            <span className="dock-txt-short">2D</span>
          </button>
          <button
            type="button"
            className={`dock-seg-btn ${activeCamPreset === '3d' ? 'active' : ''}`}
            onClick={() => handleCameraPreset('3d')}
          >
            <Box size={13} /> <span className="dock-txt-full">3D 立体</span>
            <span className="dock-txt-short">3D</span>
          </button>
          <button
            type="button"
            className={`dock-seg-btn ${activeCamPreset === 'first-person' ? 'active' : ''}`}
            onClick={() => handleCameraPreset('first-person')}
          >
            <Eye size={13} /> <span>第一人称</span>
          </button>
        </div>

        {/* Classroom Keynote-Style Step-by-Step Pill */}
        {liveStages && (
          <div
            className="dock-capsule glass-surface"
            data-liquid-glass="pill"
            data-glass-radius="999"
          >
            <button
              type="button"
              className="stepper-arrow-btn"
              disabled={safeStageIdx <= 0}
              onClick={() => applyLiveStage(safeStageIdx - 1)}
              title="上一步"
              aria-label="上一步"
            >
              <ChevronLeft size={16} />
            </button>

            <button
              type="button"
              className="stepper-label-btn"
              onClick={() => applyLiveStage((safeStageIdx + 1) % liveStages.length)}
              title="点击步进演示下一步（含实时平滑转腕动画）"
            >
              {liveStages[safeStageIdx].label}
            </button>

            <button
              type="button"
              className="stepper-arrow-btn"
              disabled={safeStageIdx >= liveStages.length - 1}
              onClick={() => applyLiveStage(safeStageIdx + 1)}
              title="下一步"
              aria-label="下一步"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        <div
          className="dock-capsule glass-surface"
          data-liquid-glass="pill"
          data-glass-radius="999"
        >
          <button
            type="button"
            className={`dock-seg-btn ${params.showHand ? 'active' : ''}`}
            onClick={() => handlePatchParams({ showHand: !params.showHand })}
            title="呼出或隐藏 3D 手模"
          >
            <Hand size={14} /> <span className="dock-txt-full">{params.showHand ? '3D 手' : '无手'}</span>
            <span className="dock-txt-short">手</span>
          </button>

          <button
            type="button"
            className={`dock-seg-btn ${params.showFieldLines ? 'active' : ''}`}
            onClick={() => handlePatchParams({ showFieldLines: !params.showFieldLines })}
            title="开启或隐藏 3D 磁感线"
          >
            <Magnet size={14} /> <span className="dock-txt-full">磁感线</span>
            <span className="dock-txt-short">磁场</span>
          </button>

          {(sceneId === 'parallel-wires' ||
            sceneId === 'ampere' ||
            sceneId === 'lorentz' ||
            sceneId === 'inclined-rail' ||
            sceneId === 'sandbox') && (
            <button
              type="button"
              className={`dock-seg-btn ${params.showMotionTrend ? 'active' : ''}`}
              onClick={() => handlePatchParams({ showMotionTrend: !params.showMotionTrend })}
              title="开启或关闭理想化运动趋势（轨迹 / 相吸相斥 / 螺旋线）"
            >
              <TrendingUp size={14} /> <span className="dock-txt-full">运动趋势</span>
              <span className="dock-txt-short">趋势</span>
            </button>
          )}

          {hasAnimation && (
            <button
              type="button"
              className="dock-seg-btn"
              onClick={() => handlePatchParams({ isPlaying: !params.isPlaying })}
              title={params.isPlaying ? '暂停物理动画' : '播放物理动画'}
            >
              {params.isPlaying ? <Pause size={14} /> : <Play size={14} />}
            </button>
          )}
        </div>
      </div>

      {/* Floating Right Liquid Glass Inspector Sheet */}
      {inspectorOpen && (
        <aside
          className="floating-inspector glass-sheet"
          aria-label="参数设置面板"
          data-liquid-glass="sheet"
          data-glass-radius="24"
        >
          <div className="sheet-grabber" aria-hidden="true" />
          <div className="sheet-header">
            <span className="sheet-title">{activeMeta.shortName} · 参数设置</span>
            <div className="sheet-header-actions">
              <button
                type="button"
                className="icon-btn-sm"
                title="恢复默认参数"
                onClick={() =>
                  setParams((prev) => ({
                    ...getDefaultParamsForScene(sceneId),
                    showLabels: prev.showLabels,
                  }))
                }
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="icon-btn-sm"
                title="收起面板"
                onClick={() => setInspectorOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <ControlPanel
            sceneId={sceneId}
            params={params}
            onPatchParams={handlePatchParams}
            sandboxObjects={sandboxObjects}
            selectedSandboxId={selectedSandboxId}
            onSelectSandboxId={setSelectedSandboxId}
            onAddSandboxObject={handleAddSandboxObject}
            onUpdateSandboxObject={handleUpdateSandboxObject}
            onDeleteSandboxObject={handleDeleteSandboxObject}
            onDuplicateSandboxObject={handleDuplicateSandboxObject}
            onLoadSandboxTemplate={(objs) => {
              setSandboxObjects(objs);
              setSelectedSandboxId(objs[0]?.id ?? null);
            }}
          />
        </aside>
      )}

      {/* Floating Right Liquid Glass GIF Storyboard Studio Sheet */}
      <GifStudioDrawer
        open={gifOpen}
        steps={currentGifSteps}
        showLabels={params.showLabels}
        onToggleLabels={() => handlePatchParams({ showLabels: !params.showLabels })}
        isExporting={isExportingGif}
        progress={gifProgress}
        progressText={gifProgressText}
        gifUrl={gifUrl}
        gifBlob={gifBlob}
        onClose={() => setGifOpen(false)}
        onUpdateSteps={updateCurrentSteps}
        onResetDefaultSteps={() => updateCurrentSteps(createDefaultGifSteps(sceneId, params))}
        onCaptureCurrentStep={handleCaptureCurrentStep}
        onPreviewStep={handlePreviewStep}
        onPreviewAll={handlePreviewAll}
        onExportGif={handleExportGif}
      />
    </div>
  );
};
