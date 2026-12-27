import { useState } from 'react';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  ArrowUpZA,
  GripVertical,
  Trash2,
  X,
} from 'lucide-react';
import type { QueueItemDisplay } from '../types/merger';
import { formatBytes } from '../utils/xmlMerger';

interface FileQueueProps {
  formatLabel: string;
  items: QueueItemDisplay[];
  sortAsc: boolean;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onSortByName: () => void;
}

export function FileQueue({
  formatLabel,
  items,
  sortAsc,
  onToggleSelect,
  onToggleSelectAll,
  onRemove,
  onClearAll,
  onMove,
  onSortByName,
}: FileQueueProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const validItems = items.filter((f) => f.isValid);
  const selectedValidCount = validItems.filter((f) => f.selected).length;
  const allSelected =
    validItems.length > 0 && selectedValidCount === validItems.length;

  return (
    <section className="panel" aria-label={`Danh sách tệp ${formatLabel}`}>
      <div className="panel-header">
        <label className="queue-select-all">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={validItems.length === 0}
            onChange={onToggleSelectAll}
            style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
          />
          <span>
            Danh sách tệp {formatLabel} ({selectedValidCount}/{items.length})
          </span>
        </label>

        {items.length > 0 && (
          <div className="queue-toolbar">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onSortByName}
              title={sortAsc ? 'Sắp xếp tên tệp A → Z' : 'Sắp xếp tên tệp Z → A'}
            >
              {sortAsc ? <ArrowDownAZ size={15} /> : <ArrowUpZA size={15} />}
              {sortAsc ? 'A–Z' : 'Z–A'}
            </button>
            <button
              type="button"
              className="btn btn-danger-ghost"
              onClick={onClearAll}
            >
              <Trash2 size={14} />
              Xóa hết
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="queue-empty">
          Chưa có tệp {formatLabel} nào. Hãy chọn hoặc kéo thả các tệp vào khung phía trên.
        </div>
      ) : (
        <ul className="queue-list">
          {items.map((item, index) => (
            <li
              key={item.id}
              className={`queue-item${!item.isValid ? ' is-invalid' : ''}${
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
                  onMove(dragIndex, overIndex);
                }
                setDragIndex(null);
                setOverIndex(null);
              }}
            >
              <span
                className="queue-drag-handle"
                title="Kéo để thay đổi thứ tự"
                aria-hidden="true"
              >
                <GripVertical size={15} />
              </span>

              <input
                type="checkbox"
                className="queue-checkbox"
                checked={item.selected}
                disabled={!item.isValid}
                onChange={() => onToggleSelect(item.id)}
                aria-label={`Chọn tệp ${item.name}`}
              />

              <div className="queue-info">
                <div className="queue-name-row">
                  <span className="queue-filename" title={item.name}>
                    {item.name}
                  </span>
                  <span
                    className={`tag-badge${
                      item.badgeVariant === 'error'
                        ? ' error'
                        : item.badgeVariant === 'warning'
                          ? ' warning'
                          : ''
                    }`}
                  >
                    {item.badgeText}
                  </span>
                </div>

                <div className="queue-meta">
                  <span>{formatBytes(item.size)}</span>
                  {item.metaText && <span>· {item.metaText}</span>}
                </div>

                {item.subMetaText && (
                  <div
                    className="queue-invoice-meta"
                    title={item.subMetaTitle ?? item.subMetaText}
                  >
                    {item.subMetaText}
                  </div>
                )}

                {!item.isValid && item.errorMessage && (
                  <div className="queue-error-text">{item.errorMessage}</div>
                )}
              </div>

              <div className="queue-item-actions">
                <button
                  type="button"
                  className="btn-icon"
                  disabled={index === 0}
                  onClick={() => onMove(index, index - 1)}
                  title="Di chuyển lên"
                  aria-label={`Di chuyển ${item.name} lên`}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  disabled={index === items.length - 1}
                  onClick={() => onMove(index, index + 1)}
                  title="Di chuyển xuống"
                  aria-label={`Di chuyển ${item.name} xuống`}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="btn-icon danger"
                  onClick={() => onRemove(item.id)}
                  title="Xóa tệp"
                  aria-label={`Xóa ${item.name}`}
                >
                  <X size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
