import { SlidersHorizontal } from 'lucide-react';
import type { FormatMode, MergeMode, MergeOptions } from '../types/xml';
import { isValidXmlTagName } from '../utils/xmlMerger';

interface MergeConfigPanelProps {
  options: MergeOptions;
  suggestedRootTag: string;
  outputFileName: string;
  onOptionsChange: (next: Partial<MergeOptions>) => void;
  onOutputFileNameChange: (name: string) => void;
}

export function MergeConfigPanel({
  options,
  suggestedRootTag,
  outputFileName,
  onOptionsChange,
  onOutputFileNameChange,
}: MergeConfigPanelProps) {
  const rootTagValid = isValidXmlTagName(options.rootTagName);
  const showSuggestButton =
    suggestedRootTag && suggestedRootTag !== options.rootTagName.trim();

  const handleModeChange = (mode: MergeMode) => {
    onOptionsChange({ mode });
  };

  const handleFormatChange = (formatMode: FormatMode) => {
    onOptionsChange({ formatMode });
  };

  return (
    <section className="panel" aria-label="Cấu hình gộp XML">
      <div className="panel-header">
        <h2 className="panel-title">
          <SlidersHorizontal size={15} />
          Tùy chọn gộp
        </h2>
      </div>

      <div className="panel-body">
        <div className="config-grid">
          <div className="field full">
            <span className="field-label">Chế độ gộp</span>
            <div className="segmented" role="radiogroup" aria-label="Chế độ gộp XML">
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'wrap-roots'}
                className={`segmented-btn${options.mode === 'wrap-roots' ? ' is-active' : ''}`}
                onClick={() => handleModeChange('wrap-roots')}
              >
                Gộp giữ thẻ gốc
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={options.mode === 'merge-children'}
                className={`segmented-btn${options.mode === 'merge-children' ? ' is-active' : ''}`}
                onClick={() => handleModeChange('merge-children')}
              >
                Gộp phần tử con
              </button>
            </div>
            <span className="field-hint">
              {options.mode === 'wrap-roots'
                ? 'Đặt nguyên vẹn từng thẻ gốc (ví dụ <HDon>) vào bên trong một thẻ bao ngoài mới.'
                : 'Bỏ thẻ gốc của từng tệp và gom toàn bộ phần tử con vào chung một thẻ gốc.'}
            </span>
          </div>

          <div className="field">
            <label htmlFor="root-tag-input" className="field-label">
              <span>Thẻ gốc (Root tag)</span>
              {showSuggestButton && (
                <button
                  type="button"
                  className="suggest-link"
                  onClick={() => onOptionsChange({ rootTagName: suggestedRootTag })}
                >
                  Gợi ý: {suggestedRootTag}
                </button>
              )}
            </label>
            <input
              id="root-tag-input"
              type="text"
              className={`text-input mono${!rootTagValid ? ' has-error' : ''}`}
              value={options.rootTagName}
              onChange={(e) => onOptionsChange({ rootTagName: e.target.value })}
              placeholder="DSHDon"
              spellCheck={false}
            />
            {!rootTagValid && (
              <span className="field-error">
                Tên thẻ phải bắt đầu bằng chữ cái hoặc "_", không có khoảng trắng và không bắt đầu bằng "xml".
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="output-filename-input" className="field-label">
              Tên tệp xuất
            </label>
            <input
              id="output-filename-input"
              type="text"
              className="text-input mono"
              value={outputFileName}
              onChange={(e) => onOutputFileNameChange(e.target.value)}
              placeholder="merged.xml"
              spellCheck={false}
            />
          </div>

          <div className="field full">
            <span className="field-label">Định dạng đầu ra</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="segmented" style={{ flex: '1 1 220px' }} role="radiogroup" aria-label="Định dạng XML">
                <button
                  type="button"
                  role="radio"
                  aria-checked={options.formatMode === 'pretty'}
                  className={`segmented-btn${options.formatMode === 'pretty' ? ' is-active' : ''}`}
                  onClick={() => handleFormatChange('pretty')}
                >
                  Định dạng đẹp (Pretty)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={options.formatMode === 'minify'}
                  className={`segmented-btn${options.formatMode === 'minify' ? ' is-active' : ''}`}
                  onClick={() => handleFormatChange('minify')}
                >
                  Nén 1 dòng (Minify)
                </button>
              </div>

              {options.formatMode === 'pretty' && (
                <select
                  aria-label="Số khoảng trắng thụt lề"
                  className="indent-select"
                  value={options.indentSize}
                  onChange={(e) =>
                    onOptionsChange({ indentSize: Number(e.target.value) === 4 ? 4 : 2 })
                  }
                >
                  <option value={2}>Thụt lề: 2 khoảng trắng</option>
                  <option value={4}>Thụt lề: 4 khoảng trắng</option>
                </select>
              )}
            </div>
          </div>

          <div className="field full">
            <div className="toggles-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.includeDeclaration}
                  onChange={(e) => onOptionsChange({ includeDeclaration: e.target.checked })}
                />
                <span>Thêm khai báo &lt;?xml version="1.0" encoding="UTF-8"?&gt;</span>
              </label>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={options.includeSourceComment}
                  onChange={(e) => onOptionsChange({ includeSourceComment: e.target.checked })}
                />
                <span>Chèn chú thích tên tệp nguồn</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
