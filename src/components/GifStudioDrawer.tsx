import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Download,
  Film,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { CameraPreset, GifStep, SceneParams } from '../types';

interface GifStudioDrawerProps {
  open: boolean;
  steps: GifStep[];
  showLabels: boolean;
  onToggleLabels: () => void;
  isExporting: boolean;
  progress: number;
  progressText: string;
  gifUrl: string | null;
  gifBlob: Blob | null;
  onClose: () => void;
  onUpdateSteps: (next: GifStep[]) => void;
  onResetDefaultSteps: () => void;
  onCaptureCurrentStep: () => void;
  onPreviewStep: (step: GifStep) => void;
  onPreviewAll: () => void;
  onExportGif: () => void;
}

export const GifStudioDrawer: React.FC<GifStudioDrawerProps> = ({
  open,
  steps,
  showLabels,
  onToggleLabels,
  isExporting,
  progress,
  progressText,
  gifUrl,
  gifBlob,
  onClose,
  onUpdateSteps,
  onResetDefaultSteps,
  onCaptureCurrentStep,
  onPreviewStep,
  onPreviewAll,
  onExportGif,
}) => {
  const [canShareFile, setCanShareFile] = useState(false);

  useEffect(() => {
    setCanShareFile(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  if (!open) return null;

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const copy = [...steps];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onUpdateSteps(copy);
  };

  const patchStep = (index: number, patch: Partial<GifStep>) => {
    const copy = steps.map((s, i) => (i === index ? { ...s, ...patch } : s));
    onUpdateSteps(copy);
  };

  const patchStepOverride = (index: number, ov: Partial<SceneParams>) => {
    const copy = steps.map((s, i) =>
      i === index ? { ...s, overrides: { ...s.overrides, ...ov } } : s,
    );
    onUpdateSteps(copy);
  };

  const deleteStep = (index: number) => {
    onUpdateSteps(steps.filter((_, i) => i !== index));
  };

  const handleDownload = () => {
    if (!gifUrl) return;
    const a = document.createElement('a');
    a.href = gifUrl;
    a.download = `电磁定则演示-${Date.now()}.gif`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleShare = async () => {
    if (!gifBlob || !navigator.share) return;
    try {
      const file = new File([gifBlob], '电磁定则演示.gif', { type: 'image/gif' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: '3D 电磁学定则动态演示 GIF',
        });
      } else {
        handleDownload();
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const totalSec = steps.reduce((sum, s) => sum + s.durationSec, 0);

  return (
    <div className="gif-drawer" data-liquid-glass="sheet" data-glass-radius="24">
      <div className="sheet-grabber" aria-hidden="true" />
      <div className="gif-drawer-head">
        <div className="gif-head-title">
          <Film size={18} />
          <div>
            <h3>分步动画编排 & 一键生成 GIF</h3>
            <span>共 {steps.length} 步 · 预计 {totalSec.toFixed(1)} 秒 · 纯本地离线编码</span>
          </div>
        </div>
        <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="关闭 GIF 工作台">
          <X size={18} />
        </button>
      </div>

      <div className="gif-action-strip">
        <button
          type="button"
          className="btn-secondary"
          onClick={onCaptureCurrentStep}
          disabled={isExporting}
        >
          <Camera size={15} /> + 拍下当前画面为一步
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={onPreviewAll}
          disabled={isExporting || steps.length === 0}
        >
          <Play size={15} /> 预演顺序
        </button>
        <button
          type="button"
          className={`btn-secondary ${!showLabels ? 'active-clean' : ''}`}
          onClick={onToggleLabels}
          disabled={isExporting}
          title="切换导出 GIF 时是否保留 3D 悬浮文字标注"
        >
          <Tag size={14} /> {showLabels ? '3D标注：开' : '纯净无标注'}
        </button>
        <button
          type="button"
          className="btn-ghost"
          onClick={onResetDefaultSteps}
          disabled={isExporting}
          title="恢复默认教学步骤"
        >
          <RotateCcw size={14} /> 默认剧本
        </button>
      </div>

      <div className="gif-steps-list">
        {steps.map((step, idx) => (
          <div key={step.id} className="gif-step-card">
            <div className="gif-step-top">
              <button
                type="button"
                className="step-index-pill"
                onClick={() => onPreviewStep(step)}
                title="点击在画布中预览这一步"
              >
                第 {idx + 1} 步 · 预览
              </button>
              <div className="step-reorder-btns">
                <button
                  type="button"
                  className="icon-btn-xs"
                  disabled={idx === 0 || isExporting}
                  onClick={() => moveStep(idx, -1)}
                  title="上移"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn-xs"
                  disabled={idx === steps.length - 1 || isExporting}
                  onClick={() => moveStep(idx, 1)}
                  title="下移"
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn-xs danger"
                  disabled={steps.length <= 1 || isExporting}
                  onClick={() => deleteStep(idx)}
                  title="删除"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            <input
              type="text"
              className="caption-input"
              value={step.caption}
              placeholder="输入底部字幕解说..."
              onChange={(e) => patchStep(idx, { caption: e.target.value })}
            />

            <div className="gif-step-meta">
              <select
                className="mini-select"
                value={step.customCamera ? 'custom' : step.cameraPreset ?? '3d'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'custom') return;
                  patchStep(idx, {
                    cameraPreset: val as CameraPreset,
                    customCamera: undefined,
                  });
                }}
              >
                {step.customCamera && <option value="custom">已拍自定义机位</option>}
                <option value="2d">2D 习题正视</option>
                <option value="3d">3D 立体视角</option>
                <option value="first-person">第一人称伸手</option>
              </select>

              <label className="dur-chip">
                <span>时长</span>
                <input
                  type="number"
                  min={0.5}
                  max={5}
                  step={0.2}
                  value={step.durationSec}
                  onChange={(e) =>
                    patchStep(idx, { durationSec: Math.max(0.5, Number(e.target.value) || 1.2) })
                  }
                />
                <span>s</span>
              </label>

              <button
                type="button"
                className={`mini-toggle ${step.overrides.showHand !== false ? 'on' : ''}`}
                onClick={() =>
                  patchStepOverride(idx, {
                    showHand: step.overrides.showHand === false ? true : false,
                  })
                }
              >
                {step.overrides.showHand === false ? '无手模' : '有手模'}
              </button>

              <button
                type="button"
                className={`mini-toggle ${step.animatePhysics ? 'on' : ''}`}
                onClick={() => patchStep(idx, { animatePhysics: !step.animatePhysics })}
              >
                {step.animatePhysics ? '播运动' : '静态帧'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Export button & Progress */}
      <div className="gif-footer">
        {isExporting ? (
          <div className="export-progress-box">
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="progress-text">
              <span>{progressText}</span>
              <strong>{progress}%</strong>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn-primary-full"
            onClick={onExportGif}
            disabled={steps.length === 0}
          >
            <Sparkles size={17} /> 一键生成高清教学 GIF 动图
          </button>
        )}

        {gifUrl && gifBlob && !isExporting && (
          <div className="gif-result-box">
            <img src={gifUrl} alt="生成的3D电磁定则教学GIF" className="gif-preview-img" />
            <div className="gif-result-meta">
              <span>已生成 · {(gifBlob.size / 1024).toFixed(0)} KB</span>
              <div className="gif-result-btns">
                <button type="button" className="btn-secondary" onClick={handleDownload}>
                  <Download size={14} /> 下载 GIF
                </button>
                {canShareFile && (
                  <button type="button" className="btn-secondary" onClick={handleShare}>
                    <Share2 size={14} /> 分享 / 存相册
                  </button>
                )}
              </div>
            </div>
            <p className="ipad-tip">iPad Safari 提示：也可直接长按上方动图 → 选择「储存到照片」插入课件。</p>
          </div>
        )}
      </div>
    </div>
  );
};
