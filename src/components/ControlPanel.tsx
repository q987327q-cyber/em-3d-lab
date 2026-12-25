import React, { useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Layers,
  Magnet,
  Plus,
  Sliders,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  CardinalDir,
  SandboxObject,
  SandboxObjKind,
  SceneId,
  SceneParams,
  SphericalDir,
} from '../types';
import { cardinalToSpherical } from '../physics/emEngine';
import { SANDBOX_TEMPLATES } from '../scene/defaultData';

interface DirectionControlProps {
  label: string;
  accent: 'b' | 'iv';
  value: SphericalDir;
  onChange: (next: SphericalDir) => void;
  showObliquePresets?: boolean;
  onObliquePreset?: (next: SphericalDir) => void;
}

const CARDINALS: { dir: CardinalDir; label: string }[] = [
  { dir: '+X', label: '→ 右' },
  { dir: '-X', label: '← 左' },
  { dir: '+Y', label: '↑ 上' },
  { dir: '-Y', label: '↓ 下' },
  { dir: '-Z', label: '× 向里' },
  { dir: '+Z', label: '⊙ 向外' },
];

const DirectionControl: React.FC<DirectionControlProps> = ({
  label,
  accent,
  value,
  onChange,
  showObliquePresets,
  onObliquePreset,
}) => {
  const [showCustom, setShowCustom] = useState(false);

  const isMatched = (dir: CardinalDir) => {
    const target = cardinalToSpherical(dir);
    if (Math.abs(target.pitch) === 90) {
      return Math.abs(value.pitch - target.pitch) < 4;
    }
    const yawDiff = Math.abs((((value.yaw - target.yaw) % 360) + 540) % 360 - 180);
    return yawDiff < 4 && Math.abs(value.pitch - target.pitch) < 4;
  };

  return (
    <div className="insp-section">
      <div className="insp-head">
        <span className="insp-label">
          <span className={`insp-dot ${accent}`} />
          {label}
        </span>
        <button
          type="button"
          className="text-action-btn"
          onClick={() => setShowCustom((v) => !v)}
        >
          <Sliders size={12} />
          {showCustom ? '收起角度' : '任意 3D 角'}
        </button>
      </div>

      <div className="dir-pad">
        {CARDINALS.map((c) => (
          <button
            key={c.dir}
            type="button"
            className={`dir-key ${isMatched(c.dir) ? `active-${accent}` : ''}`}
            onClick={() => onChange(cardinalToSpherical(c.dir))}
          >
            {c.label}
          </button>
        ))}
      </div>

      {showObliquePresets && (
        <div className="oblique-row">
          <span className="oblique-tag">斜交分解：</span>
          <button
            type="button"
            className="oblique-pill"
            onClick={() => (onObliquePreset ?? onChange)({ yaw: -45, pitch: 0 })}
          >
            斜交 45°
          </button>
          <button
            type="button"
            className="oblique-pill"
            onClick={() => (onObliquePreset ?? onChange)({ yaw: -60, pitch: 0 })}
          >
            斜交 60°
          </button>
          <button
            type="button"
            className="oblique-pill"
            onClick={() => (onObliquePreset ?? onChange)({ yaw: -135, pitch: 0 })}
          >
            钝角 135°
          </button>
        </div>
      )}

      {showCustom && (
        <div className="slider-stack">
          <label className="ios-slider-row">
            <div className="ios-slider-head">
              <span>水平角 Yaw</span>
              <span>{value.yaw}°</span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={5}
              value={value.yaw}
              onChange={(e) => onChange({ ...value, yaw: Number(e.target.value) })}
            />
          </label>
          <label className="ios-slider-row">
            <div className="ios-slider-head">
              <span>俯仰角 Pitch</span>
              <span>{value.pitch}°</span>
            </div>
            <input
              type="range"
              min={-90}
              max={90}
              step={5}
              value={value.pitch}
              onChange={(e) => onChange({ ...value, pitch: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
    </div>
  );
};

interface ControlPanelProps {
  sceneId: SceneId;
  params: SceneParams;
  onPatchParams: (patch: Partial<SceneParams>) => void;
  sandboxObjects: SandboxObject[];
  selectedSandboxId: string | null;
  onSelectSandboxId: (id: string | null) => void;
  onAddSandboxObject: (kind: SandboxObjKind, infiniteWire?: boolean) => void;
  onUpdateSandboxObject: (id: string, patch: Partial<SandboxObject>) => void;
  onDeleteSandboxObject: (id: string) => void;
  onDuplicateSandboxObject: (id: string) => void;
  onLoadSandboxTemplate: (objects: SandboxObject[]) => void;
}

const SANDBOX_ADD_ITEMS: { kind: SandboxObjKind; label: string; infinite?: boolean }[] = [
  { kind: 'uniform-field', label: '匀强磁场区' },
  { kind: 'wire', label: '无限长导线 (∞)', infinite: true },
  { kind: 'wire', label: '有限长直导线', infinite: false },
  { kind: 'loop', label: '环形线圈' },
  { kind: 'solenoid', label: '通电螺线管' },
  { kind: 'particle', label: '带电粒子' },
  { kind: 'compass', label: '3D 小磁针' },
  { kind: 'paper-plane', label: '2D 纸面' },
];

export const ControlPanel: React.FC<ControlPanelProps> = ({
  sceneId,
  params,
  onPatchParams,
  sandboxObjects,
  selectedSandboxId,
  onSelectSandboxId,
  onAddSandboxObject,
  onUpdateSandboxObject,
  onDeleteSandboxObject,
  onDuplicateSandboxObject,
  onLoadSandboxTemplate,
}) => {
  const selectedObj =
    sandboxObjects.find((o) => o.id === selectedSandboxId) ?? sandboxObjects[0] ?? null;

  return (
    <div className="sheet-scroll">
      {/* Section 1: Hand Display & Wrist Roll */}
      <div className="insp-section">
        <div className="insp-head">
          <span className="insp-label">3D 手模与辅助视图</span>
        </div>

        <div className="ios-seg-row">
          <button
            type="button"
            className={`ios-seg-btn ${params.showHand ? 'active' : ''}`}
            onClick={() => onPatchParams({ showHand: !params.showHand })}
          >
            {params.showHand ? <Eye size={13} /> : <EyeOff size={13} />}
            {params.showHand ? '显示手模' : '隐藏手模'}
          </button>
          <button
            type="button"
            className={`ios-seg-btn ${params.handTranslucent ? 'active' : ''}`}
            onClick={() => onPatchParams({ handTranslucent: !params.handTranslucent })}
          >
            <Layers size={13} />
            {params.handTranslucent ? '半透明穿掌' : '实体材质'}
          </button>
        </div>

        <div className="ios-seg-row">
          <button
            type="button"
            className={`ios-seg-btn ${params.showFieldLines ? 'active-blue' : ''}`}
            onClick={() => onPatchParams({ showFieldLines: !params.showFieldLines })}
          >
            <Magnet size={13} />
            {params.showFieldLines ? '3D 磁感线：开' : '3D 磁感线：关'}
          </button>
          <button
            type="button"
            className={`ios-seg-btn ${params.showMotionTrend ? 'active-blue' : ''}`}
            onClick={() => onPatchParams({ showMotionTrend: !params.showMotionTrend })}
          >
            <TrendingUp size={13} />
            {params.showMotionTrend ? '运动趋势：开' : '运动趋势：关'}
          </button>
        </div>

        {(sceneId === 'ampere' ||
          sceneId === 'lorentz' ||
          sceneId === 'right-hand' ||
          sceneId === 'right-then-left' ||
          sceneId === 'circular-motion') && (
          <div className="ios-seg-row">
            <button
              type="button"
              className={`ios-seg-btn ${params.showPaperPlane ? 'active' : ''}`}
              onClick={() => onPatchParams({ showPaperPlane: !params.showPaperPlane })}
            >
              2D 纸面 (×/⊙)
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.showDecomposition ? 'active' : ''}`}
              onClick={() => onPatchParams({ showDecomposition: !params.showDecomposition })}
            >
              斜交分解 (sinθ)
            </button>
          </div>
        )}

        <div className="ios-seg-row cols-4">
          <button
            type="button"
            className={`ios-seg-btn ${params.handStep === 1 ? 'active-cyan' : ''}`}
            onClick={() =>
              onPatchParams({ showHand: true, showDecomposition: true, handStep: 1 })
            }
          >
            ① 分解B
          </button>
          <button
            type="button"
            className={`ios-seg-btn ${params.handStep === 2 ? 'active-orange' : ''}`}
            onClick={() => onPatchParams({ showHand: true, handStep: 2, wristRoll: 90 })}
          >
            ② 穿掌心
          </button>
          <button
            type="button"
            className={`ios-seg-btn ${params.handStep === 3 ? 'active-green' : ''}`}
            onClick={() => onPatchParams({ showHand: true, handStep: 3 })}
          >
            ③ 对方向
          </button>
          <button
            type="button"
            className={`ios-seg-btn ${params.handStep === 4 ? 'active-red' : ''}`}
            onClick={() => onPatchParams({ showHand: true, handStep: 4, wristRoll: 90 })}
          >
            ④ 出结果
          </button>
        </div>

        {params.showHand && (
          <label className="ios-slider-row">
            <div className="ios-slider-head">
              <span>手腕翻转迎向磁场</span>
              <span>{params.wristRoll}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={params.wristRoll}
              onChange={(e) => onPatchParams({ wristRoll: Number(e.target.value) })}
            />
          </label>
        )}
      </div>

      {/* Scene-specific sections */}
      {(sceneId === 'ampere' || sceneId === 'lorentz' || sceneId === 'right-hand') && (
        <>
          {sceneId === 'lorentz' && (
            <div className="insp-section">
              <div className="insp-head">
                <span className="insp-label">电荷电性（易错点对比）</span>
              </div>
              <div className="ios-seg-row">
                <button
                  type="button"
                  className={`ios-seg-btn ${params.chargeSign === 1 ? 'active-red' : ''}`}
                  onClick={() => onPatchParams({ chargeSign: 1 })}
                >
                  +q 正电荷 (四指指 v)
                </button>
                <button
                  type="button"
                  className={`ios-seg-btn ${params.chargeSign === -1 ? 'active-blue' : ''}`}
                  onClick={() => onPatchParams({ chargeSign: -1 })}
                >
                  -q 负电荷 (四指指 -v)
                </button>
              </div>
            </div>
          )}

          <DirectionControl
            label="磁场方向 B"
            accent="b"
            value={params.bDir}
            onChange={(bDir) => onPatchParams({ bDir })}
            showObliquePresets
            onObliquePreset={(bDir) =>
              onPatchParams({
                bDir,
                showDecomposition: true,
                showHand: true,
                handStep: 1,
                wristRoll: 90,
              })
            }
          />
          <DirectionControl
            label={
              sceneId === 'ampere'
                ? '电流方向 I'
                : sceneId === 'lorentz'
                  ? '粒子速度方向 v'
                  : '导体棒切割速度 v'
            }
            accent="iv"
            value={params.ivDir}
            onChange={(ivDir) => onPatchParams({ ivDir })}
          />
        </>
      )}

      {sceneId === 'ampere-rule' && (
        <div className="insp-section">
          <div className="insp-head">
            <span className="insp-label">安培定则三模型</span>
          </div>
          <div className="ios-seg-row cols-3">
            {(
              [
                ['wire', '直导线'],
                ['loop', '环形电流'],
                ['solenoid', '螺线管'],
              ] as const
            ).map(([k, text]) => (
              <button
                key={k}
                type="button"
                className={`ios-seg-btn ${params.ampereSubMode === k ? 'active-blue' : ''}`}
                onClick={() => onPatchParams({ ampereSubMode: k })}
              >
                {text}
              </button>
            ))}
          </div>
          <div className="ios-seg-row">
            <button
              type="button"
              className={`ios-seg-btn ${params.currentReversed ? 'active-orange' : ''}`}
              onClick={() => onPatchParams({ currentReversed: !params.currentReversed })}
            >
              反转电流 I
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.showCompassMatrix ? 'active' : ''}`}
              onClick={() => onPatchParams({ showCompassMatrix: !params.showCompassMatrix })}
            >
              3D 小磁针阵
            </button>
          </div>
        </div>
      )}

      {sceneId === 'parallel-wires' && (
        <>
          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">双杆电流关系（理想化模型）</span>
            </div>
            <div className="ios-seg-row cols-3">
              {(
                [
                  ['same', '同向相吸'],
                  ['opposite', '反向相斥'],
                  ['crossed', '交叉转动'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={`ios-seg-btn ${params.parallelMode === m ? 'active-blue' : ''}`}
                  onClick={() => onPatchParams({ parallelMode: m })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {params.parallelMode !== 'crossed' && (
            <div className="insp-section">
              <div className="insp-head">
                <span className="insp-label">
                  <span className="insp-dot b" /> 单杆磁场隔离分析
                </span>
              </div>
              <div className="ios-seg-row cols-3">
                <button
                  type="button"
                  className={`ios-seg-btn ${params.parallelFocus === 'rod1-to-rod2' ? 'active-cyan' : ''}`}
                  onClick={() =>
                    onPatchParams({ parallelFocus: 'rod1-to-rod2', showFieldLines: true })
                  }
                >
                  看杆1磁→杆2力
                </button>
                <button
                  type="button"
                  className={`ios-seg-btn ${params.parallelFocus === 'rod2-to-rod1' ? 'active-cyan' : ''}`}
                  onClick={() =>
                    onPatchParams({ parallelFocus: 'rod2-to-rod1', showFieldLines: true })
                  }
                >
                  看杆2磁→杆1力
                </button>
                <button
                  type="button"
                  className={`ios-seg-btn ${params.parallelFocus === 'both' ? 'active' : ''}`}
                  onClick={() => onPatchParams({ parallelFocus: 'both', showFieldLines: true })}
                >
                  双杆全显
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {sceneId === 'right-then-left' && (
        <div className="insp-section">
          <div className="insp-head">
            <span className="insp-label">「先右后左」演示阶段</span>
          </div>
          <div className="ios-seg-row cols-3">
            <button
              type="button"
              className={`ios-seg-btn ${params.rtlPhase === 'right' ? 'active-blue' : ''}`}
              onClick={() => onPatchParams({ rtlPhase: 'right' })}
            >
              ① 右手电流
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.rtlPhase === 'left' ? 'active-orange' : ''}`}
              onClick={() => onPatchParams({ rtlPhase: 'left' })}
            >
              ② 左手受力
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.rtlPhase === 'both' ? 'active' : ''}`}
              onClick={() => onPatchParams({ rtlPhase: 'both' })}
            >
              双步同显
            </button>
          </div>
          <div className="ios-seg-row">
            <button
              type="button"
              className="ios-seg-btn active"
              onClick={() => onPatchParams({ currentReversed: !params.currentReversed })}
            >
              切割：{params.currentReversed ? '← 向左' : '→ 向右'}
            </button>
            <button
              type="button"
              className="ios-seg-btn active"
              onClick={() =>
                onPatchParams({
                  bDir:
                    params.bDir.yaw < 0 ? { yaw: 90, pitch: 0 } : { yaw: -90, pitch: 0 },
                })
              }
            >
              磁场：{params.bDir.yaw < 0 ? '× 向里' : '⊙ 向外'}
            </button>
          </div>
        </div>
      )}

      {sceneId === 'inclined-rail' && (
        <>
          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">斜面与滑杆电流</span>
            </div>
            <label className="ios-slider-row">
              <div className="ios-slider-head">
                <span>斜面倾角 α</span>
                <span>{params.inclineAngle}°</span>
              </div>
              <input
                type="range"
                min={15}
                max={60}
                step={5}
                value={params.inclineAngle}
                onChange={(e) => onPatchParams({ inclineAngle: Number(e.target.value) })}
              />
            </label>
            <div className="ios-seg-row">
              <button
                type="button"
                className={`ios-seg-btn ${!params.currentReversed ? 'active-green' : ''}`}
                onClick={() => onPatchParams({ currentReversed: false })}
              >
                电流 ⊙ 向外
              </button>
              <button
                type="button"
                className={`ios-seg-btn ${params.currentReversed ? 'active-green' : ''}`}
                onClick={() => onPatchParams({ currentReversed: true })}
              >
                电流 × 向里
              </button>
            </div>
          </div>

          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">
                <span className="insp-dot b" /> 考题常见磁场方向
              </span>
            </div>
            <div className="dir-pad">
              {(
                [
                  ['vertical-up', '↑ 竖直向上'],
                  ['vertical-down', '↓ 竖直向下'],
                  ['perp-up', '↗ 垂直斜面'],
                  ['perp-down', '↙ 垂直向下'],
                  ['horizontal-right', '→ 水平向右'],
                  ['custom', '自由 3D 角'],
                ] as const
              ).map(([m, txt]) => (
                <button
                  key={m}
                  type="button"
                  className={`dir-key ${params.inclinedFieldMode === m ? 'active-b' : ''}`}
                  onClick={() => onPatchParams({ inclinedFieldMode: m })}
                >
                  {txt}
                </button>
              ))}
            </div>
          </div>

          {params.inclinedFieldMode === 'custom' && (
            <DirectionControl
              label="自定义磁场方向 B"
              accent="b"
              value={params.bDir}
              onChange={(bDir) => onPatchParams({ bDir })}
            />
          )}
        </>
      )}

      {sceneId === 'circular-motion' && (
        <>
          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">粒子电性与轨道半径 r = mv / qB</span>
            </div>
            <div className="ios-seg-row">
              <button
                type="button"
                className={`ios-seg-btn ${params.chargeSign === 1 ? 'active-red' : ''}`}
                onClick={() => onPatchParams({ chargeSign: 1 })}
              >
                +q 正电荷
              </button>
              <button
                type="button"
                className={`ios-seg-btn ${params.chargeSign === -1 ? 'active-blue' : ''}`}
                onClick={() => onPatchParams({ chargeSign: -1 })}
              >
                -q 负电荷
              </button>
            </div>
            <div className="slider-stack">
              <label className="ios-slider-row">
                <div className="ios-slider-head">
                  <span>粒子速度 v</span>
                  <span>{params.particleSpeed.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.1}
                  value={params.particleSpeed}
                  onChange={(e) => onPatchParams({ particleSpeed: Number(e.target.value) })}
                />
              </label>
              <label className="ios-slider-row">
                <div className="ios-slider-head">
                  <span>磁感应强度 B</span>
                  <span>{params.fieldStrength.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.1}
                  value={params.fieldStrength}
                  onChange={(e) => onPatchParams({ fieldStrength: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
          <DirectionControl
            label="匀强磁场方向 B"
            accent="b"
            value={params.bDir}
            onChange={(bDir) => onPatchParams({ bDir })}
          />
        </>
      )}

      {sceneId === 'hall-effect' && (
        <div className="insp-section">
          <div className="insp-head">
            <span className="insp-label">模式与载流子电性</span>
          </div>
          <div className="ios-seg-row">
            <button
              type="button"
              className={`ios-seg-btn ${params.hallSubMode === 'hall' ? 'active' : ''}`}
              onClick={() => onPatchParams({ hallSubMode: 'hall' })}
            >
              霍尔效应
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.hallSubMode === 'velocity-selector' ? 'active' : ''}`}
              onClick={() => onPatchParams({ hallSubMode: 'velocity-selector' })}
            >
              速度选择器
            </button>
          </div>
          <div className="ios-seg-row">
            <button
              type="button"
              className={`ios-seg-btn ${params.chargeSign === -1 ? 'active-blue' : ''}`}
              onClick={() => onPatchParams({ chargeSign: -1 })}
            >
              自由电子 (-q)
            </button>
            <button
              type="button"
              className={`ios-seg-btn ${params.chargeSign === 1 ? 'active-red' : ''}`}
              onClick={() => onPatchParams({ chargeSign: 1 })}
            >
              正电荷 (+q)
            </button>
          </div>
          <button
            type="button"
            className="dir-key"
            onClick={() => onPatchParams({ currentReversed: !params.currentReversed })}
          >
            磁场方向：{params.currentReversed ? '⊙ 垂直向外' : '× 垂直向里'}（点击反转）
          </button>

          {params.hallSubMode === 'velocity-selector' && (
            <div className="slider-stack">
              <label className="ios-slider-row">
                <div className="ios-slider-head">
                  <span>入射速度 v</span>
                  <span>{params.particleSpeed.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.1}
                  value={params.particleSpeed}
                  onChange={(e) => onPatchParams({ particleSpeed: Number(e.target.value) })}
                />
              </label>
              <label className="ios-slider-row">
                <div className="ios-slider-head">
                  <span>临界速度 E/B</span>
                  <span>{params.fieldStrength.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.1}
                  value={params.fieldStrength}
                  onChange={(e) => onPatchParams({ fieldStrength: Number(e.target.value) })}
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* 3D Free Sandbox Mode Controls */}
      {sceneId === 'sandbox' && (
        <>
          <div className="sandbox-drag-banner">
            操作提示：点选物体后可直接在 3D 画面拖动；点击组件右侧「🧲」图标可锁定只看该物体的 3D 磁感线，再点另一根杆看受力！
          </div>

          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">
                <span className="insp-dot b" /> 3D 磁感线显示模式
              </span>
            </div>
            <div className="ios-seg-row cols-3">
              <button
                type="button"
                className={`ios-seg-btn ${params.showFieldLines && !params.sandboxFieldFocusId ? 'active-blue' : ''}`}
                onClick={() => onPatchParams({ showFieldLines: true, sandboxFieldFocusId: null })}
              >
                全部显示
              </button>
              <button
                type="button"
                className={`ios-seg-btn ${params.showFieldLines && Boolean(params.sandboxFieldFocusId) ? 'active-cyan' : ''}`}
                onClick={() => {
                  const isSource = (o: SandboxObject) =>
                    o.kind === 'wire' ||
                    o.kind === 'loop' ||
                    o.kind === 'solenoid' ||
                    o.kind === 'uniform-field';
                  const target =
                    (selectedObj && isSource(selectedObj) ? selectedObj : sandboxObjects.find(isSource)) ??
                    null;
                  onPatchParams({
                    showFieldLines: true,
                    sandboxFieldFocusId: target ? target.id : null,
                  });
                }}
              >
                只看单源
              </button>
              <button
                type="button"
                className={`ios-seg-btn ${!params.showFieldLines ? 'active' : ''}`}
                onClick={() => onPatchParams({ showFieldLines: false })}
              >
                全部隐藏
              </button>
            </div>
            {params.showFieldLines && params.sandboxFieldFocusId && (
              <div className="insp-head" style={{ marginTop: 2 }}>
                <span style={{ fontSize: 11, color: 'var(--sys-cyan)', fontWeight: 650 }}>
                  当前已锁定仅显示「
                  {sandboxObjects.find((o) => o.id === params.sandboxFieldFocusId)?.name ?? '单源'}
                  」的磁感线
                </span>
              </div>
            )}
          </div>

          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">快捷实验模板</span>
              <button
                type="button"
                className="text-action-btn danger"
                onClick={() => onLoadSandboxTemplate([])}
              >
                清空台面
              </button>
            </div>
            <div className="template-stack">
              {SANDBOX_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="tpl-card"
                  onClick={() =>
                    onLoadSandboxTemplate(
                      tpl.objects.map((o) => ({
                        ...o,
                        position: { ...o.position },
                        direction: { ...o.direction },
                      })),
                    )
                  }
                >
                  <strong>{tpl.name}</strong>
                  <span>{tpl.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">
                <Plus size={13} /> 添加 3D 物理组件
              </span>
            </div>
            <div className="add-obj-grid">
              {SANDBOX_ADD_ITEMS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="add-pill-btn"
                  onClick={() => onAddSandboxObject(item.kind, item.infinite)}
                >
                  + {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="insp-section">
            <div className="insp-head">
              <span className="insp-label">台上组件 ({sandboxObjects.length})</span>
            </div>
            {sandboxObjects.length === 0 ? (
              <div className="empty-hint">台面为空，点击上方按钮自由添加物理组件</div>
            ) : (
              <div className="obj-list">
                {sandboxObjects.map((obj) => (
                  <div
                    key={obj.id}
                    className={`obj-item ${selectedObj?.id === obj.id ? 'selected' : ''}`}
                    onClick={() => onSelectSandboxId(obj.id)}
                  >
                    <span>{obj.name}</span>
                    <div className="obj-item-btns">
                      {(obj.kind === 'wire' ||
                        obj.kind === 'loop' ||
                        obj.kind === 'solenoid' ||
                        obj.kind === 'uniform-field') && (
                        <button
                          type="button"
                          className="icon-btn-xs"
                          style={
                            params.showFieldLines && params.sandboxFieldFocusId === obj.id
                              ? { background: 'var(--sys-blue)', color: '#fff' }
                              : undefined
                          }
                          title={
                            params.sandboxFieldFocusId === obj.id
                              ? '取消单独查看该物体磁感线'
                              : '锁定只看此物体的 3D 磁感线'
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onPatchParams({
                              showFieldLines: true,
                              sandboxFieldFocusId:
                                params.sandboxFieldFocusId === obj.id ? null : obj.id,
                            });
                          }}
                        >
                          <Magnet size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn-xs"
                        title="复制"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateSandboxObject(obj.id);
                        }}
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-xs danger"
                        title="删除"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSandboxObject(obj.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {selectedObj && (
            <>
              <div className="insp-section">
                <div className="insp-head">
                  <span className="insp-label">调整：{selectedObj.name}</span>
                </div>

                {(selectedObj.kind === 'wire' ||
                  selectedObj.kind === 'loop' ||
                  selectedObj.kind === 'solenoid' ||
                  selectedObj.kind === 'uniform-field') && (
                  <button
                    type="button"
                    className={`dir-key ${params.sandboxFieldFocusId === selectedObj.id ? 'active-b' : ''}`}
                    onClick={() =>
                      onPatchParams({
                        showFieldLines: true,
                        sandboxFieldFocusId:
                          params.sandboxFieldFocusId === selectedObj.id ? null : selectedObj.id,
                      })
                    }
                  >
                    {params.sandboxFieldFocusId === selectedObj.id
                      ? '✓ 正在单独显示此对象 3D 磁感线（点此恢复全部）'
                      : '单独查看此对象的 3D 磁感线（隔离其他磁场）'}
                  </button>
                )}

                {selectedObj.kind === 'wire' && (
                  <div className="ios-seg-row">
                    <button
                      type="button"
                      className={`ios-seg-btn ${selectedObj.infinite ? 'active-cyan' : ''}`}
                      onClick={() => onUpdateSandboxObject(selectedObj.id, { infinite: true })}
                    >
                      无限长 (忽略力矩)
                    </button>
                    <button
                      type="button"
                      className={`ios-seg-btn ${!selectedObj.infinite ? 'active' : ''}`}
                      onClick={() => onUpdateSandboxObject(selectedObj.id, { infinite: false })}
                    >
                      有限长 (含力矩)
                    </button>
                  </div>
                )}

                {(selectedObj.kind === 'wire' || selectedObj.kind === 'particle') && (
                  <div className="ios-seg-row">
                    <button
                      type="button"
                      className={`ios-seg-btn ${selectedObj.handRole === 'force' ? 'active-orange' : ''}`}
                      onClick={() =>
                        onUpdateSandboxObject(selectedObj.id, { handRole: 'force' })
                      }
                    >
                      左手 · 判磁力
                    </button>
                    {selectedObj.kind === 'wire' && (
                      <button
                        type="button"
                        className={`ios-seg-btn ${selectedObj.handRole === 'field' ? 'active-blue' : ''}`}
                        onClick={() =>
                          onUpdateSandboxObject(selectedObj.id, { handRole: 'field' })
                        }
                      >
                        右手 · 判磁场
                      </button>
                    )}
                  </div>
                )}

                {(selectedObj.kind === 'wire' ||
                  selectedObj.kind === 'loop' ||
                  selectedObj.kind === 'solenoid' ||
                  selectedObj.kind === 'particle') && (
                  <div className="ios-seg-row">
                    <button
                      type="button"
                      className={`ios-seg-btn ${selectedObj.chargeSign === 1 ? 'active-red' : ''}`}
                      onClick={() => onUpdateSandboxObject(selectedObj.id, { chargeSign: 1 })}
                    >
                      {selectedObj.kind === 'particle' ? '+q 正电荷' : '正向 (+)'}
                    </button>
                    <button
                      type="button"
                      className={`ios-seg-btn ${selectedObj.chargeSign === -1 ? 'active-blue' : ''}`}
                      onClick={() => onUpdateSandboxObject(selectedObj.id, { chargeSign: -1 })}
                    >
                      {selectedObj.kind === 'particle' ? '-q 负电荷' : '反向 (-)'}
                    </button>
                  </div>
                )}

                <div className="slider-stack">
                  <label className="ios-slider-row">
                    <div className="ios-slider-head">
                      <span>位置 X</span>
                      <span>{selectedObj.position.x.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={-3.5}
                      max={3.5}
                      step={0.1}
                      value={selectedObj.position.x}
                      onChange={(e) =>
                        onUpdateSandboxObject(selectedObj.id, {
                          position: { ...selectedObj.position, x: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                  <label className="ios-slider-row">
                    <div className="ios-slider-head">
                      <span>位置 Y</span>
                      <span>{selectedObj.position.y.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={-2.5}
                      max={2.5}
                      step={0.1}
                      value={selectedObj.position.y}
                      onChange={(e) =>
                        onUpdateSandboxObject(selectedObj.id, {
                          position: { ...selectedObj.position, y: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                  <label className="ios-slider-row">
                    <div className="ios-slider-head">
                      <span>位置 Z</span>
                      <span>{selectedObj.position.z.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={-3.0}
                      max={3.0}
                      step={0.1}
                      value={selectedObj.position.z}
                      onChange={(e) =>
                        onUpdateSandboxObject(selectedObj.id, {
                          position: { ...selectedObj.position, z: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                  <label className="ios-slider-row">
                    <div className="ios-slider-head">
                      <span>强度 / 大小</span>
                      <span>{selectedObj.magnitude.toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={3.0}
                      step={0.1}
                      value={selectedObj.magnitude}
                      onChange={(e) =>
                        onUpdateSandboxObject(selectedObj.id, { magnitude: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
              </div>

              {selectedObj.kind !== 'compass' && selectedObj.kind !== 'paper-plane' && (
                <DirectionControl
                  label={
                    selectedObj.kind === 'uniform-field'
                      ? '匀强磁场方向 B'
                      : selectedObj.kind === 'particle'
                        ? '粒子速度方向 v'
                        : '组件轴向 / 电流方向'
                  }
                  accent={selectedObj.kind === 'uniform-field' ? 'b' : 'iv'}
                  value={selectedObj.direction}
                  onChange={(direction) => onUpdateSandboxObject(selectedObj.id, { direction })}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
