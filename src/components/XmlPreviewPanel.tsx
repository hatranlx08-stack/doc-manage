import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy, Download } from 'lucide-react';
import type { FormatMode, MergeResult } from '../types/xml';
import { formatBytes } from '../utils/xmlMerger';

interface XmlPreviewPanelProps {
  result: MergeResult;
  formatMode: FormatMode;
  canExport: boolean;
  onDownload: () => void;
}

const PREVIEW_CHAR_LIMIT = 45_000;

export function XmlPreviewPanel({
  result,
  formatMode,
  canExport,
  onDownload,
}: XmlPreviewPanelProps) {
  const [copied, setCopied] = useState(false);
  const [showFull, setShowFull] = useState(false);

  useEffect(() => {
    setShowFull(false);
  }, [result.xml]);

  const isTruncated = !showFull && result.xml.length > PREVIEW_CHAR_LIMIT;
  const displayedXml = isTruncated
    ? result.xml.slice(0, PREVIEW_CHAR_LIMIT) + '\n...'
    : result.xml;

  const handleCopy = async () => {
    if (!result.xml) return;
    try {
      await navigator.clipboard.writeText(result.xml);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy via textarea
      const textarea = document.createElement('textarea');
      textarea.value = result.xml;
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
    <section className="panel" aria-label="Xem trước kết quả XML">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <Code2 size={15} />
            Kết quả XML
          </h2>
          {result.mergedCount > 0 && (
            <div className="preview-stats">
              <span>{result.mergedCount} tệp</span>
              <span>· {formatBytes(result.byteSize)}</span>
              <span>· {result.lineCount.toLocaleString('vi-VN')} dòng</span>
            </div>
          )}
        </div>

        <div className="preview-actions">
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
            Tải xuống .xml
          </button>
        </div>
      </div>

      {result.warnings.length > 0 && (
        <div className="warning-banner" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Một số tệp đã được bỏ qua:</strong>
            <ul>
              {result.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {result.mergedCount === 0 ? (
        <div className="preview-empty">
          <div className="preview-empty-icon" aria-hidden="true">
            <Code2 size={20} />
          </div>
          <p>
            Thêm ít nhất một tệp XML hợp lệ để xem trước và tải xuống tệp đã gộp.
          </p>
        </div>
      ) : (
        <>
          <pre
            className={`code-surface${formatMode === 'minify' ? ' is-minified' : ''}`}
            tabIndex={0}
            aria-label="Nội dung XML đã gộp"
          >
            <code>{displayedXml}</code>
          </pre>

          {isTruncated && (
            <div className="code-truncation-bar">
              <span>
                Đang hiển thị {(PREVIEW_CHAR_LIMIT / 1000).toFixed(0)}K /{' '}
                {(result.xml.length / 1000).toFixed(0)}K ký tự để giữ giao diện mượt. Tệp tải xuống và sao chép luôn có đầy đủ 100% nội dung.
              </span>
              <button
                type="button"
                className="code-truncation-btn"
                onClick={() => setShowFull(true)}
              >
                Hiển thị toàn bộ
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
