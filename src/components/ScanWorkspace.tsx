import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  CameraOff,
  CheckCircle2,
  Crop,
  Download,
  ExternalLink,
  GripVertical,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  captureAndAnalyzeDataUrl,
  renderProcessedScan,
} from '../utils/documentScanner';
import type {
  DocumentQuad,
  ScanFilterMode,
  ScanPageSize,
  ScanPdfResult,
  ScannedPage,
} from '../utils/documentScanner';
import { CornerCropModal } from './CornerCropModal';
import { formatBytes } from '../utils/xmlMerger';

interface PendingBlurryCapture {
  originalDataUrl: string;
  processedDataUrl: string;
  width: number;
  height: number;
  sharpnessScore: number;
  detectedAngle: number;
  filterMode: ScanFilterMode;
  cropQuad: DocumentQuad | null;
  autoCropped: boolean;
}

interface ScanWorkspaceProps {
  pages: ScannedPage[];
  outputFileName: string;
  pageSize: ScanPageSize;
  pdfResult: ScanPdfResult;
  isBuildingPdf: boolean;
  onAddPage: (page: ScannedPage) => void;
  onUpdatePage: (id: string, patch: Partial<ScannedPage>) => void;
  onRemovePage: (id: string) => void;
  onClearAll: () => void;
  onMovePage: (fromIndex: number, toIndex: number) => void;
  onOutputFileNameChange: (name: string) => void;
  onPageSizeChange: (size: ScanPageSize) => void;
  onDownloadPdf: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.readAsDataURL(file);
  });
}

export function ScanWorkspace({
  pages,
  outputFileName,
  pageSize,
  pdfResult,
  isBuildingPdf,
  onAddPage,
  onUpdatePage,
  onRemovePage,
  onClearAll,
  onMovePage,
  onOutputFileNameChange,
  onPageSizeChange,
  onDownloadPdf,
}: ScanWorkspaceProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIdx, setActiveDeviceIdx] = useState(0);
  const [isProcessingShot, setIsProcessingShot] = useState(false);

  const [autoCropPaper, setAutoCropPaper] = useState(true);
  const [autoDeskew, setAutoDeskew] = useState(true);
  const [checkBlur, setCheckBlur] = useState(true);
  const [filterMode, setFilterMode] = useState<ScanFilterMode>('enhanced');
  const [pendingBlurry, setPendingBlurry] = useState<PendingBlurryCapture | null>(null);
  const [editingCropPageId, setEditingCropPageId] = useState<string | null>(null);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!pdfResult.bytes) {
      setPdfBlobUrl(null);
      return;
    }
    const copy = new Uint8Array(pdfResult.bytes.byteLength);
    copy.set(pdfResult.bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    setPdfBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pdfResult.bytes]);

  const startCamera = useCallback(
    async (preferredFacing: 'environment' | 'user', deviceId?: string) => {
      setCameraError(null);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraError(
          'Trình duyệt không cho phép mở camera trực tiếp trên kết nối HTTP không bảo mật. Bạn vẫn có thể bấm "Chụp / Chọn ảnh" bên dưới để dùng camera của máy.'
        );
        return;
      }

      stopCamera();

      try {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? {
              deviceId: { exact: deviceId },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            }
          : {
              facingMode: { ideal: preferredFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);

        // Enumerate available cameras for PC/Laptop multi-webcam or mobile rear/front switching
        if (navigator.mediaDevices.enumerateDevices) {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const cams = allDevices.filter((d) => d.kind === 'videoinput');
          setVideoDevices(cams);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setCameraError(
            'Bạn chưa cấp quyền truy cập camera. Hãy cho phép quyền camera trong trình duyệt hoặc dùng nút "Chụp / Chọn ảnh".'
          );
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          setCameraError(
            'Không tìm thấy camera trên thiết bị này. Bạn có thể chọn ảnh tài liệu từ máy bằng nút "Chụp / Chọn ảnh".'
          );
        } else {
          setCameraError(
            'Không thể mở camera trực tiếp. Bạn có thể dùng nút "Chụp / Chọn ảnh" bên dưới.'
          );
        }
      }
    },
    [stopCamera]
  );

  const handleSwitchCamera = async () => {
    if (videoDevices.length > 1) {
      const nextIdx = (activeDeviceIdx + 1) % videoDevices.length;
      setActiveDeviceIdx(nextIdx);
      await startCamera(facingMode, videoDevices[nextIdx].deviceId);
    } else {
      const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
      setFacingMode(nextFacing);
      await startCamera(nextFacing);
    }
  };

  const processCapturedDataUrl = async (originalDataUrl: string, allowBlurPrompt: boolean) => {
    setIsProcessingShot(true);
    try {
      const {
        analysis,
        processedDataUrl,
        width,
        height,
        cropQuad,
        autoCropped,
      } = await captureAndAnalyzeDataUrl(originalDataUrl, {
        autoDeskew,
        autoCropPaper,
        filterMode,
      });

      if (allowBlurPrompt && checkBlur && analysis.isBlurry) {
        setPendingBlurry({
          originalDataUrl,
          processedDataUrl,
          width,
          height,
          sharpnessScore: analysis.sharpnessScore,
          detectedAngle: analysis.detectedAngle,
          filterMode,
          cropQuad,
          autoCropped,
        });
        return;
      }

      const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      onAddPage({
        id,
        label: `Bản quét ${pages.length + 1}`,
        originalDataUrl,
        processedDataUrl,
        width,
        height,
        sharpnessScore: analysis.sharpnessScore,
        isBlurry: analysis.isBlurry,
        detectedAngle: analysis.detectedAngle,
        manualRotation: 0,
        filterMode,
        cropQuad,
        autoCropped,
        selected: true,
      });
    } finally {
      setIsProcessingShot(false);
    }
  };

  const handleCaptureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !cameraActive || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    setPendingBlurry(null);
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    await processCapturedDataUrl(dataUrl, true);
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setPendingBlurry(null);
    const files = Array.from(fileList);
    e.target.value = '';

    // Only prompt blur review when shooting/selecting a single page
    const allowBlurPrompt = files.length === 1;
    for (const file of files) {
      const dataUrl = await readFileAsDataUrl(file);
      await processCapturedDataUrl(dataUrl, allowBlurPrompt);
    }
  };

  const handleKeepBlurryShot = () => {
    if (!pendingBlurry) return;
    const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    onAddPage({
      id,
      label: `Bản quét ${pages.length + 1}`,
      originalDataUrl: pendingBlurry.originalDataUrl,
      processedDataUrl: pendingBlurry.processedDataUrl,
      width: pendingBlurry.width,
      height: pendingBlurry.height,
      sharpnessScore: pendingBlurry.sharpnessScore,
      isBlurry: true,
      detectedAngle: pendingBlurry.detectedAngle,
      manualRotation: 0,
      filterMode: pendingBlurry.filterMode,
      cropQuad: pendingBlurry.cropQuad,
      autoCropped: pendingBlurry.autoCropped,
      selected: true,
    });
    setPendingBlurry(null);
  };

  const handleRotatePage = async (page: ScannedPage) => {
    const nextRotation = (page.manualRotation + 90) % 360;
    const rendered = await renderProcessedScan(page.originalDataUrl, {
      deskewAngle: page.detectedAngle,
      autoDeskew,
      manualRotation: nextRotation,
      filterMode: page.filterMode,
      cropQuad: page.cropQuad,
    });
    onUpdatePage(page.id, {
      manualRotation: nextRotation,
      processedDataUrl: rendered.dataUrl,
      width: rendered.width,
      height: rendered.height,
    });
  };

  const handleApplyCropQuad = async (page: ScannedPage, nextQuad: DocumentQuad) => {
    const rendered = await renderProcessedScan(page.originalDataUrl, {
      deskewAngle: page.detectedAngle,
      autoDeskew,
      manualRotation: page.manualRotation,
      filterMode: page.filterMode,
      cropQuad: nextQuad,
    });
    onUpdatePage(page.id, {
      cropQuad: nextQuad,
      autoCropped: rendered.cropped,
      processedDataUrl: rendered.dataUrl,
      width: rendered.width,
      height: rendered.height,
    });
    setEditingCropPageId(null);
  };

  const canExport = pdfResult.pageCount > 0 && pdfResult.bytes !== null && !isBuildingPdf;

  return (
    <>
      <div className="column-stack">
        <section className="panel" aria-label="Máy quét tài liệu bằng camera">
          <div className="panel-header">
            <h2 className="panel-title">
              <Camera size={15} />
              Máy quét camera
            </h2>
            <div className="queue-toolbar">
              {cameraActive ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={handleSwitchCamera}
                    title="Chuyển camera trước/sau hoặc webcam khác"
                  >
                    <RefreshCw size={14} />
                    Đổi camera
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost"
                    onClick={stopCamera}
                  >
                    <CameraOff size={14} />
                    Tắt
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => startCamera(facingMode)}
                >
                  <Camera size={14} />
                  Bật camera
                </button>
              )}
            </div>
          </div>

          <div className="scanner-viewport-wrap">
            <video
              ref={videoRef}
              className={`scanner-video${cameraActive ? ' is-active' : ''}`}
              playsInline
              muted
              autoPlay
            />

            {cameraActive ? (
              <div className="scanner-guide-overlay" aria-hidden="true">
                <span className="scanner-corner tl" />
                <span className="scanner-corner tr" />
                <span className="scanner-corner bl" />
                <span className="scanner-corner br" />
                <span className="scanner-guide-label">
                  Đặt tài liệu gọn trong khung, giữ chắc tay
                </span>
              </div>
            ) : (
              <div className="scanner-placeholder">
                <div className="dropzone-icon" aria-hidden="true">
                  <Camera size={22} />
                </div>
                <p className="dropzone-title">Quét tài liệu từ camera điện thoại hoặc PC/Laptop</p>
                <p className="dropzone-hint">
                  Tự động căn thẳng nếu tài liệu bị nghiêng và cảnh báo quét lại khi ảnh bị mờ
                </p>
                <div className="dropzone-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => startCamera(facingMode)}
                  >
                    <Camera size={15} />
                    Bật camera trực tiếp
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => imageInputRef.current?.click()}
                  >
                    <ImagePlus size={15} />
                    Chụp / Chọn ảnh
                  </button>
                </div>
              </div>
            )}
          </div>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="sr-only-input"
            onChange={handleImageUpload}
          />

          {cameraActive && (
            <div className="scanner-controls-bar">
              <button
                type="button"
                className="btn btn-primary scanner-shutter-btn"
                disabled={isProcessingShot}
                onClick={handleCaptureFromCamera}
              >
                {isProcessingShot ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Đang xử lý &amp; căn thẳng...
                  </>
                ) : (
                  <>
                    <Camera size={16} />
                    Chụp tài liệu
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isProcessingShot}
                onClick={() => imageInputRef.current?.click()}
              >
                <ImagePlus size={15} />
                Thêm ảnh
              </button>
            </div>
          )}

          {cameraError && (
            <div className="warning-banner" style={{ marginBottom: 14 }} role="alert">
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>{cameraError}</div>
            </div>
          )}

          {pendingBlurry && (
            <div className="blur-alert-card" role="alert">
              <div className="blur-alert-top">
                <img
                  src={pendingBlurry.processedDataUrl}
                  alt="Ảnh quét bị mờ"
                  className="blur-alert-thumb"
                />
                <div className="blur-alert-body">
                  <div className="blur-alert-title">
                    <AlertTriangle size={15} />
                    Ảnh bị mờ (độ nét {pendingBlurry.sharpnessScore}/100)
                  </div>
                  <p className="blur-alert-desc">
                    Chữ có thể khó đọc. Vui lòng giữ chắc tay, đảm bảo đủ ánh sáng và quét lại.
                  </p>
                </div>
              </div>
              <div className="blur-alert-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setPendingBlurry(null)}
                >
                  <Camera size={14} />
                  Quét lại
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleKeepBlurryShot}
                >
                  Vẫn giữ bản này
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="column-stack">
        <section className="panel" aria-label="Cấu hình quét và xuất PDF">
          <div className="panel-header">
            <h2 className="panel-title">
              <SlidersHorizontal size={15} />
              Tùy chọn quét &amp; xuất PDF
            </h2>
          </div>
          <div className="panel-body">
            <div className="config-grid">
              <div className="field full">
                <span className="field-label">Chế độ màu bản quét</span>
                <div
                  className="segmented segmented-3"
                  role="radiogroup"
                  aria-label="Chế độ màu bản quét"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={filterMode === 'enhanced'}
                    className={`segmented-btn${filterMode === 'enhanced' ? ' is-active' : ''}`}
                    onClick={() => setFilterMode('enhanced')}
                  >
                    Rõ nét (Màu)
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={filterMode === 'bw'}
                    className={`segmented-btn${filterMode === 'bw' ? ' is-active' : ''}`}
                    onClick={() => setFilterMode('bw')}
                  >
                    Đen trắng
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={filterMode === 'original'}
                    className={`segmented-btn${filterMode === 'original' ? ' is-active' : ''}`}
                    onClick={() => setFilterMode('original')}
                  >
                    Ảnh gốc
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="scan-pagesize-select" className="field-label">
                  Khổ trang PDF
                </label>
                <select
                  id="scan-pagesize-select"
                  className="text-input"
                  value={pageSize}
                  onChange={(e) =>
                    onPageSizeChange(e.target.value === 'fit' ? 'fit' : 'a4')
                  }
                >
                  <option value="a4">Khổ A4 tự động (dọc/ngang)</option>
                  <option value="fit">Khớp kích thước ảnh</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="scan-output-input" className="field-label">
                  Tên tệp xuất (.pdf)
                </label>
                <input
                  id="scan-output-input"
                  type="text"
                  className="text-input mono"
                  value={outputFileName}
                  onChange={(e) => onOutputFileNameChange(e.target.value)}
                  placeholder="scan.pdf"
                  spellCheck={false}
                />
              </div>

              <div className="field full">
                <div className="toggles-row">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={autoCropPaper}
                      onChange={(e) => setAutoCropPaper(e.target.checked)}
                    />
                    <span>Chỉ lấy khung trang giấy (tự cắt bỏ nền ngoài)</span>
                  </label>

                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={autoDeskew}
                      onChange={(e) => setAutoDeskew(e.target.checked)}
                    />
                    <span>Tự động căn thẳng nếu tài liệu bị nghiêng</span>
                  </label>

                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={checkBlur}
                      onChange={(e) => setCheckBlur(e.target.checked)}
                    />
                    <span>Cảnh báo và yêu cầu quét lại khi ảnh bị mờ</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="panel" aria-label="Danh sách trang đã quét">
          <div className="panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 className="panel-title">
                Trang đã quét ({pages.filter((p) => p.selected).length}/{pages.length})
              </h2>
              {pdfResult.pageCount > 0 && !isBuildingPdf && (
                <span className="preview-stats">
                  {pdfResult.pageCount} trang · {formatBytes(pdfResult.byteSize)}
                </span>
              )}
            </div>

            <div className="preview-actions">
              {pages.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={onClearAll}
                >
                  <Trash2 size={14} />
                  Xóa hết
                </button>
              )}
              {pdfBlobUrl && (
                <a
                  href={pdfBlobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary"
                >
                  <ExternalLink size={14} />
                  Xem PDF
                </a>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canExport}
                onClick={onDownloadPdf}
              >
                <Download size={14} />
                Xuất PDF
              </button>
            </div>
          </div>

          {pages.length === 0 ? (
            <div className="preview-empty">
              <div className="preview-empty-icon" aria-hidden="true">
                <Camera size={20} />
              </div>
              <p>
                Chưa có trang nào được quét. Bật camera hoặc chọn ảnh tài liệu để bắt đầu, sau đó sắp xếp thứ tự và xuất ra 1 tệp PDF.
              </p>
            </div>
          ) : (
            <ul className="scan-page-list">
              {pages.map((page, index) => (
                <li
                  key={page.id}
                  className={`scan-page-item${
                    overIndex === index && dragIndex !== index ? ' is-drag-over' : ''
                  }`}
                  draggable
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (overIndex !== index) setOverIndex(index);
                  }}
                  onDragEnd={() => {
                    if (
                      dragIndex !== null &&
                      overIndex !== null &&
                      dragIndex !== overIndex
                    ) {
                      onMovePage(dragIndex, overIndex);
                    }
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                >
                  <span
                    className="queue-drag-handle"
                    title="Kéo để đổi vị trí trang"
                    aria-hidden="true"
                  >
                    <GripVertical size={15} />
                  </span>

                  <input
                    type="checkbox"
                    className="queue-checkbox"
                    checked={page.selected}
                    onChange={() => onUpdatePage(page.id, { selected: !page.selected })}
                    aria-label={`Chọn Trang ${index + 1}`}
                  />

                  <img
                    src={page.processedDataUrl}
                    alt={`Trang ${index + 1}`}
                    className="scan-page-thumb"
                  />

                  <div className="queue-info">
                    <div className="queue-name-row">
                      <span className="queue-filename">Trang {index + 1}</span>
                      {page.isBlurry ? (
                        <span className="tag-badge warning">
                          Hơi mờ ({page.sharpnessScore}/100)
                        </span>
                      ) : (
                        <span className="tag-badge">
                          <CheckCircle2 size={11} style={{ marginRight: 3, verticalAlign: -1 }} />
                          Rõ nét ({page.sharpnessScore}/100)
                        </span>
                      )}
                    </div>

                    <div className="queue-meta">
                      <span>
                        {page.width}×{page.height}px
                      </span>
                      {page.autoCropped && <span>· Đã cắt khung giấy</span>}
                      {!page.autoCropped && Math.abs(page.detectedAngle) >= 0.6 && autoDeskew && (
                        <span>
                          · Đã căn thẳng {page.detectedAngle > 0 ? '+' : ''}
                          {page.detectedAngle}°
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="queue-item-actions">
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => setEditingCropPageId(page.id)}
                      title="Chỉnh 4 góc trang giấy"
                      aria-label={`Chỉnh khung Trang ${index + 1}`}
                    >
                      <Crop size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => handleRotatePage(page)}
                      title="Xoay 90°"
                      aria-label={`Xoay Trang ${index + 1} 90 độ`}
                    >
                      <RotateCw size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      disabled={index === 0}
                      onClick={() => onMovePage(index, index - 1)}
                      title="Chuyển lên trước"
                      aria-label={`Chuyển Trang ${index + 1} lên`}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      disabled={index === pages.length - 1}
                      onClick={() => onMovePage(index, index + 1)}
                      title="Chuyển xuống sau"
                      aria-label={`Chuyển Trang ${index + 1} xuống`}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon danger"
                      onClick={() => onRemovePage(page.id)}
                      title="Xóa trang"
                      aria-label={`Xóa Trang ${index + 1}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editingCropPageId && (() => {
        const targetIdx = pages.findIndex((p) => p.id === editingCropPageId);
        const targetPage = targetIdx >= 0 ? pages[targetIdx] : null;
        if (!targetPage) return null;
        return (
          <CornerCropModal
            originalDataUrl={targetPage.originalDataUrl}
            initialQuad={targetPage.cropQuad}
            pageNumber={targetIdx + 1}
            onApply={(quad) => handleApplyCropQuad(targetPage, quad)}
            onCancel={() => setEditingCropPageId(null)}
          />
        );
      })()}
    </>
  );
}
