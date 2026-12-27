export type FileFormat = 'xml' | 'html' | 'word' | 'excel' | 'pdf' | 'scan';

export interface FormatDefinition {
  id: FileFormat;
  label: string;
  shortLabel: string;
  extensions: string[];
  acceptAttr: string;
  mimeTypes: string[];
  defaultOutputName: string;
  outputExtension: string;
  outputMime: string;
  description: string;
}

export const FORMAT_DEFINITIONS: Record<FileFormat, FormatDefinition> = {
  xml: {
    id: 'xml',
    label: 'XML',
    shortLabel: '.xml',
    extensions: ['.xml'],
    acceptAttr: '.xml,text/xml,application/xml',
    mimeTypes: ['text/xml', 'application/xml'],
    defaultOutputName: 'merged.xml',
    outputExtension: '.xml',
    outputMime: 'application/xml;charset=utf-8',
    description: 'Gộp nhiều tệp XML thành 1 tệp XML hợp lệ',
  },
  html: {
    id: 'html',
    label: 'HTML',
    shortLabel: '.html / .htm',
    extensions: ['.html', '.htm'],
    acceptAttr: '.html,.htm,text/html',
    mimeTypes: ['text/html'],
    defaultOutputName: 'merged.html',
    outputExtension: '.html',
    outputMime: 'text/html;charset=utf-8',
    description: 'Gộp nhiều trang HTML, giữ nguyên CSS và nội dung',
  },
  word: {
    id: 'word',
    label: 'Word',
    shortLabel: '.docx / .doc',
    extensions: ['.docx', '.doc'],
    acceptAttr:
      '.docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword',
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ],
    defaultOutputName: 'merged.docx',
    outputExtension: '.docx',
    outputMime:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    description: 'Gộp nhiều tệp Word (.docx, .doc) thành 1 tệp .docx',
  },
  excel: {
    id: 'excel',
    label: 'Excel',
    shortLabel: '.xlsx / .xls',
    extensions: ['.xlsx', '.xls'],
    acceptAttr:
      '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel',
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
    ],
    defaultOutputName: 'merged.xlsx',
    outputExtension: '.xlsx',
    outputMime:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    description: 'Gộp nhiều bảng tính Excel theo sheet hoặc nối tiếp dòng',
  },
  pdf: {
    id: 'pdf',
    label: 'PDF',
    shortLabel: '.pdf',
    extensions: ['.pdf'],
    acceptAttr: '.pdf,application/pdf',
    mimeTypes: ['application/pdf'],
    defaultOutputName: 'merged.pdf',
    outputExtension: '.pdf',
    outputMime: 'application/pdf',
    description: 'Gộp nhiều tài liệu PDF giữ nguyên bố cục và chất lượng gốc',
  },
  scan: {
    id: 'scan',
    label: 'Scan',
    shortLabel: 'Camera → PDF',
    extensions: ['.jpg', '.jpeg', '.png', '.webp'],
    acceptAttr: 'image/*',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    defaultOutputName: 'scan.pdf',
    outputExtension: '.pdf',
    outputMime: 'application/pdf',
    description: 'Quét tài liệu bằng camera, tự căn thẳng, kiểm tra mờ và xuất PDF',
  },
};

export const FORMAT_ORDER: FileFormat[] = ['pdf', 'word', 'excel', 'xml', 'html', 'scan'];

export interface QueueItemDisplay {
  id: string;
  name: string;
  size: number;
  isValid: boolean;
  selected: boolean;
  badgeText: string;
  badgeVariant?: 'default' | 'warning' | 'error';
  metaText?: string;
  subMetaText?: string;
  subMetaTitle?: string;
  errorMessage?: string;
}

/* HTML Types */
export interface HtmlFileItem {
  id: string;
  name: string;
  size: number;
  rawContent: string;
  title?: string;
  elementCount: number;
  styleCount: number;
  isValid: boolean;
  errorMessage?: string;
  selected: boolean;
}

export type HtmlMergeMode = 'full-document' | 'body-only';

export interface HtmlMergeOptions {
  mode: HtmlMergeMode;
  documentTitle: string;
  preserveStyles: boolean;
  addDivider: boolean;
  includeSourceComment: boolean;
}

export interface HtmlMergeResult {
  html: string;
  mergedCount: number;
  skippedCount: number;
  byteSize: number;
  lineCount: number;
  warnings: string[];
}

/* Word Types */
export interface WordFileItem {
  id: string;
  name: string;
  size: number;
  buffer: ArrayBuffer;
  kind: 'docx' | 'doc';
  paragraphCount: number;
  tableCount: number;
  previewText: string;
  isValid: boolean;
  errorMessage?: string;
  selected: boolean;
}

export interface WordMergeOptions {
  insertPageBreak: boolean;
  addFileHeading: boolean;
}

export interface WordMergeResult {
  bytes: Uint8Array | null;
  mergedCount: number;
  skippedCount: number;
  totalParagraphs: number;
  totalTables: number;
  byteSize: number;
  previewSections: Array<{ fileName: string; text: string }>;
  warnings: string[];
}

/* Excel Types */
export interface ExcelFileItem {
  id: string;
  name: string;
  size: number;
  buffer: ArrayBuffer;
  sheetNames: string[];
  totalRows: number;
  isValid: boolean;
  errorMessage?: string;
  selected: boolean;
}

export type ExcelMergeMode = 'keep-sheets' | 'append-rows';

export interface ExcelMergeOptions {
  mode: ExcelMergeMode;
  prefixSheetWithFileName: boolean;
  combinedSheetName: string;
  skipRepeatedHeaders: boolean;
  addSourceColumn: boolean;
}

export interface ExcelPreviewSheet {
  name: string;
  rows: string[][];
  totalRows: number;
}

export interface ExcelMergeResult {
  bytes: Uint8Array | null;
  mergedCount: number;
  skippedCount: number;
  sheetCount: number;
  totalRows: number;
  byteSize: number;
  previewSheets: ExcelPreviewSheet[];
  warnings: string[];
}

/* PDF Types */
export interface PdfFileItem {
  id: string;
  name: string;
  size: number;
  buffer: ArrayBuffer;
  pageCount: number;
  isValid: boolean;
  errorMessage?: string;
  selected: boolean;
}

export interface PdfMergeOptions {
  title: string;
}

export interface PdfMergeResult {
  bytes: Uint8Array | null;
  mergedCount: number;
  skippedCount: number;
  totalPages: number;
  byteSize: number;
  warnings: string[];
}
