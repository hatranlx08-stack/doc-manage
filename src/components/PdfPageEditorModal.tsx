import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Check,
  Crop,
  Eraser,
  Highlighter,
  Loader2,
  MousePointer2,
  Pencil,
  PenTool,
  RotateCcw,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type {
  PdfCropRect,
  PdfDrawAnnotation,
  PdfPageAnnotation,
  PdfPageEdit,
  PdfRectAnnotation,
  PdfTextAnnotation,
} from '../types/pdfEdit';
import { isFullCrop, normalizeCropRect } from '../utils/pdfEditor';
import { renderPdfPageToDataUrl } from '../utils/pdfRenderer';

export type PdfEditorMode = 'crop' | 'edit';
type EditTool = 'select' | 'text' | 'whiteout' | 'highlight' | 'draw';
type CropHandle = 'nw' | 'ne' | 'se' | 'sw' | 'move';

interface PdfPageEditorModalProps {
  basePdfBytes: Uint8Array;
  basePageIndex: number;
  displayPageNumber: number;
  initialMode: PdfEditorMode;
  initialEdit?: PdfPageEdit;
  onSave: (patch: { crop: PdfCropRect | null; annotations: PdfPageAnnotation[] }) => void;
  onCancel: () => void;
}

const FULL_CROP: PdfCropRect = { x: 0, y: 0, width: 1, height: 1 };

const COLOR_SWATCHES = [
  { label: 'Đen', value: '#0f172a' },
  { label: 'Đỏ', value: '#dc2626' },
  { label: 'Xanh dương', value: '#1d4ed8' },
  { label: 'Xanh ngọc', value: '#0f766e' },
  { label: 'Trắng', value: '#ffffff' },
];

function makeAnnId(): string {
  return `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function PdfPageEditorModal({
  basePdfBytes,
  basePageIndex,
  displayPageNumber,
  initialMode,
  initialEdit,
  onSave,
  onCancel,
}: PdfPageEditorModalProps) {
  const [mode, setMode] = useState<PdfEditorMode>(initialMode);
  const [tool, setTool] = useState<EditTool>('text');

  // Rendered high-res base page image
  const [pageImage, setPageImage] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Crop state
  const [crop, setCrop] = useState<PdfCropRect>(() =>
    initialEdit?.crop ? normalizeCropRect(initialEdit.crop) : { ...FULL_CROP }
  );
  const [activeCropDrag, setActiveCropDrag] = useState<{
    handle: CropHandle;
    startX: number;
    startY: number;
    startCrop: PdfCropRect;
  } | null>(null);

  // Annotations state
  const [annotations, setAnnotations] = useState<PdfPageAnnotation[]>(() =>
    initialEdit?.annotations ? initialEdit.annotations.map((a) => ({ ...a })) : []
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Tool options
  const [textColor, setTextColor] = useState('#0f172a');
  const [textSize, setTextSize] = useState(18);
  const [textBold, setTextBold] = useState(false);
  const [textWhiteBg, setTextWhiteBg] = useState(true);
  const [whiteoutColor, setWhiteoutColor] = useState('#ffffff');
  const [drawColor, setDrawColor] = useState('#1d4ed8');
  const [drawWidth, setDrawWidth] = useState(4);

  // Active drawing / dragging state in Edit mode
  const [draftRect, setDraftRect] = useState<{
    startX: number;
    startY: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [draftDraw, setDraftDraw] = useState<Array<{ x: number; y: number }> | null>(
    null
  );
  const [draggingAnn, setDraggingAnn] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);

  // Render high-res page image on mount
  useEffect(() => {
    let cancelled = false;
    setPageImage(null);
    setRenderError(null);

    renderPdfPageToDataUrl(basePdfBytes, basePageIndex, 1100)
      .then((res) => {
        if (!cancelled) {
          setPageImage({
            dataUrl: res.dataUrl,
            width: res.width,
            height: res.height,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : 'Không thể hiển thị trang PDF.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [basePdfBytes, basePageIndex]);

  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedId) ?? null,
    [annotations, selectedId]
  );

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  /* ================= Crop Pointer Handlers ================= */
  const handleCropPointerDown = (
    handle: CropHandle,
    e: ReactPointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setActiveCropDrag({
      handle,
      startX: pt.x,
      startY: pt.y,
      startCrop: { ...crop },
    });
  };

  const handleCropPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!activeCropDrag) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    const dx = pt.x - activeCropDrag.startX;
    const dy = pt.y - activeCropDrag.startY;
    const s = activeCropDrag.startCrop;
    const minSize = 0.06;

    if (activeCropDrag.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - s.width, s.x + dx));
      const nextY = Math.max(0, Math.min(1 - s.height, s.y + dy));
      setCrop({ x: nextX, y: nextY, width: s.width, height: s.height });
      return;
    }

    let left = s.x;
    let top = s.y;
    let right = s.x + s.width;
    let bottom = s.y + s.height;

    if (activeCropDrag.handle.includes('w')) {
      left = Math.max(0, Math.min(right - minSize, s.x + dx));
    }
    if (activeCropDrag.handle.includes('e')) {
      right = Math.min(1, Math.max(left + minSize, s.x + s.width + dx));
    }
    if (activeCropDrag.handle.includes('n')) {
      top = Math.max(0, Math.min(bottom - minSize, s.y + dy));
    }
    if (activeCropDrag.handle.includes('s')) {
      bottom = Math.min(1, Math.max(top + minSize, s.y + s.height + dy));
    }

    setCrop({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };

  const handleCropPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setActiveCropDrag(null);
  };

  /* ================= Edit Stage Pointer Handlers ================= */
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== 'edit') return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (tool === 'select') {
      setSelectedId(null);
      return;
    }

    if (tool === 'text') {
      const newText: PdfTextAnnotation = {
        id: makeAnnId(),
        type: 'text',
        x: Math.min(0.85, pt.x),
        y: Math.min(0.92, pt.y),
        text: 'Nội dung mới',
        fontSize: textSize,
        color: textColor,
        backgroundColor: textWhiteBg ? '#ffffff' : undefined,
        bold: textBold,
      };
      setAnnotations((prev) => [...prev, newText]);
      setSelectedId(newText.id);
      setTool('select');
      return;
    }

    if (tool === 'whiteout' || tool === 'highlight') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setDraftRect({
        startX: pt.x,
        startY: pt.y,
        x: pt.x,
        y: pt.y,
        width: 0,
        height: 0,
      });
      return;
    }

    if (tool === 'draw') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setSelectedId(null);
      setDraftDraw([pt]);
    }
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== 'edit') return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (draggingAnn) {
      e.preventDefault();
      setAnnotations((prev) =>
        prev.map((a) => {
          if (a.id !== draggingAnn.id) return a;
          if (a.type === 'text') {
            return {
              ...a,
              x: Math.max(0, Math.min(0.95, pt.x - draggingAnn.offsetX)),
              y: Math.max(0, Math.min(0.95, pt.y - draggingAnn.offsetY)),
            };
          }
          if (a.type === 'rect') {
            return {
              ...a,
              x: Math.max(0, Math.min(1 - a.width, pt.x - draggingAnn.offsetX)),
              y: Math.max(0, Math.min(1 - a.height, pt.y - draggingAnn.offsetY)),
            };
          }
          return a;
        })
      );
      return;
    }

    if (draftRect) {
      e.preventDefault();
      const x = Math.min(draftRect.startX, pt.x);
      const y = Math.min(draftRect.startY, pt.y);
      const width = Math.abs(pt.x - draftRect.startX);
      const height = Math.abs(pt.y - draftRect.startY);
      setDraftRect({ ...draftRect, x, y, width, height });
      return;
    }

    if (draftDraw) {
      e.preventDefault();
      setDraftDraw((prev) => (prev ? [...prev, pt] : [pt]));
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (draggingAnn) {
      setDraggingAnn(null);
      return;
    }

    if (draftRect) {
      if (draftRect.width > 0.01 && draftRect.height > 0.01) {
        const newRect: PdfRectAnnotation = {
          id: makeAnnId(),
          type: 'rect',
          x: draftRect.x,
          y: draftRect.y,
          width: draftRect.width,
          height: draftRect.height,
          fillColor: tool === 'highlight' ? '#fef08a' : whiteoutColor,
          opacity: tool === 'highlight' ? 0.42 : 1,
        };
        setAnnotations((prev) => [...prev, newRect]);
        setSelectedId(newRect.id);
      }
      setDraftRect(null);
      return;
    }

    if (draftDraw) {
      if (draftDraw.length >= 2) {
        const newDraw: PdfDrawAnnotation = {
          id: makeAnnId(),
          type: 'draw',
          points: draftDraw,
          color: drawColor,
          strokeWidth: drawWidth,
          opacity: 1,
        };
        setAnnotations((prev) => [...prev, newDraw]);
      }
      setDraftDraw(null);
    }
  };

  const handleAnnotationPointerDown = (
    ann: PdfTextAnnotation | PdfRectAnnotation,
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
    if (mode !== 'edit') return;
    if (tool !== 'select') return;
    e.stopPropagation();
    setSelectedId(ann.id);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDraggingAnn({
      id: ann.id,
      offsetX: pt.x - ann.x,
      offsetY: pt.y - ann.y,
    });
  };

  const updateSelectedText = (patch: Partial<PdfTextAnnotation>) => {
    if (!selectedId) return;
    setAnnotations((prev) =>
      prev.map((a) =>
        a.id === selectedId && a.type === 'text' ? { ...a, ...patch } : a
      )
    );
  };

  const handleUndo = () => {
    setAnnotations((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last.id === selectedId) setSelectedId(null);
      return prev.slice(0, -1);
    });
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    setAnnotations((prev) => prev.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  const handleApply = () => {
    onSave({
      crop: isFullCrop(crop) ? null : normalizeCropRect(crop),
      annotations: annotations.filter((a) =>
        a.type === 'text' ? a.text.trim().length > 0 : true
      ),
    });
  };

  const applyMarginPreset = (margin: number) => {
    setCrop({
      x: margin,
      y: margin,
      width: 1 - margin * 2,
      height: 1 - margin * 2,
    });
  };

  return (
    <div
      className="crop-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Chỉnh sửa trang ${displayPageNumber}`}
    >
      <div className="pdf-editor-modal">
        {/* Header */}
        <div className="crop-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 className="panel-title">
              {mode === 'crop' ? <Crop size={16} /> : <Pencil size={16} />}
              Trang {displayPageNumber}
            </h3>

            <div className="mini-toggle" role="tablist" aria-label="Chế độ chỉnh sửa trang">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'crop'}
                className={`mini-toggle-btn${mode === 'crop' ? ' is-active' : ''}`}
                onClick={() => setMode('crop')}
              >
                <Crop size={13} />
                Crop trang
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'edit'}
                className={`mini-toggle-btn${mode === 'edit' ? ' is-active' : ''}`}
                onClick={() => setMode('edit')}
              >
                <Pencil size={13} />
                Chỉnh sửa nội dung
              </button>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onCancel}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Mode-specific Toolbar */}
        {mode === 'crop' ? (
          <div className="pdf-editor-toolbar">
            <span className="pdf-editor-hint">
              Kéo 4 góc hoặc khung giữa để chọn vùng giữ lại:
            </span>
            <div className="pdf-editor-tool-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCrop({ ...FULL_CROP })}
              >
                <RotateCcw size={13} />
                Toàn trang
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyMarginPreset(0.05)}
              >
                Cắt lề 5%
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyMarginPreset(0.1)}
              >
                Cắt lề 10%
              </button>
            </div>
          </div>
        ) : (
          <div className="pdf-editor-toolbar">
            <div className="pdf-editor-tool-group">
              <button
                type="button"
                className={`btn btn-sm ${tool === 'select' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTool('select')}
                title="Chọn và kéo di chuyển chữ hoặc khung che"
              >
                <MousePointer2 size={13} />
                Chọn
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tool === 'text' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTool('text')}
                title="Bấm vào trang để thêm chữ mới"
              >
                <Type size={13} />
                Thêm chữ
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tool === 'whiteout' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTool('whiteout')}
                title="Kéo tạo ô che nội dung cũ"
              >
                <Eraser size={13} />
                Che nội dung
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tool === 'highlight' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTool('highlight')}
                title="Kéo tô sáng vùng nội dung"
              >
                <Highlighter size={13} />
                Tô sáng
              </button>
              <button
                type="button"
                className={`btn btn-sm ${tool === 'draw' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTool('draw')}
                title="Vẽ tự do hoặc ký tên"
              >
                <PenTool size={13} />
                Vẽ / Ký
              </button>
            </div>

            <div className="pdf-editor-tool-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={annotations.length === 0}
                onClick={handleUndo}
                title="Hoàn tác thao tác gần nhất"
              >
                <Undo2 size={13} />
                Hoàn tác
              </button>
              {selectedId && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDeleteSelected}
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 size={13} />
                  Xoá mục chọn
                </button>
              )}
            </div>
          </div>
        )}

        {/* Secondary Options Bar in Edit Mode */}
        {mode === 'edit' && (
          <div className="pdf-editor-subbar">
            {selectedAnnotation?.type === 'text' ? (
              <>
                <input
                  type="text"
                  className="text-input pdf-editor-text-input"
                  value={selectedAnnotation.text}
                  onChange={(e) => updateSelectedText({ text: e.target.value })}
                  placeholder="Nhập nội dung chữ..."
                />
                <label className="pdf-editor-inline-field">
                  <span>Cỡ</span>
                  <input
                    type="number"
                    className="text-input"
                    style={{ width: 64, padding: '4px 8px' }}
                    min={10}
                    max={64}
                    value={selectedAnnotation.fontSize}
                    onChange={(e) =>
                      updateSelectedText({
                        fontSize: Math.max(10, Math.min(64, Number(e.target.value) || 18)),
                      })
                    }
                  />
                </label>
                <div className="pdf-color-row">
                  {COLOR_SWATCHES.filter((c) => c.value !== '#ffffff').map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      className={`pdf-color-dot${
                        selectedAnnotation.color === swatch.value ? ' is-active' : ''
                      }`}
                      style={{ background: swatch.value }}
                      title={swatch.label}
                      onClick={() => updateSelectedText({ color: swatch.value })}
                    />
                  ))}
                </div>
                <label className="checkbox-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedAnnotation.bold)}
                    onChange={(e) => updateSelectedText({ bold: e.target.checked })}
                  />
                  <span>In đậm</span>
                </label>
                <label className="checkbox-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedAnnotation.backgroundColor)}
                    onChange={(e) =>
                      updateSelectedText({
                        backgroundColor: e.target.checked ? '#ffffff' : undefined,
                      })
                    }
                  />
                  <span>Nền trắng</span>
                </label>
              </>
            ) : tool === 'text' ? (
              <>
                <span className="pdf-editor-hint">
                  Bấm vào vị trí bất kỳ trên trang để chèn chữ.
                </span>
                <label className="pdf-editor-inline-field">
                  <span>Cỡ</span>
                  <input
                    type="number"
                    className="text-input"
                    style={{ width: 64, padding: '4px 8px' }}
                    min={10}
                    max={64}
                    value={textSize}
                    onChange={(e) =>
                      setTextSize(Math.max(10, Math.min(64, Number(e.target.value) || 18)))
                    }
                  />
                </label>
                <div className="pdf-color-row">
                  {COLOR_SWATCHES.filter((c) => c.value !== '#ffffff').map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      className={`pdf-color-dot${textColor === swatch.value ? ' is-active' : ''}`}
                      style={{ background: swatch.value }}
                      title={swatch.label}
                      onClick={() => setTextColor(swatch.value)}
                    />
                  ))}
                </div>
                <label className="checkbox-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={textBold}
                    onChange={(e) => setTextBold(e.target.checked)}
                  />
                  <span>In đậm</span>
                </label>
                <label className="checkbox-row" style={{ fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={textWhiteBg}
                    onChange={(e) => setTextWhiteBg(e.target.checked)}
                  />
                  <span>Nền trắng</span>
                </label>
              </>
            ) : tool === 'whiteout' ? (
              <>
                <span className="pdf-editor-hint">
                  Kéo chuột/tay trên trang để tạo vùng che nội dung:
                </span>
                <div className="pdf-color-row">
                  {[
                    { label: 'Che trắng', value: '#ffffff' },
                    { label: 'Che đen (Ẩn thông tin)', value: '#0f172a' },
                  ].map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      className={`btn btn-sm ${
                        whiteoutColor === swatch.value ? 'btn-primary' : 'btn-secondary'
                      }`}
                      onClick={() => setWhiteoutColor(swatch.value)}
                    >
                      {swatch.label}
                    </button>
                  ))}
                </div>
              </>
            ) : tool === 'draw' ? (
              <>
                <span className="pdf-editor-hint">Kéo để vẽ hoặc ký tên:</span>
                <div className="pdf-color-row">
                  {COLOR_SWATCHES.filter((c) => c.value !== '#ffffff').map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      className={`pdf-color-dot${drawColor === swatch.value ? ' is-active' : ''}`}
                      style={{ background: swatch.value }}
                      title={swatch.label}
                      onClick={() => setDrawColor(swatch.value)}
                    />
                  ))}
                </div>
                <label className="pdf-editor-inline-field">
                  <span>Nét</span>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    value={drawWidth}
                    onChange={(e) => setDrawWidth(Number(e.target.value))}
                    style={{ width: 80 }}
                  />
                </label>
              </>
            ) : (
              <span className="pdf-editor-hint">
                {tool === 'highlight'
                  ? 'Kéo trên trang để tô sáng vùng nội dung.'
                  : 'Bấm vào chữ hoặc vùng che trên trang để chỉnh sửa hoặc kéo di chuyển.'}
              </span>
            )}
          </div>
        )}

        {/* Interactive Stage */}
        <div className="pdf-editor-stage-wrap">
          {renderError ? (
            <div className="preview-empty" style={{ color: '#fecaca' }}>
              <p>{renderError}</p>
            </div>
          ) : !pageImage ? (
            <div className="preview-empty" style={{ color: '#e2e8f0' }}>
              <Loader2 size={22} className="spin" />
              <p>Đang tải trang {displayPageNumber}...</p>
            </div>
          ) : (
            <div
              ref={stageRef}
              className={`pdf-editor-stage${mode === 'edit' ? ` tool-${tool}` : ''}`}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
            >
              <img
                src={pageImage.dataUrl}
                alt={`Trang ${displayPageNumber}`}
                className="pdf-editor-stage-img"
                draggable={false}
              />

              {/* Annotations visual layer */}
              <div className="pdf-ann-layer">
                {/* Rectangles (whiteout / highlight) */}
                {annotations
                  .filter((a): a is PdfRectAnnotation => a.type === 'rect')
                  .map((rect) => (
                    <div
                      key={rect.id}
                      className={`pdf-ann-rect${
                        selectedId === rect.id && mode === 'edit' ? ' is-selected' : ''
                      }`}
                      style={{
                        left: `${rect.x * 100}%`,
                        top: `${rect.y * 100}%`,
                        width: `${rect.width * 100}%`,
                        height: `${rect.height * 100}%`,
                        backgroundColor: rect.fillColor,
                        opacity: rect.opacity,
                        pointerEvents: mode === 'edit' && tool === 'select' ? 'auto' : 'none',
                      }}
                      onPointerDown={(e) => handleAnnotationPointerDown(rect, e)}
                    />
                  ))}

                {/* Draft rect while dragging */}
                {draftRect && (
                  <div
                    className="pdf-ann-rect is-draft"
                    style={{
                      left: `${draftRect.x * 100}%`,
                      top: `${draftRect.y * 100}%`,
                      width: `${draftRect.width * 100}%`,
                      height: `${draftRect.height * 100}%`,
                      backgroundColor:
                        tool === 'highlight' ? '#fef08a' : whiteoutColor,
                      opacity: tool === 'highlight' ? 0.42 : 0.9,
                    }}
                  />
                )}

                {/* Freehand drawings */}
                <svg
                  className="pdf-ann-svg"
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                >
                  {annotations
                    .filter((a): a is PdfDrawAnnotation => a.type === 'draw')
                    .map((draw) => (
                      <polyline
                        key={draw.id}
                        fill="none"
                        stroke={draw.color}
                        strokeWidth={draw.strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeOpacity={draw.opacity}
                        points={draw.points
                          .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                          .join(' ')}
                      />
                    ))}
                  {draftDraw && draftDraw.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke={drawColor}
                      strokeWidth={drawWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={draftDraw
                        .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                        .join(' ')}
                    />
                  )}
                </svg>

                {/* Text annotations */}
                {annotations
                  .filter((a): a is PdfTextAnnotation => a.type === 'text')
                  .map((textAnn) => {
                    const scaledFontSize = `calc(${(textAnn.fontSize / 842) * 100}cqh)`;
                    return (
                      <div
                        key={textAnn.id}
                        className={`pdf-ann-text${
                          selectedId === textAnn.id && mode === 'edit' ? ' is-selected' : ''
                        }`}
                        style={{
                          left: `${textAnn.x * 100}%`,
                          top: `${textAnn.y * 100}%`,
                          color: textAnn.color,
                          backgroundColor: textAnn.backgroundColor ?? 'transparent',
                          fontWeight: textAnn.bold ? 700 : 500,
                          fontSize: scaledFontSize,
                          pointerEvents: mode === 'edit' && tool === 'select' ? 'auto' : 'none',
                        }}
                        onPointerDown={(e) => handleAnnotationPointerDown(textAnn, e)}
                      >
                        {textAnn.text || ' '}
                      </div>
                    );
                  })}
              </div>

              {/* Crop overlay */}
              {mode === 'crop' ? (
                <div className="pdf-crop-layer">
                  <svg
                    className="crop-svg-overlay"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <defs>
                      <mask id="pdf-crop-mask">
                        <rect x="0" y="0" width="100" height="100" fill="white" />
                        <rect
                          x={crop.x * 100}
                          y={crop.y * 100}
                          width={crop.width * 100}
                          height={crop.height * 100}
                          fill="black"
                        />
                      </mask>
                    </defs>
                    <rect
                      x="0"
                      y="0"
                      width="100"
                      height="100"
                      fill="rgba(15, 23, 42, 0.56)"
                      mask="url(#pdf-crop-mask)"
                    />
                  </svg>

                  <div
                    className="pdf-crop-box"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.width * 100}%`,
                      height: `${crop.height * 100}%`,
                    }}
                    onPointerDown={(e) => handleCropPointerDown('move', e)}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerCancel={handleCropPointerUp}
                  >
                    {(['nw', 'ne', 'se', 'sw'] as const).map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        className={`pdf-crop-handle handle-${handle}`}
                        aria-label={`Kéo góc ${handle}`}
                        onPointerDown={(e) => handleCropPointerDown(handle, e)}
                        onPointerMove={handleCropPointerMove}
                        onPointerUp={handleCropPointerUp}
                        onPointerCancel={handleCropPointerUp}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                !isFullCrop(crop) && (
                  <div
                    className="pdf-crop-guide"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.width * 100}%`,
                      height: `${crop.height * 100}%`,
                    }}
                  />
                )
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="crop-modal-footer">
          <div className="pdf-editor-footer-meta">
            {!isFullCrop(crop) && (
              <span className="pdf-edit-chip">
                Crop: {Math.round(crop.width * 100)}% × {Math.round(crop.height * 100)}%
              </span>
            )}
            {annotations.length > 0 && (
              <span className="pdf-edit-chip">
                {annotations.length} chỉnh sửa nội dung
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Hủy
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!pageImage}
              onClick={handleApply}
            >
              <Check size={15} />
              Áp dụng thay đổi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
