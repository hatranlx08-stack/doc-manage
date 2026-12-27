export interface InvoiceMeta {
  invoiceNo?: string;
  symbol?: string;
  date?: string;
  seller?: string;
  total?: string;
}

export interface XmlFileItem {
  id: string;
  name: string;
  size: number;
  rawContent: string;
  rootTag: string | null;
  childCount: number;
  isValid: boolean;
  errorMessage?: string;
  selected: boolean;
  invoiceMeta?: InvoiceMeta;
}

export type MergeMode = 'wrap-roots' | 'merge-children';
export type FormatMode = 'pretty' | 'minify';

export interface MergeOptions {
  mode: MergeMode;
  rootTagName: string;
  includeDeclaration: boolean;
  formatMode: FormatMode;
  indentSize: 2 | 4;
  includeSourceComment: boolean;
}

export interface MergeResult {
  xml: string;
  mergedCount: number;
  skippedCount: number;
  byteSize: number;
  lineCount: number;
  warnings: string[];
}
