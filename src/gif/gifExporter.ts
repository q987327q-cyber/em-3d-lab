import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { CameraPose, GifStep, SceneParams, ThemeMode } from '../types';
import { Viewport3DHandle } from '../components/Viewport3D';

export interface ExportGifOptions {
  steps: GifStep[];
  baseParams: SceneParams;
  theme: ThemeMode;
  viewport: Viewport3DHandle;
  applyStepParams: (next: SceneParams) => Promise<void>;
  onProgress: (percent: number, statusText: string) => void;
  width?: number;
  height?: number;
  fps?: number;
}

function lerpNum(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  return {
    position: {
      x: lerpNum(a.position.x, b.position.x, t),
      y: lerpNum(a.position.y, b.position.y, t),
      z: lerpNum(a.position.z, b.position.z, t),
    },
    target: {
      x: lerpNum(a.target.x, b.target.x, t),
      y: lerpNum(a.target.y, b.target.y, t),
      z: lerpNum(a.target.z, b.target.z, t),
    },
  };
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function waitPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function drawCaptionOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stepIndex: number,
  totalSteps: number,
  caption: string,
  theme: ThemeMode,
) {
  const barH = 52;
  const barY = h - barH;
  const isDark = theme === 'dark';

  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(15, 23, 42, 0.86)';
  ctx.fillRect(0, barY, w, barH);

  // Progress accent line along top of caption bar
  const progressRatio = (stepIndex + 1) / Math.max(1, totalSteps);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, barY, w * progressRatio, 3);

  // Step pill
  const badgeText = `${stepIndex + 1}/${totalSteps}`;
  ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const badgeW = 46;
  ctx.fillStyle = '#ea580c';
  ctx.beginPath();
  ctx.roundRect(12, barY + 13, badgeW, 26, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 12 + badgeW / 2, barY + 26);

  // Caption text (auto-shrink if long)
  let fontSize = 17;
  const maxTextW = w - 80;
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
  while (ctx.measureText(caption).width > maxTextW && fontSize > 12) {
    fontSize -= 1;
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
  }
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(caption, 68, barY + 27);
}

/**
 * Deterministic client-side GIF89a exporter using `gifenc`.
 * Works 100% offline in iPad Safari with zero server or WASM dependencies.
 */
export async function exportStoryboardToGif(options: ExportGifOptions): Promise<Blob> {
  const {
    steps,
    baseParams,
    theme,
    viewport,
    applyStepParams,
    onProgress,
    width = 560,
    height = 380,
    fps = 12,
  } = options;

  if (steps.length === 0) {
    throw new Error('至少需要 1 个步骤才能生成 GIF');
  }

  const savedCamera = viewport.getCameraPose();
  const encoder = GIFEncoder();
  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const ctx = offCanvas.getContext('2d', { willReadFrequently: true })!;

  const delayMs = Math.round(1000 / fps);
  const totalFrames = steps.reduce((acc, s) => acc + Math.max(4, Math.round(s.durationSec * fps)), 0);
  let renderedFrames = 0;
  let physicsTime = 0;
  let prevPose: CameraPose | null = null;
  let prevWristRoll: number | null = null;

  try {
    for (let sIdx = 0; sIdx < steps.length; sIdx++) {
      const step = steps[sIdx];
      const stepParams: SceneParams = {
        ...baseParams,
        ...step.overrides,
        showLabels: step.overrides.showLabels ?? baseParams.showLabels,
        isPlaying: false, // Freeze background rAF timer during deterministic capture
      };

      onProgress(
        Math.round((renderedFrames / totalFrames) * 96),
        `正在渲染第 ${sIdx + 1}/${steps.length} 步：${step.title}`,
      );

      await applyStepParams(stepParams);
      await waitPaint();

      const targetPose: CameraPose = step.customCamera
        ? step.customCamera
        : viewport.getPresetPose(step.cameraPreset ?? '3d');
      const startPose = prevPose ?? targetPose;
      const targetRoll = stepParams.wristRoll;
      const startRoll = prevWristRoll ?? targetRoll;

      const stepFrames = Math.max(4, Math.round(step.durationSec * fps));
      // Smoothly transition camera over the first 45% of the step, and wrist roll over the first 75%
      const transitionFrames = prevPose ? Math.max(3, Math.round(stepFrames * 0.45)) : 1;
      const rollFrames = Math.max(3, Math.round(stepFrames * 0.72));

      for (let f = 0; f < stepFrames; f++) {
        const camT =
          transitionFrames > 1 ? easeInOutCubic(Math.min(1, f / (transitionFrames - 1))) : 1;
        const pose = lerpPose(startPose, targetPose, camT);
        const rollT = rollFrames > 1 ? easeInOutCubic(Math.min(1, f / (rollFrames - 1))) : 1;
        const curRoll = lerpNum(startRoll, targetRoll, rollT);

        if (step.animatePhysics) {
          physicsTime += 1 / fps;
        } else {
          physicsTime += 0.25 / fps; // Gentle pulse for hand highlights
        }

        const webglCanvas = viewport.renderDeterministicFrame(
          pose,
          physicsTime,
          stepParams.handStep,
          curRoll,
        );
        if (!webglCanvas) continue;

        // Draw WebGL frame with aspect-contain so no arrows or 3D labels ever get cropped!
        const viewH = height - 52;
        ctx.fillStyle = theme === 'dark' ? '#0d0e12' : '#f5f5f7';
        ctx.fillRect(0, 0, width, height);

        const srcAspect = webglCanvas.width / Math.max(1, webglCanvas.height);
        const dstAspect = width / viewH;
        let dw = width;
        let dh = viewH;
        let dx = 0;
        let dy = 0;
        if (srcAspect > dstAspect) {
          dh = width / srcAspect;
          dy = (viewH - dh) / 2;
        } else {
          dw = viewH * srcAspect;
          dx = (width - dw) / 2;
        }
        ctx.drawImage(webglCanvas, 0, 0, webglCanvas.width, webglCanvas.height, dx, dy, dw, dh);

        drawCaptionOverlay(
          ctx,
          width,
          height,
          sIdx,
          steps.length,
          step.caption || step.title,
          theme,
        );

        const rgba = ctx.getImageData(0, 0, width, height).data;
        const palette = quantize(rgba, 256);
        const index = applyPalette(rgba, palette);
        encoder.writeFrame(index, width, height, {
          palette,
          delay: delayMs,
          repeat: 0,
        });

        renderedFrames++;
        if (renderedFrames % 3 === 0) {
          onProgress(
            Math.min(97, Math.round((renderedFrames / totalFrames) * 96)),
            `正在编码 GIF 帧 (${renderedFrames}/${totalFrames})...`,
          );
          // Yield briefly so UI progress bar stays responsive on iPad
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      prevPose = targetPose;
      prevWristRoll = targetRoll;
    }

    encoder.finish();
    onProgress(100, 'GIF 生成完成！');
    const bytes = encoder.bytes();
    return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
  } finally {
    // Restore original user params & camera pose cleanly
    await applyStepParams(baseParams);
    await waitPaint();
    viewport.setCameraPose(savedCamera, true);
  }
}
