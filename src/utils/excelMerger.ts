import ExcelJS from 'exceljs';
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

function isZipBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const view = new Uint8Array(buffer, 0, 4);
  return view[0] === 0x50 && view[1] === 0x4b; // 'PK'
}

function deepClone<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date) {
    return new Date(val.getTime()) as unknown as T;
  }
  if (Array.isArray(val)) {
    return val.map((item) => deepClone(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = deepClone(v);
    }
  }
  return out as T;
}

function formatCellPreviewValue(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (val instanceof Date) {
    return val.toLocaleDateString('vi-VN');
  }
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text ?? '').join('');
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
    if ('formula' in val && typeof val.formula === 'string') {
      return `=${val.formula}`;
    }
    if ('error' in val && typeof val.error === 'string') {
      return val.error;
    }
  }
  return String(val);
}

function extractSheetPreview(
  sheet: ExcelJS.Worksheet
): { rows: string[][]; totalRows: number } {
  const totalRows = sheet.rowCount;
  const colCount = Math.max(1, sheet.columnCount);
  const previewCount = Math.min(totalRows, MAX_PREVIEW_ROWS);
  const rows: string[][] = [];

  for (let r = 1; r <= previewCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= colCount; c++) {
      cells.push(formatCellPreviewValue(row.getCell(c)));
    }
    rows.push(cells);
  }

  return { rows, totalRows };
}

async function loadWorkbookWithExcelJs(buffer: ArrayBuffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();

  if (isZipBuffer(buffer)) {
    await wb.xlsx.load(buffer.slice(0));
    return wb;
  }

  // Legacy .xls fallback: convert to .xlsx buffer via SheetJS then load into ExcelJS
  const legacyWb = XLSX.read(buffer.slice(0), { type: 'array', cellStyles: true });
  const converted = XLSX.write(legacyWb, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;
  await wb.xlsx.load(converted);
  return wb;
}

function copyCellStyle(srcCell: ExcelJS.Cell, destCell: ExcelJS.Cell): void {
  if (srcCell.style) {
    destCell.style = deepClone(srcCell.style);
  }
}

function copyCellValue(srcCell: ExcelJS.Cell, destCell: ExcelJS.Cell): void {
  const val = srcCell.value;
  if (val === null || val === undefined) return;
  if (typeof val === 'object' && 'sharedFormula' in val) {
    // Convert shared formula to standalone formula or result so it stays valid after copy
    const sf = val as ExcelJS.CellSharedFormulaValue;
    if (sf.formula) {
      destCell.value = { formula: sf.formula, result: sf.result };
    } else if (sf.result !== undefined) {
      destCell.value = sf.result;
    }
    return;
  }
  destCell.value = deepClone(val);
}

/**
 * Parse an A1 range string like "A1:C3" into 1-based numeric coordinates.
 */
function parseA1Range(range: string): {
  top: number;
  left: number;
  bottom: number;
  right: number;
} | null {
  const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(range.trim());
  if (!match) return null;

  const colToNum = (letters: string): number => {
    let n = 0;
    for (const ch of letters.toUpperCase()) {
      n = n * 26 + (ch.charCodeAt(0) - 64);
    }
    return n;
  };

  return {
    left: colToNum(match[1]),
    top: Number(match[2]),
    right: colToNum(match[3]),
    bottom: Number(match[4]),
  };
}

function copyWorksheetPreservingFormatting(
  srcWb: ExcelJS.Workbook,
  srcSheet: ExcelJS.Worksheet,
  destWb: ExcelJS.Workbook,
  destSheetName: string
): ExcelJS.Worksheet {
  const destSheet = destWb.addWorksheet(destSheetName, {
    properties: srcSheet.properties ? deepClone(srcSheet.properties) : undefined,
    pageSetup: srcSheet.pageSetup ? deepClone(srcSheet.pageSetup) : undefined,
    views: srcSheet.views ? deepClone(srcSheet.views) : undefined,
    headerFooter: srcSheet.headerFooter ? deepClone(srcSheet.headerFooter) : undefined,
  });

  if (srcSheet.autoFilter) {
    destSheet.autoFilter = deepClone(srcSheet.autoFilter);
  }

  // Copy column widths, hidden flags, and column styles
  const colCount = srcSheet.columnCount;
  for (let c = 1; c <= colCount; c++) {
    const srcCol = srcSheet.getColumn(c);
    const destCol = destSheet.getColumn(c);
    if (srcCol.width !== undefined) destCol.width = srcCol.width;
    if (srcCol.hidden) destCol.hidden = true;
    if (srcCol.outlineLevel) destCol.outlineLevel = srcCol.outlineLevel;
    if (srcCol.style && Object.keys(srcCol.style).length > 0) {
      destCol.style = deepClone(srcCol.style);
    }
  }

  // Copy rows (height, hidden, outlineLevel) and all cells (value + style)
  srcSheet.eachRow({ includeEmpty: true }, (srcRow, rowNumber) => {
    const destRow = destSheet.getRow(rowNumber);
    if (srcRow.height !== undefined) destRow.height = srcRow.height;
    if (srcRow.hidden) destRow.hidden = true;
    if (srcRow.outlineLevel) destRow.outlineLevel = srcRow.outlineLevel;

    srcRow.eachCell({ includeEmpty: true }, (srcCell, colNumber) => {
      // Skip slave cells of merged ranges (values live on master cell)
      const isMergedSlave =
        srcCell.isMerged && srcCell.master && srcCell.master.address !== srcCell.address;
      const destCell = destRow.getCell(colNumber);
      if (!isMergedSlave) {
        copyCellValue(srcCell, destCell);
      }
      copyCellStyle(srcCell, destCell);
    });
  });

  // Copy merged cell ranges
  const merges = (srcSheet.model as { merges?: string[] }).merges ?? [];
  for (const range of merges) {
    try {
      destSheet.mergeCells(range);
    } catch {
      // Ignore overlapping/duplicate merge ranges
    }
  }

  // Copy embedded images
  try {
    const images = srcSheet.getImages();
    for (const imgRef of images) {
      const media = srcWb.getImage(Number(imgRef.imageId));
      if (media && (media.buffer || media.base64)) {
        const newImgId = destWb.addImage({
          buffer: media.buffer,
          base64: media.base64,
          extension: media.extension,
        });
        destSheet.addImage(newImgId, deepClone(imgRef.range));
      }
    }
  } catch {
    // Non-critical: continue if an image cannot be copied
  }

  return destSheet;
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
      errorMessage:
        'Không thể đọc tệp Excel (.xls / .xlsx). Tệp có thể bị hỏng hoặc đặt mật khẩu.',
      selected: false,
    };
  }
}

export async function mergeExcelFiles(
  files: ExcelFileItem[],
  options: ExcelMergeOptions
): Promise<ExcelMergeResult> {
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

  const outWb = new ExcelJS.Workbook();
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
        const srcWb = await loadWorkbookWithExcelJs(file.buffer);
        const baseFile = stripExtension(file.name);

        for (const srcSheet of srcWb.worksheets) {
          const desiredName = options.prefixSheetWithFileName
            ? `${baseFile}_${srcSheet.name}`
            : srcSheet.name;
          const finalName = makeUniqueSheetName(desiredName, usedSheetNames);

          const destSheet = copyWorksheetPreservingFormatting(
            srcWb,
            srcSheet,
            outWb,
            finalName
          );

          const preview = extractSheetPreview(destSheet);
          totalRows += preview.totalRows;
          previewSheets.push({
            name: finalName,
            rows: preview.rows,
            totalRows: preview.totalRows,
          });
        }

        mergedCount++;
      } catch (err) {
        skippedCount++;
        warnings.push(
          `Bỏ qua "${file.name}": ${
            err instanceof Error ? err.message : 'Lỗi khi đọc workbook.'
          }`
        );
      }
    }
  } else {
    // append-rows mode: merge all rows into a single sheet while preserving styles, heights, widths, and merges
    const sheetName = makeUniqueSheetName(
      options.combinedSheetName.trim() || 'Merged',
      usedSheetNames
    );
    const destSheet = outWb.addWorksheet(sheetName);
    const colOffset = options.addSourceColumn ? 1 : 0;

    let currentDestRow = 1;
    let hasHeader = false;
    let initializedSheetLayout = false;

    if (options.addSourceColumn) {
      destSheet.getColumn(1).width = 24;
    }

    for (const file of activeFiles) {
      if (!file.isValid) {
        skippedCount++;
        warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'Excel không hợp lệ'}`);
        continue;
      }

      try {
        const srcWb = await loadWorkbookWithExcelJs(file.buffer);

        for (const srcSheet of srcWb.worksheets) {
          if (srcSheet.rowCount === 0) continue;

          // Copy column widths & page setup from the first non-empty sheet
          if (!initializedSheetLayout) {
            if (srcSheet.pageSetup) {
              destSheet.pageSetup = deepClone(srcSheet.pageSetup);
            }
            if (srcSheet.views && srcSheet.views.length > 0) {
              destSheet.views = deepClone(srcSheet.views);
            }
            for (let c = 1; c <= srcSheet.columnCount; c++) {
              const srcCol = srcSheet.getColumn(c);
              const destCol = destSheet.getColumn(c + colOffset);
              if (srcCol.width !== undefined) destCol.width = srcCol.width;
            }
            initializedSheetLayout = true;
          }

          const skipFirstRow = options.skipRepeatedHeaders && hasHeader;
          const startSrcRow = skipFirstRow ? 2 : 1;
          const rowMap = new Map<number, number>();

          for (let r = startSrcRow; r <= srcSheet.rowCount; r++) {
            const srcRow = srcSheet.getRow(r);
            const destRow = destSheet.getRow(currentDestRow);
            rowMap.set(r, currentDestRow);

            if (srcRow.height !== undefined) destRow.height = srcRow.height;

            if (options.addSourceColumn) {
              const sourceCell = destRow.getCell(1);
              sourceCell.value = !hasHeader && r === 1 ? 'Tệp nguồn' : file.name;
              const firstSrcCell = srcRow.getCell(1);
              copyCellStyle(firstSrcCell, sourceCell);
            }

            srcRow.eachCell({ includeEmpty: true }, (srcCell, colNumber) => {
              const isMergedSlave =
                srcCell.isMerged &&
                srcCell.master &&
                srcCell.master.address !== srcCell.address;
              const destCell = destRow.getCell(colNumber + colOffset);
              if (!isMergedSlave) {
                copyCellValue(srcCell, destCell);
              }
              copyCellStyle(srcCell, destCell);
            });

            currentDestRow++;
          }

          // Re-apply merged cells that fall inside the copied rows
          const merges = (srcSheet.model as { merges?: string[] }).merges ?? [];
          for (const range of merges) {
            const parsed = parseA1Range(range);
            if (!parsed) continue;
            const mappedTop = rowMap.get(parsed.top);
            const mappedBottom = rowMap.get(parsed.bottom);
            if (mappedTop !== undefined && mappedBottom !== undefined) {
              try {
                destSheet.mergeCells(
                  mappedTop,
                  parsed.left + colOffset,
                  mappedBottom,
                  parsed.right + colOffset
                );
              } catch {
                // Ignore overlapping merge
              }
            }
          }

          hasHeader = true;
        }

        mergedCount++;
      } catch (err) {
        skippedCount++;
        warnings.push(
          `Bỏ qua "${file.name}": ${
            err instanceof Error ? err.message : 'Lỗi khi đọc dữ liệu sheet.'
          }`
        );
      }
    }

    if (mergedCount > 0) {
      const preview = extractSheetPreview(destSheet);
      totalRows = preview.totalRows;
      previewSheets.push({
        name: sheetName,
        rows: preview.rows,
        totalRows: preview.totalRows,
      });
    }
  }

  if (mergedCount === 0 || outWb.worksheets.length === 0) {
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

  const outBuffer = await outWb.xlsx.writeBuffer();
  const bytes = new Uint8Array(outBuffer as ArrayBuffer);

  return {
    bytes,
    mergedCount,
    skippedCount,
    sheetCount: outWb.worksheets.length,
    totalRows,
    byteSize: bytes.byteLength,
    previewSheets,
    warnings,
  };
}
