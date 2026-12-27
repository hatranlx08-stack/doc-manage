import * as XLSX from 'xlsx';
import type {
  ExcelFileItem,
  ExcelMergeOptions,
  ExcelMergeResult,
  ExcelPreviewSheet,
} from '../types/merger';

const INVALID_SHEET_CHARS = /[\\/*?:[\]]/g;
const MAX_SHEET_NAME_LEN = 31;
const MAX_PREVIEW_ROWS = 50;

function stripExtension(name: string): string {
  return name.replace(/\.(xlsx|xls)$/i, '');
}

function makeUniqueSheetName(rawName: string, used: Set<string>): string {
  const cleaned = rawName.replace(INVALID_SHEET_CHARS, '_').trim() || 'Sheet';
  let candidate = cleaned.slice(0, MAX_SHEET_NAME_LEN);
  if (!used.has(candidate.toLowerCase())) {
    used.add(candidate.toLowerCase());
    return candidate;
  }

  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const base = cleaned.slice(0, MAX_SHEET_NAME_LEN - suffix.length);
    candidate = `${base}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }

  const fallback = `Sheet_${Date.now().toString().slice(-6)}`;
  used.add(fallback.toLowerCase());
  return fallback;
}

function normalizeRow(row: unknown[]): string[] {
  return row.map((cell) => {
    if (cell === null || cell === undefined) return '';
    return String(cell);
  });
}

export function inspectExcelFile(
  id: string,
  name: string,
  size: number,
  buffer: ArrayBuffer
): ExcelFileItem {
  if (buffer.byteLength === 0) {
    return {
      id,
      name,
      size,
      buffer,
      sheetNames: [],
      totalRows: 0,
      isValid: false,
      errorMessage: 'Tệp Excel trống.',
      selected: false,
    };
  }

  try {
    const wb = XLSX.read(buffer.slice(0), { type: 'array' });
    const sheetNames = wb.SheetNames ?? [];
    if (sheetNames.length === 0) {
      return {
        id,
        name,
        size,
        buffer,
        sheetNames: [],
        totalRows: 0,
        isValid: false,
        errorMessage: 'Tệp Excel không có sheet nào.',
        selected: false,
      };
    }

    let totalRows = 0;
    for (const sName of sheetNames) {
      const sheet = wb.Sheets[sName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
      });
      totalRows += rows.length;
    }

    return {
      id,
      name,
      size,
      buffer,
      sheetNames,
      totalRows,
      isValid: true,
      selected: true,
    };
  } catch {
    return {
      id,
      name,
      size,
      buffer,
      sheetNames: [],
      totalRows: 0,
      isValid: false,
      errorMessage: 'Không thể đọc tệp Excel (.xls / .xlsx). Tệp có thể bị hỏng hoặc đặt mật khẩu.',
      selected: false,
    };
  }
}

export function mergeExcelFiles(
  files: ExcelFileItem[],
  options: ExcelMergeOptions
): ExcelMergeResult {
  const activeFiles = files.filter((f) => f.selected);
  const warnings: string[] = [];

  if (activeFiles.length === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount: 0,
      sheetCount: 0,
      totalRows: 0,
      byteSize: 0,
      previewSheets: [],
      warnings: [],
    };
  }

  const outWb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();
  const previewSheets: ExcelPreviewSheet[] = [];

  let mergedCount = 0;
  let skippedCount = 0;
  let totalRows = 0;

  if (options.mode === 'keep-sheets') {
    for (const file of activeFiles) {
      if (!file.isValid) {
        skippedCount++;
        warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'Excel không hợp lệ'}`);
        continue;
      }

      try {
        const wb = XLSX.read(file.buffer.slice(0), { type: 'array' });
        const baseFile = stripExtension(file.name);

        for (const srcSheetName of wb.SheetNames) {
          const srcSheet = wb.Sheets[srcSheetName];
          if (!srcSheet) continue;

          const desiredName = options.prefixSheetWithFileName
            ? `${baseFile}_${srcSheetName}`
            : srcSheetName;
          const finalName = makeUniqueSheetName(desiredName, usedSheetNames);

          XLSX.utils.book_append_sheet(outWb, srcSheet, finalName);

          const rows = XLSX.utils.sheet_to_json<unknown[]>(srcSheet, {
            header: 1,
            defval: '',
          });
          totalRows += rows.length;
          previewSheets.push({
            name: finalName,
            rows: rows.slice(0, MAX_PREVIEW_ROWS).map(normalizeRow),
            totalRows: rows.length,
          });
        }

        mergedCount++;
      } catch {
        skippedCount++;
        warnings.push(`Bỏ qua "${file.name}": Lỗi khi đọc workbook.`);
      }
    }
  } else {
    // append-rows mode: merge all rows into a single sheet
    const combinedRows: unknown[][] = [];
    let hasHeader = false;

    for (const file of activeFiles) {
      if (!file.isValid) {
        skippedCount++;
        warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'Excel không hợp lệ'}`);
        continue;
      }

      try {
        const wb = XLSX.read(file.buffer.slice(0), { type: 'array' });
        for (const srcSheetName of wb.SheetNames) {
          const srcSheet = wb.Sheets[srcSheetName];
          if (!srcSheet) continue;

          const rows = XLSX.utils.sheet_to_json<unknown[]>(srcSheet, {
            header: 1,
            defval: '',
          });
          if (rows.length === 0) continue;

          rows.forEach((row, rowIndex) => {
            if (options.skipRepeatedHeaders && hasHeader && rowIndex === 0) {
              return;
            }
            if (options.addSourceColumn) {
              const sourceLabel =
                !hasHeader && rowIndex === 0 ? 'Tệp nguồn' : file.name;
              combinedRows.push([sourceLabel, ...row]);
            } else {
              combinedRows.push(row);
            }
          });

          hasHeader = true;
        }
        mergedCount++;
      } catch {
        skippedCount++;
        warnings.push(`Bỏ qua "${file.name}": Lỗi khi đọc dữ liệu sheet.`);
      }
    }

    if (mergedCount > 0) {
      const sheetName = makeUniqueSheetName(
        options.combinedSheetName.trim() || 'Merged',
        usedSheetNames
      );
      const mergedSheet = XLSX.utils.aoa_to_sheet(combinedRows);
      XLSX.utils.book_append_sheet(outWb, mergedSheet, sheetName);
      totalRows = combinedRows.length;
      previewSheets.push({
        name: sheetName,
        rows: combinedRows.slice(0, MAX_PREVIEW_ROWS).map(normalizeRow),
        totalRows: combinedRows.length,
      });
    }
  }

  if (mergedCount === 0 || outWb.SheetNames.length === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount,
      sheetCount: 0,
      totalRows: 0,
      byteSize: 0,
      previewSheets: [],
      warnings,
    };
  }

  const outArray = XLSX.write(outWb, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;
  const bytes = new Uint8Array(outArray);

  return {
    bytes,
    mergedCount,
    skippedCount,
    sheetCount: outWb.SheetNames.length,
    totalRows,
    byteSize: bytes.byteLength,
    previewSheets,
    warnings,
  };
}
