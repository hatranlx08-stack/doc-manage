import { PDFDocument } from 'pdf-lib';
import type { PdfFileItem, PdfMergeOptions, PdfMergeResult } from '../types/merger';

export async function inspectPdfFile(
  id: string,
  name: string,
  size: number,
  buffer: ArrayBuffer
): Promise<PdfFileItem> {
  if (buffer.byteLength === 0) {
    return {
      id,
      name,
      size,
      buffer,
      pageCount: 0,
      isValid: false,
      errorMessage: 'Tệp PDF trống.',
      selected: false,
    };
  }

  try {
    const doc = await PDFDocument.load(buffer.slice(0), {
      ignoreEncryption: false,
    });
    return {
      id,
      name,
      size,
      buffer,
      pageCount: doc.getPageCount(),
      isValid: true,
      selected: true,
    };
  } catch (err) {
    const msg =
      err instanceof Error && /encrypt/i.test(err.message)
        ? 'Tệp PDF được đặt mật khẩu bảo vệ, không thể gộp.'
        : 'Không thể đọc tệp PDF (tệp bị lỗi hoặc sai định dạng).';
    return {
      id,
      name,
      size,
      buffer,
      pageCount: 0,
      isValid: false,
      errorMessage: msg,
      selected: false,
    };
  }
}

export async function mergePdfFiles(
  files: PdfFileItem[],
  options: PdfMergeOptions
): Promise<PdfMergeResult> {
  const activeFiles = files.filter((f) => f.selected);
  const warnings: string[] = [];

  if (activeFiles.length === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount: 0,
      totalPages: 0,
      byteSize: 0,
      warnings: [],
    };
  }

  const mergedPdf = await PDFDocument.create();
  if (options.title.trim()) {
    mergedPdf.setTitle(options.title.trim());
  }

  let mergedCount = 0;
  let skippedCount = 0;
  let totalPages = 0;

  for (const file of activeFiles) {
    if (!file.isValid) {
      skippedCount++;
      warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'PDF không hợp lệ'}`);
      continue;
    }

    try {
      const srcDoc = await PDFDocument.load(file.buffer.slice(0));
      const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of copiedPages) {
        mergedPdf.addPage(page);
      }
      totalPages += copiedPages.length;
      mergedCount++;
    } catch (err) {
      skippedCount++;
      warnings.push(
        `Bỏ qua "${file.name}": ${err instanceof Error ? err.message : 'Lỗi khi gộp trang PDF'}`
      );
    }
  }

  if (mergedCount === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount,
      totalPages: 0,
      byteSize: 0,
      warnings,
    };
  }

  const bytes = await mergedPdf.save();

  return {
    bytes,
    mergedCount,
    skippedCount,
    totalPages,
    byteSize: bytes.byteLength,
    warnings,
  };
}
