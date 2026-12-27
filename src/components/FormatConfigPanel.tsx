import { SlidersHorizontal } from 'lucide-react';
import type {
  ExcelMergeOptions,
  HtmlMergeOptions,
  PdfMergeOptions,
  WordMergeOptions,
} from '../types/merger';

interface HtmlConfigProps {
  options: HtmlMergeOptions;
  outputFileName: string;
  onOptionsChange: (patch: Partial<HtmlMergeOptions>) => void;
  onOutputFileNameChange: (name: string) => void;
}

export function HtmlConfigPanel({
  options,
  outputFileName,
  onOptionsChange,
  onOutputFileNameChange,
}: HtmlConfigProps) {
  return (
    <section className="panel" aria-label="Cấu hình gộp HTML">
      <div className="panel-header">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} />
          Tùy chọn gộp HTML
        </h2>
      </div>
      <div className="panel-body">
        <div className="config-grid">
          <div className="field full">
            <span className="field-label">Chế độ gộp</span>
            <div className="segmented" role="radiogroup" aria-label="Chế độ gộp HTML">
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'full-document'}
                className={`segmented-btn${options.mode === 'full-document' ? ' is-active' : ''}`}
                onClick={() => onOptionsChange({ mode: 'full-document' })}
              >
                Tài liệu HTML đầy đủ
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'body-only'}
                className={`segmented-btn${options.mode === 'body-only' ? ' is-active' : ''}`}
                onClick={() => onOptionsChange({ mode: 'body-only' })}
              >
                Chỉ nội dung &lt;body&gt;
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="html-title-input" className="field-label">
              Tiêu đề trang (&lt;title&gt;)
            </label>
            <input
              id="html-title-input"
              type="text"
              className="text-input"
              disabled={options.mode === 'body-only'}
              value={options.documentTitle}
              onChange={(e) => onOptionsChange({ documentTitle: e.target.value })}
              placeholder="Merged HTML"
            />
          </div>

          <div className="field">
            <label htmlFor="html-output-input" className="field-label">
              Tên tệp xuất
            </label>
            <input
              id="html-output-input"
              type="text"
              className="text-input mono"
              value={outputFileName}
              onChange={(e) => onOutputFileNameChange(e.target.value)}
              placeholder="merged.html"
              spellCheck={false}
            />
          </div>

          <div className="field full">
            <div className="toggles-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.preserveStyles}
                  disabled={options.mode === 'body-only'}
                  onChange={(e) => onOptionsChange({ preserveStyles: e.target.checked })}
                />
                <span>Giữ lại CSS (&lt;style&gt; / &lt;link&gt;)</span>
              </label>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.addDivider}
                  onChange={(e) => onOptionsChange({ addDivider: e.target.checked })}
                />
                <span>Chèn đường ngăn cách (&lt;hr&gt;)</span>
              </label>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.includeSourceComment}
                  onChange={(e) =>
                    onOptionsChange({ includeSourceComment: e.target.checked })
                  }
                />
                <span>Chú thích tên tệp nguồn</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface WordConfigProps {
  options: WordMergeOptions;
  outputFileName: string;
  onOptionsChange: (patch: Partial<WordMergeOptions>) => void;
  onOutputFileNameChange: (name: string) => void;
}

export function WordConfigPanel({
  options,
  outputFileName,
  onOptionsChange,
  onOutputFileNameChange,
}: WordConfigProps) {
  return (
    <section className="panel" aria-label="Cấu hình gộp Word">
      <div className="panel-header">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} />
          Tùy chọn gộp Word
        </h2>
      </div>
      <div className="panel-body">
        <div className="config-grid">
          <div className="field full">
            <label htmlFor="word-output-input" className="field-label">
              Tên tệp xuất (.docx)
            </label>
            <input
              id="word-output-input"
              type="text"
              className="text-input mono"
              value={outputFileName}
              onChange={(e) => onOutputFileNameChange(e.target.value)}
              placeholder="merged.docx"
              spellCheck={false}
            />
            <span className="field-hint">
              Tệp .docx được gộp nguyên định dạng (bảng, hình ảnh, kiểu chữ). Tệp .doc cũ được trích xuất văn bản và xuất sang .docx.
            </span>
          </div>

          <div className="field full">
            <div className="toggles-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.insertPageBreak}
                  onChange={(e) => onOptionsChange({ insertPageBreak: e.target.checked })}
                />
                <span>Ngắt trang giữa các tệp</span>
              </label>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.addFileHeading}
                  onChange={(e) => onOptionsChange({ addFileHeading: e.target.checked })}
                />
                <span>Chèn tên tệp nguồn làm tiêu đề mỗi phần</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface ExcelConfigProps {
  options: ExcelMergeOptions;
  outputFileName: string;
  onOptionsChange: (patch: Partial<ExcelMergeOptions>) => void;
  onOutputFileNameChange: (name: string) => void;
}

export function ExcelConfigPanel({
  options,
  outputFileName,
  onOptionsChange,
  onOutputFileNameChange,
}: ExcelConfigProps) {
  return (
    <section className="panel" aria-label="Cấu hình gộp Excel">
      <div className="panel-header">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} />
          Tùy chọn gộp Excel
        </h2>
      </div>
      <div className="panel-body">
        <div className="config-grid">
          <div className="field full">
            <span className="field-label">Chế độ gộp</span>
            <div className="segmented" role="radiogroup" aria-label="Chế độ gộp Excel">
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'keep-sheets'}
                className={`segmented-btn${options.mode === 'keep-sheets' ? ' is-active' : ''}`}
                onClick={() => onOptionsChange({ mode: 'keep-sheets' })}
              >
                Gộp thành nhiều sheet
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'append-rows'}
                className={`segmented-btn${options.mode === 'append-rows' ? ' is-active' : ''}`}
                onClick={() => onOptionsChange({ mode: 'append-rows' })}
              >
                Gộp nối tiếp vào 1 sheet
              </button>
            </div>
            <span className="field-hint">
              {options.mode === 'keep-sheets'
                ? 'Giữ nguyên từng sheet của tất cả tệp Excel trong cùng 1 workbook.'
                : 'Nối tất cả các dòng dữ liệu từ mọi sheet vào chung 1 bảng duy nhất.'}
            </span>
          </div>

          {options.mode === 'append-rows' && (
            <div className="field">
              <label htmlFor="excel-sheet-input" className="field-label">
                Tên sheet gộp
              </label>
              <input
                id="excel-sheet-input"
                type="text"
                className="text-input"
                value={options.combinedSheetName}
                onChange={(e) => onOptionsChange({ combinedSheetName: e.target.value })}
                placeholder="Merged"
                maxLength={31}
              />
            </div>
          )}

          <div className={`field${options.mode === 'keep-sheets' ? ' full' : ''}`}>
            <label htmlFor="excel-output-input" className="field-label">
              Tên tệp xuất (.xlsx)
            </label>
            <input
              id="excel-output-input"
              type="text"
              className="text-input mono"
              value={outputFileName}
              onChange={(e) => onOutputFileNameChange(e.target.value)}
              placeholder="merged.xlsx"
              spellCheck={false}
            />
          </div>

          <div className="field full">
            <div className="toggles-row">
              {options.mode === 'keep-sheets' ? (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={options.prefixSheetWithFileName}
                    onChange={(e) =>
                      onOptionsChange({ prefixSheetWithFileName: e.target.checked })
                    }
                  />
                  <span>Thêm tên tệp vào trước tên sheet</span>
                </label>
              ) : (
                <>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={options.skipRepeatedHeaders}
                      onChange={(e) =>
                        onOptionsChange({ skipRepeatedHeaders: e.target.checked })
                      }
                    />
                    <span>Bỏ qua dòng tiêu đề lặp lại từ tệp thứ 2</span>
                  </label>

                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={options.addSourceColumn}
                      onChange={(e) =>
                        onOptionsChange({ addSourceColumn: e.target.checked })
                      }
                    />
                    <span>Thêm cột &quot;Tệp nguồn&quot;</span>
                  </label>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface PdfConfigProps {
  options: PdfMergeOptions;
  outputFileName: string;
  onOptionsChange: (patch: Partial<PdfMergeOptions>) => void;
  onOutputFileNameChange: (name: string) => void;
}

export function PdfConfigPanel({
  options,
  outputFileName,
  onOptionsChange,
  onOutputFileNameChange,
}: PdfConfigProps) {
  return (
    <section className="panel" aria-label="Cấu hình gộp PDF">
      <div className="panel-header">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} />
          Tùy chọn gộp PDF
        </h2>
      </div>
      <div className="panel-body">
        <div className="config-grid">
          <div className="field">
            <label htmlFor="pdf-title-input" className="field-label">
              Tiêu đề tài liệu (Metadata)
            </label>
            <input
              id="pdf-title-input"
              type="text"
              className="text-input"
              value={options.title}
              onChange={(e) => onOptionsChange({ title: e.target.value })}
              placeholder="Tài liệu PDF đã gộp"
            />
          </div>

          <div className="field">
            <label htmlFor="pdf-output-input" className="field-label">
              Tên tệp xuất (.pdf)
            </label>
            <input
              id="pdf-output-input"
              type="text"
              className="text-input mono"
              value={outputFileName}
              onChange={(e) => onOutputFileNameChange(e.target.value)}
              placeholder="merged.pdf"
              spellCheck={false}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
