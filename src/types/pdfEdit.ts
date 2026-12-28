export interface PdfCropRect {
  /** Normalized 0..1 from left of visual page */
  x: number;
  /** Normalized 0..1 from top of visual page */
  y: number;
  /** Normalized 0..1 width */
  width: number;
  /** Normalized 0..1 height */
  height: number;
}

export interface PdfTextAnnotation {
  id: string;
  type: 'text';
  /** Normalized 0..1 from left */
  x: number;
  /** Normalized 0..1 from top */
  y: number;
  text: string;
  /** Font size in pt relative to a standard 842pt-tall A4 page */
  fontSize: number;
  color: string;
  backgroundColor?: string;
  bold?: boolean;
}

export interface PdfRectAnnotation {
  id: string;
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  fillColor: string;
  opacity: number;
}

export interface PdfDrawAnnotation {
  id: string;
  type: 'draw';
  points: Array<{ x: number; y: number }>;
  color: string;
  /** Stroke width in px at a 1000px reference page width */
  strokeWidth: number;
  opacity: number;
}

export type PdfPageAnnotation =
  | PdfTextAnnotation
  | PdfRectAnnotation
  | PdfDrawAnnotation;

export interface PdfPageEdit {
  deleted?: boolean;
  /** Additional clockwise rotation in degrees (0 | 90 | 180 | 270) */
  rotation?: number;
  crop?: PdfCropRect | null;
  annotations: PdfPageAnnotation[];
}

/** Keyed by 0-based page index in the merged (base) PDF */
export type PdfEditMap = Record<number, PdfPageEdit>;

export interface RenderedPdfPage {
  /** 0-based index in the base merged PDF */
  basePageIndex: number;
  /** 1-based display number in the current output PDF */
  displayPageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}
