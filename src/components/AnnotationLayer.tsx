import React, { useEffect, useRef, useState } from 'react';
import { Eraser, RotateCcw, X } from 'lucide-react';

interface Stroke {
  color: string;
  width: number;
  points: { x: number; y: number }[];
}

interface AnnotationLayerProps {
  active: boolean;
  onClose: () => void;
}

const PEN_COLORS = ['#ef4444', '#2563eb', '#16a34a', '#f59e0b', '#0f172a', '#ffffff'];

export const AnnotationLayer: React.FC<AnnotationLayerProps> = ({ active, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState('#ef4444');
  const [lineWidth, setLineWidth] = useState(4);
  const drawingRef = useRef<Stroke | null>(null);

  const redraw = (list: Stroke[], liveStroke?: Stroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const all = liveStroke ? [...list, liveStroke] : list;
    for (const s of all) {
      if (s.points.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      if (s.points.length === 1) {
        ctx.lineTo(s.points[0].x + 0.5, s.points[0].y + 0.5);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = parent.clientWidth * dpr;
      canvas.height = parent.clientHeight * dpr;
      canvas.style.width = `${parent.clientWidth}px`;
      canvas.style.height = `${parent.clientHeight}px`;
      redraw(strokes);
    };
    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    redraw(strokes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes]);

  const getLocalPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getLocalPt(e);
    const newStroke: Stroke = { color, width: lineWidth, points: [pt] };
    drawingRef.current = newStroke;
    redraw(strokes, newStroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active || !drawingRef.current) return;
    const pt = getLocalPt(e);
    drawingRef.current.points.push(pt);
    redraw(strokes, drawingRef.current);
  };

  const handlePointerUp = () => {
    if (!active || !drawingRef.current) return;
    const finished = drawingRef.current;
    drawingRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 15,
          pointerEvents: active ? 'auto' : 'none',
          touchAction: 'none',
        }}
      />
      {active && (
        <div className="annotation-bar" data-liquid-glass="pill" data-glass-radius="999">
          <span className="annotation-tag">批注锁定中 (Apple Pencil / 手指)</span>
          <div className="annotation-colors">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`画笔颜色 ${c}`}
                className={`color-dot ${color === c ? 'selected' : ''}`}
                style={{ backgroundColor: c }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <div className="annotation-widths">
            {[3, 5, 8].map((w) => (
              <button
                key={w}
                type="button"
                className={`pill-mini ${lineWidth === w ? 'active' : ''}`}
                onClick={() => setLineWidth(w)}
              >
                {w === 3 ? '细' : w === 5 ? '中' : '粗'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-btn-sm"
            title="撤销一笔"
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
            disabled={strokes.length === 0}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            className="icon-btn-sm"
            title="清空批注"
            onClick={() => setStrokes([])}
            disabled={strokes.length === 0}
          >
            <Eraser size={16} />
          </button>
          <button
            type="button"
            className="icon-btn-sm danger"
            title="退出批注模式"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
};
