import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Check, Crop, RotateCcw, X } from 'lucide-react';
import type { DocumentQuad } from '../utils/documentScanner';

interface CornerCropModalProps {
  originalDataUrl: string;
  initialQuad: DocumentQuad | null;
  pageNumber: number;
  onApply: (quad: DocumentQuad) => void;
  onCancel: () => void;
}

const DEFAULT_QUAD: DocumentQuad = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

const FULL_QUAD: DocumentQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

const CORNER_LABELS = ['Góc trên trái', 'Góc trên phải', 'Góc dưới phải', 'Góc dưới trái'];

export function CornerCropModal({
  originalDataUrl,
  initialQuad,
  pageNumber,
  onApply,
  onCancel,
}: CornerCropModalProps) {
  const [quad, setQuad] = useState<DocumentQuad>(() =>
    initialQuad
      ? [
          { ...initialQuad[0] },
          { ...initialQuad[1] },
          { ...initialQuad[2] },
          { ...initialQuad[3] },
        ]
      : DEFAULT_QUAD.map((p) => ({ ...p })) as DocumentQuad
  );
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const updateCornerFromPointer = (
    cornerIdx: number,
    clientX: number,
    clientY: number
  ) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    setQuad((prev) => {
      const next = prev.map((p) => ({ ...p })) as DocumentQuad;
      next[cornerIdx] = { x: nx, y: ny };
      return next;
    });
  };

  const handlePointerDown = (
    cornerIdx: number,
    e: ReactPointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveCorner(cornerIdx);
    updateCornerFromPointer(cornerIdx, e.clientX, e.clientY);
  };

  const handlePointerMove = (
    cornerIdx: number,
    e: ReactPointerEvent<HTMLButtonElement>
  ) => {
    if (activeCorner !== cornerIdx) return;
    e.preventDefault();
    updateCornerFromPointer(cornerIdx, e.clientX, e.clientY);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setActiveCorner(null);
  };

  const polygonPoints = quad
    .map((p) => `${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`)
    .join(' ');

  return (
    <div
      className="crop-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chỉnh khung trang giấy Trang ${pageNumber}`}
    >
      <div className="crop-modal-card">
        <header className="crop-modal-header">
          <h3 className="panel-title">
            <Crop size={15} />
            Chỉnh 4 góc trang giấy — Trang {pageNumber}
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onCancel}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </header>

        <p className="crop-modal-hint">
          Kéo 4 chấm tròn vào đúng 4 góc tờ giấy. Phần nền ngoài khung sẽ được cắt bỏ và tự căn thẳng.
        </p>

        <div className="crop-stage-outer">
          <div ref={stageRef} className="crop-stage">
            <img
              src={originalDataUrl}
              alt={`Ảnh gốc Trang ${pageNumber}`}
              className="crop-stage-img"
              draggable={false}
            />

            <svg
              className="crop-svg-overlay"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <mask id="crop-cutout-mask">
                  <rect x="0" y="0" width="100" height="100" fill="white" />
                  <polygon points={polygonPoints} fill="black" />
                </mask>
              </defs>
              <rect
                x="0"
                y="0"
                width="100"
                height="100"
                fill="rgba(15, 23, 42, 0.52)"
                mask="url(#crop-cutout-mask)"
              />
              <polygon
                points={polygonPoints}
                fill="none"
                stroke="#14b8a6"
                strokeWidth="0.7"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {quad.map((pt, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={CORNER_LABELS[idx]}
                className={`crop-handle${activeCorner === idx ? ' is-active' : ''}`}
                style={{
                  left: `${pt.x * 100}%`,
                  top: `${pt.y * 100}%`,
                }}
                onPointerDown={(e) => handlePointerDown(idx, e)}
                onPointerMove={(e) => handlePointerMove(idx, e)}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
            ))}
          </div>
        </div>

        <footer className="crop-modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              setQuad(FULL_QUAD.map((p) => ({ ...p })) as DocumentQuad)
            }
          >
            <RotateCcw size={14} />
            Lấy toàn ảnh
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Hủy
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onApply(quad)}
            >
              <Check size={14} />
              Áp dụng cắt khung
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
