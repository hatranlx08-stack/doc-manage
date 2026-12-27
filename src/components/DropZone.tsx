import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { FileUp, FolderOpen } from 'lucide-react';
import type { FormatDefinition } from '../types/merger';

interface DropZoneProps {
  format: FormatDefinition;
  onFilesAdded: (files: File[]) => void;
  isLoading?: boolean;
}

interface DirectoryHandleLike {
  kind: 'directory';
  values(): AsyncIterable<DirectoryHandleLike | FileHandleLike>;
}

interface FileHandleLike {
  kind: 'file';
  getFile(): Promise<File>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: () => Promise<DirectoryHandleLike>;
}

function matchesFormat(file: File, format: FormatDefinition): boolean {
  const lowerName = file.name.toLowerCase();
  if (format.extensions.some((ext) => lowerName.endsWith(ext))) {
    return true;
  }
  if (file.type && format.mimeTypes.includes(file.type)) {
    return true;
  }
  return false;
}

async function collectFilesFromDirectoryHandle(
  dirHandle: DirectoryHandleLike,
  format: FormatDefinition
): Promise<File[]> {
  const results: File[] = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file') {
      const file = await entry.getFile();
      if (matchesFormat(file, format)) {
        results.push(file);
      }
    } else if (entry.kind === 'directory') {
      const nested = await collectFilesFromDirectoryHandle(entry, format);
      results.push(...nested);
    }
  }
  return results;
}

function readAllDirectoryEntries(
  reader: FileSystemDirectoryReader
): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const entries: FileSystemEntry[] = [];
    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(entries);
          } else {
            entries.push(...batch);
            readBatch();
          }
        },
        (err) => reject(err)
      );
    };
    readBatch();
  });
}

async function collectFilesFromEntry(
  entry: FileSystemEntry,
  format: FormatDefinition
): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    return new Promise((resolve) => {
      fileEntry.file(
        (file) => resolve(matchesFormat(file, format) ? [file] : []),
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nested = await Promise.all(
      children.map((child) => collectFilesFromEntry(child, format))
    );
    return nested.flat();
  }

  return [];
}

export function DropZone({ format, onFilesAdded, isLoading }: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNotice(null);
  }, [format.id]);

  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.setAttribute('mozdirectory', '');
  }, []);

  const emitFiles = (files: File[], sourceLabel: string) => {
    if (files.length === 0) {
      setNotice(
        `Không tìm thấy tệp ${format.shortLabel} nào trong ${sourceLabel}.`
      );
      return;
    }
    setNotice(null);
    onFilesAdded(files);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry?.();
        if (entry) entries.push(entry);
      }

      if (entries.length > 0) {
        const collected = (
          await Promise.all(
            entries.map((entry) => collectFilesFromEntry(entry, format))
          )
        ).flat();
        emitFiles(collected, 'mục vừa kéo thả');
        return;
      }
    }

    const matchedFiles = Array.from(e.dataTransfer.files).filter((file) =>
      matchesFormat(file, format)
    );
    emitFiles(matchedFiles, 'các tệp vừa kéo thả');
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const matchedFiles = Array.from(e.target.files).filter((file) =>
      matchesFormat(file, format)
    );
    emitFiles(matchedFiles, 'danh sách tệp đã chọn');
    e.target.value = '';
  };

  const handleFolderInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const matchedFiles = Array.from(e.target.files).filter((file) =>
      matchesFormat(file, format)
    );
    emitFiles(matchedFiles, 'thư mục đã chọn');
    e.target.value = '';
  };

  const handlePickFolder = async () => {
    setNotice(null);
    const win = window as WindowWithDirectoryPicker;

    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const matchedFiles = await collectFilesFromDirectoryHandle(
          dirHandle,
          format
        );
        emitFiles(matchedFiles, 'thư mục đã chọn');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }

    folderInputRef.current?.click();
  };

  return (
    <div
      className={`dropzone${isDragging ? ' is-dragging' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      role="button"
      tabIndex={0}
      aria-label={`Kéo thả hoặc chọn nhiều tệp ${format.label}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInputRef.current?.click();
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={format.acceptAttr}
        multiple
        className="sr-only-input"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="sr-only-input"
        onChange={handleFolderInputChange}
      />

      <div className="dropzone-icon" aria-hidden="true">
        <FileUp size={20} strokeWidth={2} />
      </div>

      <p className="dropzone-title">
        {isLoading
          ? `Đang đọc các tệp ${format.label}...`
          : `Kéo thả tệp hoặc thư mục ${format.label} (${format.shortLabel}) vào đây`}
      </p>
      <p className="dropzone-hint">
        {format.description} — xử lý hoàn toàn trên trình duyệt
      </p>

      <div className="dropzone-actions" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={isLoading}
          onClick={() => fileInputRef.current?.click()}
        >
          <FileUp size={15} />
          Chọn tệp {format.label}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isLoading}
          onClick={handlePickFolder}
        >
          <FolderOpen size={15} />
          Chọn thư mục
        </button>
      </div>

      {notice && (
        <p
          className="dropzone-notice"
          role="status"
          onClick={(e) => e.stopPropagation()}
        >
          {notice}
        </p>
      )}
    </div>
  );
}
