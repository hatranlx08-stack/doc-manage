import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Crop,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FileType,
  LayoutGrid,
  Loader2,
  Pencil,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type {
  ExcelMergeResult,
  HtmlMergeResult,
  PdfMergeResult,
  WordMergeResult,
} from '../types/merger';
import type {
  PdfCropRect,
  PdfEditMap,
  PdfPageAnnotation,
} from '../types/pdfEdit';
import { hasAnyPdfEdits, isFullCrop } from '../utils/pdfEditor';
import { renderPdfThumbnails } from '../utils/pdfRenderer';
import type { PdfPageRenderOutput } from '../utils/pdfRenderer';
import { formatBytes } from '../utils/xmlMerger';
import { PdfPageEditorModal } from './PdfPageEditorModal';
import type { PdfEditorMode } from './PdfPageEditorModal';

/* ================= HTML Preview ================= */
interface HtmlPreviewProps {
  result: HtmlMergeResult;
  onDownload: () => void;
}

export function HtmlPreviewPanel({ result, onDownload }: HtmlPreviewProps) {
  const [viewMode, setViewMode] = useState<'rendered' | 'source'>('rendered');
  const [copied, setCopied] = useState(false);

  const canExport = result.mergedCount > 0;

  const handleCopy = async () => {
    if (!result.html) return;
    try {
      await navigator.clipboard.writeText(result.html);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = result.html;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section className="panel" aria-label="Xem trước kết quả HTML">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <Code2 size={15} />
            Kết quả HTML
          </h2>
          {canExport && (
            <div className="preview-stats">
              <span>{result.mergedCount} tệp</span>
              <span>· {formatBytes(result.byteSize)}</span>
              <span>· {result.lineCount.toLocaleString('vi-VN')} dòng</span>
            </div>
          )}
        </div>

        <div className="preview-actions">
          {canExport && (
            <div className="mini-toggle" role="tablist" aria-label="Chế độ xem HTML">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'rendered'}
                className={`mini-toggle-btn${viewMode === 'rendered' ? ' is-active' : ''}`}
                onClick={() => setViewMode('rendered')}
              >
                <Eye size={13} />
                Xem trực quan
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'source'}
                className={`mini-toggle-btn${viewMode === 'source' ? ' is-active' : ''}`}
                onClick={() => setViewMode('source')}
              >
                <Code2 size={13} />
                Mã nguồn
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!canExport}
            onClick={handleCopy}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Đã sao chép' : 'Sao chép'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canExport}
            onClick={onDownload}
          >
            <Download size={14} />
            Tải xuống .html
          </button>
        </div>
      </div>

      {result.warnings.length > 0 && <WarningList warnings={result.warnings} />}

      {!canExport ? (
        <EmptyPreview
          icon={<Code2 size={20} />}
          message="Thêm ít nhất một tệp HTML (.html, .htm) hợp lệ để xem trước và tải xuống."
        />
      ) : viewMode === 'rendered' ? (
        <iframe
          title="Xem trước trang HTML đã gộp"
          className="html-preview-frame"
          sandbox="allow-same-origin"
          srcDoc={result.html}
        />
      ) : (
        <pre className="code-surface" tabIndex={0}>
          <code>{result.html.slice(0, 60_000)}{result.html.length > 60_000 ? '\n...' : ''}</code>
        </pre>
      )}
    </section>
  );
}

/* ================= Word Preview ================= */
interface WordPreviewProps {
  result: WordMergeResult;
  isMerging: boolean;
  onDownload: () => void;
}

export function WordPreviewPanel({
  result,
  isMerging,
  onDownload,
}: WordPreviewProps) {
  const canExport = result.mergedCount > 0 && result.bytes !== null && !isMerging;

  return (
    <section className="panel" aria-label="Xem trước kết quả Word">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <FileText size={15} />
            Kết quả Word (.docx)
          </h2>
          {result.mergedCount > 0 && !isMerging && (
            <div className="preview-stats">
              <span>{result.mergedCount} tệp</span>
              <span>· {result.totalParagraphs.toLocaleString('vi-VN')} đoạn</span>
              {result.totalTables > 0 && <span>· {result.totalTables} bảng</span>}
              <span>· {formatBytes(result.byteSize)}</span>
            </div>
          )}
        </div>

        <div className="preview-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canExport}
            onClick={onDownload}
          >
            <Download size={14} />
            Tải xuống .docx
          </button>
        </div>
      </div>

      {result.warnings.length > 0 && <WarningList warnings={result.warnings} />}

      {isMerging ? (
        <LoadingPreview message="Đang gộp các tài liệu Word..." />
      ) : result.mergedCount === 0 ? (
        <EmptyPreview
          icon={<FileText size={20} />}
          message="Thêm ít nhất một tệp Word (.docx, .doc) hợp lệ để gộp thành 1 tệp .docx."
        />
      ) : (
        <div className="word-preview-surface">
          {result.previewSections.map((section, idx) => (
            <article key={`${section.fileName}-${idx}`} className="word-preview-section">
              <header className="word-preview-section-header">
                <span>{section.fileName}</span>
                <span>Phần {idx + 1}</span>
              </header>
              <div className="word-preview-text">
                {section.text.slice(0, 4000)}
                {section.text.length > 4000 ? '\n…' : ''}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* ================= Excel Preview ================= */
interface ExcelPreviewProps {
  result: ExcelMergeResult;
  isMerging?: boolean;
  onDownload: () => void;
}

export function ExcelPreviewPanel({
  result,
  isMerging = false,
  onDownload,
}: ExcelPreviewProps) {
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const canExport = result.mergedCount > 0 && result.bytes !== null && !isMerging;

  useEffect(() => {
    if (activeSheetIdx >= result.previewSheets.length) {
      setActiveSheetIdx(0);
    }
  }, [result.previewSheets.length, activeSheetIdx]);

  const activeSheet = result.previewSheets[activeSheetIdx];

  return (
    <section className="panel" aria-label="Xem trước kết quả Excel">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <FileSpreadsheet size={15} />
            Kết quả Excel (.xlsx)
          </h2>
          {canExport && (
            <div className="preview-stats">
              <span>{result.mergedCount} tệp</span>
              <span>· {result.sheetCount} sheet</span>
              <span>· {result.totalRows.toLocaleString('vi-VN')} dòng</span>
              <span>· {formatBytes(result.byteSize)}</span>
            </div>
          )}
        </div>

        <div className="preview-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canExport}
            onClick={onDownload}
          >
            <Download size={14} />
            Tải xuống .xlsx
          </button>
        </div>
      </div>

      {result.warnings.length > 0 && <WarningList warnings={result.warnings} />}

      {isMerging ? (
        <LoadingPreview message="Đang gộp tệp Excel và giữ nguyên định dạng..." />
      ) : !canExport ? (
        <EmptyPreview
          icon={<FileSpreadsheet size={20} />}
          message="Thêm ít nhất một tệp Excel (.xlsx, .xls) hợp lệ để xem trước bảng và tải xuống."
        />
      ) : (
        <>
          <div className="excel-sheet-tabs" role="tablist" aria-label="Danh sách sheet">
            {result.previewSheets.map((sheet, idx) => (
              <button
                key={`${sheet.name}-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === activeSheetIdx}
                className={`excel-sheet-tab${idx === activeSheetIdx ? ' is-active' : ''}`}
                onClick={() => setActiveSheetIdx(idx)}
              >
                {sheet.name}
                <span className="excel-sheet-rows">{sheet.totalRows}</span>
              </button>
            ))}
          </div>

          {activeSheet && (
            <div className="excel-table-wrap">
              {activeSheet.rows.length === 0 ? (
                <div className="queue-empty">Sheet này chưa có dữ liệu.</div>
              ) : (
                <table className="excel-preview-table">
                  <tbody>
                    {activeSheet.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'is-header-row' : undefined}>
                        <td className="excel-row-num">{rIdx + 1}</td>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} title={cell}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {activeSheet.totalRows > activeSheet.rows.length && (
                <div className="excel-truncation-note">
                  Đang hiển thị {activeSheet.rows.length} /{' '}
                  {activeSheet.totalRows.toLocaleString('vi-VN')} dòng đầu tiên. Tệp .xlsx tải xuống chứa đầy đủ 100% dữ liệu.
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ================= PDF Preview ================= */
interface PdfPreviewProps {
  baseBytes: Uint8Array | null;
  result: PdfMergeResult;
  keptBasePageIndices: number[];
  edits: PdfEditMap;
  isMerging: boolean;
  onDeletePage: (basePageIndex: number) => void;
  onRotatePage: (basePageIndex: number) => void;
  onSavePageEdit: (
    basePageIndex: number,
    patch: { crop: PdfCropRect | null; annotations: PdfPageAnnotation[] }
  ) => void;
  onRestoreDeletedPages: () => void;
  onResetAllEdits: () => void;
  onDownload: () => void;
}

export function PdfPreviewPanel({
  baseBytes,
  result,
  keptBasePageIndices,
  edits,
  isMerging,
  onDeletePage,
  onRotatePage,
  onSavePageEdit,
  onRestoreDeletedPages,
  onResetAllEdits,
  onDownload,
}: PdfPreviewProps) {
  const [viewMode, setViewMode] = useState<'pages' | 'viewer'>('pages');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<PdfPageRenderOutput[]>([]);
  const [isRenderingThumbs, setIsRenderingThumbs] = useState(false);
  const [thumbError, setThumbError] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState<{
    basePageIndex: number;
    displayPageNumber: number;
    mode: PdfEditorMode;
  } | null>(null);

  const canExport = result.mergedCount > 0 && result.bytes !== null && !isMerging;
  const deletedCount = Object.values(edits).filter((e) => e.deleted).length;
  const hasEdits = hasAnyPdfEdits(edits);

  useEffect(() => {
    if (!result.bytes) {
      setBlobUrl(null);
      return;
    }
    const copy = new Uint8Array(result.bytes.byteLength);
    copy.set(result.bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [result.bytes]);

  useEffect(() => {
    if (!result.bytes || viewMode !== 'pages') {
      if (!result.bytes) setThumbnails([]);
      return;
    }
    const signal = { cancelled: false };
    setIsRenderingThumbs(true);
    setThumbError(null);

    renderPdfThumbnails(result.bytes, 320, signal)
      .then((rendered) => {
        if (!signal.cancelled) {
          setThumbnails(rendered);
          setIsRenderingThumbs(false);
        }
      })
      .catch((err) => {
        if (!signal.cancelled) {
          setThumbError(
            err instanceof Error ? err.message : 'Không thể hiển thị danh sách trang PDF.'
          );
          setIsRenderingThumbs(false);
        }
      });

    return () => {
      signal.cancelled = true;
    };
  }, [result.bytes, viewMode]);

  return (
    <section className="panel" aria-label="Xem trước kết quả PDF">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <FileType size={15} />
            Kết quả PDF
          </h2>
          {result.mergedCount > 0 && !isMerging && (
            <div className="preview-stats">
              <span>{result.mergedCount} tệp</span>
              <span>· {result.totalPages} trang</span>
              <span>· {formatBytes(result.byteSize)}</span>
            </div>
          )}
        </div>

        <div className="preview-actions">
          {blobUrl && (
            <div className="mini-toggle" role="tablist" aria-label="Chế độ xem PDF">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'pages'}
                className={`mini-toggle-btn${viewMode === 'pages' ? ' is-active' : ''}`}
                onClick={() => setViewMode('pages')}
              >
                <LayoutGrid size={13} />
                Trang &amp; Sửa
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'viewer'}
                className={`mini-toggle-btn${viewMode === 'viewer' ? ' is-active' : ''}`}
                onClick={() => setViewMode('viewer')}
              >
                <Eye size={13} />
                Xem PDF
              </button>
            </div>
          )}
          {blobUrl && (
            <a
              href={blobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <ExternalLink size={14} />
              Mở tab mới
            </a>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canExport}
            onClick={onDownload}
          >
            <Download size={14} />
            Tải xuống .pdf
          </button>
        </div>
      </div>

      {result.warnings.length > 0 && <WarningList warnings={result.warnings} />}

      {hasEdits && baseBytes && !isMerging && (
        <div className="pdf-edit-summary-bar">
          <div className="pdf-edit-summary-text">
            {deletedCount > 0 && (
              <span>Đã xoá <strong>{deletedCount}</strong> trang.</span>
            )}
            <span>Các chỉnh sửa (xoá trang, crop, nội dung) được áp dụng trực tiếp khi tải PDF.</span>
          </div>
          <div className="pdf-edit-summary-actions">
            {deletedCount > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onRestoreDeletedPages}
              >
                <RotateCcw size={13} />
                Khôi phục trang đã xoá
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onResetAllEdits}
            >
              Đặt lại gốc
            </button>
          </div>
        </div>
      )}

      {isMerging ? (
        <LoadingPreview message="Đang xử lý tệp PDF..." />
      ) : !blobUrl ? (
        <EmptyPreview
          icon={<FileType size={20} />}
          message="Thêm ít nhất một tệp PDF hợp lệ để xem trước, xoá trang, crop, chỉnh sửa nội dung và tải xuống."
        />
      ) : viewMode === 'pages' ? (
        <div className="pdf-pages-surface">
          {isRenderingThumbs && thumbnails.length === 0 ? (
            <LoadingPreview message="Đang hiển thị các trang PDF..." />
          ) : thumbError ? (
            <EmptyPreview icon={<AlertTriangle size={20} />} message={thumbError} />
          ) : (
            <div className="pdf-pages-grid">
              {keptBasePageIndices.map((baseIdx, outIdx) => {
                const thumb = thumbnails[outIdx];
                const pageEdit = edits[baseIdx];
                const isCropped = Boolean(pageEdit?.crop && !isFullCrop(pageEdit.crop));
                const annCount = pageEdit?.annotations.length ?? 0;
                const isRotated = Boolean(pageEdit?.rotation && pageEdit.rotation % 360 !== 0);
                const canDelete = keptBasePageIndices.length > 1;

                return (
                  <article key={baseIdx} className="pdf-page-card">
                    <div
                      className="pdf-page-thumb-wrap"
                      onClick={() =>
                        baseBytes &&
                        setEditingTarget({
                          basePageIndex: baseIdx,
                          displayPageNumber: outIdx + 1,
                          mode: 'edit',
                        })
                      }
                      title="Bấm để chỉnh sửa nội dung hoặc crop trang này"
                    >
                      {thumb ? (
                        <img
                          src={thumb.dataUrl}
                          alt={`Trang ${outIdx + 1}`}
                          className="pdf-page-thumb-img"
                        />
                      ) : (
                        <div className="pdf-page-thumb-placeholder">
                          <Loader2 size={18} className="spin" />
                        </div>
                      )}

                      <span className="pdf-page-number-badge">Trang {outIdx + 1}</span>

                      {(isCropped || annCount > 0 || isRotated) && (
                        <div className="pdf-page-status-badges">
                          {isCropped && <span className="pdf-mini-badge">Đã crop</span>}
                          {annCount > 0 && (
                            <span className="pdf-mini-badge">{annCount} sửa</span>
                          )}
                          {isRotated && (
                            <span className="pdf-mini-badge">{pageEdit?.rotation}°</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pdf-page-card-actions">
                      <button
                        type="button"
                        className="pdf-page-action-btn"
                        disabled={!baseBytes}
                        onClick={() =>
                          setEditingTarget({
                            basePageIndex: baseIdx,
                            displayPageNumber: outIdx + 1,
                            mode: 'crop',
                          })
                        }
                        title="Cắt (Crop) trang này"
                      >
                        <Crop size={13} />
                        <span>Crop</span>
                      </button>
                      <button
                        type="button"
                        className="pdf-page-action-btn"
                        disabled={!baseBytes}
                        onClick={() =>
                          setEditingTarget({
                            basePageIndex: baseIdx,
                            displayPageNumber: outIdx + 1,
                            mode: 'edit',
                          })
                        }
                        title="Thêm chữ, che nội dung, tô sáng hoặc vẽ"
                      >
                        <Pencil size={13} />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        className="pdf-page-action-btn"
                        onClick={() => onRotatePage(baseIdx)}
                        title="Xoay trang 90° theo chiều kim đồng hồ"
                      >
                        <RotateCw size={13} />
                      </button>
                      <button
                        type="button"
                        className="pdf-page-action-btn is-danger"
                        disabled={!canDelete}
                        onClick={() => onDeletePage(baseIdx)}
                        title={
                          canDelete
                            ? 'Xoá trang này khỏi PDF'
                            : 'Không thể xoá trang cuối cùng'
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <iframe
            title="Xem trước tệp PDF đã gộp"
            className="pdf-preview-frame"
            src={blobUrl}
          />
          <div className="pdf-mobile-fallback">
            <p>
              Đã gộp thành công <strong>{result.mergedCount} tệp</strong> ({result.totalPages} trang · {formatBytes(result.byteSize)}).
            </p>
            <div className="pdf-mobile-actions">
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
              >
                <ExternalLink size={15} />
                Xem PDF toàn màn hình
              </a>
              <button
                type="button"
                className="btn btn-primary"
                onClick={onDownload}
              >
                <Download size={15} />
                Tải xuống .pdf
              </button>
            </div>
          </div>
        </>
      )}

      {editingTarget && baseBytes && (
        <PdfPageEditorModal
          basePdfBytes={baseBytes}
          basePageIndex={editingTarget.basePageIndex}
          displayPageNumber={editingTarget.displayPageNumber}
          initialMode={editingTarget.mode}
          initialEdit={edits[editingTarget.basePageIndex]}
          onSave={(patch) => {
            onSavePageEdit(editingTarget.basePageIndex, patch);
            setEditingTarget(null);
          }}
          onCancel={() => setEditingTarget(null)}
        />
      )}
    </section>
  );
}

/* ================= Shared Helpers ================= */
function WarningList({ warnings }: { warnings: string[] }) {
  return (
    <div className="warning-banner" role="alert">
      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>Lưu ý khi gộp:</strong>
        <ul>
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function EmptyPreview({ icon, message }: { icon: React.ReactNode; message: string }) {
  return (
    <div className="preview-empty">
      <div className="preview-empty-icon" aria-hidden="true">
        {icon}
      </div>
      <p>{message}</p>
    </div>
  );
}

function LoadingPreview({ message }: { message: string }) {
  return (
    <div className="preview-empty">
      <div className="preview-empty-icon" aria-hidden="true">
        <Loader2 size={20} className="spin" />
      </div>
      <p>{message}</p>
    </div>
  );
}
