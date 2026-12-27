import {
  Camera,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType,
  Globe,
} from 'lucide-react';
import { FORMAT_DEFINITIONS, FORMAT_ORDER } from '../types/merger';
import type { FileFormat } from '../types/merger';

interface FormatTabsProps {
  activeFormat: FileFormat;
  counts: Record<FileFormat, number>;
  onSelect: (format: FileFormat) => void;
}

const FORMAT_ICONS: Record<FileFormat, typeof FileCode2> = {
  xml: FileCode2,
  html: Globe,
  word: FileText,
  excel: FileSpreadsheet,
  pdf: FileType,
  scan: Camera,
};

export function FormatTabs({ activeFormat, counts, onSelect }: FormatTabsProps) {
  return (
    <nav className="format-tabs-bar" aria-label="Chọn loại tệp cần gộp">
      <div className="format-tabs-inner" role="tablist">
        {FORMAT_ORDER.map((formatId) => {
          const def = FORMAT_DEFINITIONS[formatId];
          const Icon = FORMAT_ICONS[formatId];
          const isActive = activeFormat === formatId;
          const count = counts[formatId];

          return (
            <button
              key={formatId}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`format-tab${isActive ? ' is-active' : ''}`}
              onClick={() => onSelect(formatId)}
            >
              <Icon size={16} strokeWidth={2} />
              <span className="format-tab-label">{def.label}</span>
              <span className="format-tab-ext">{def.shortLabel}</span>
              {count > 0 && <span className="format-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
