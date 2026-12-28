import { PDFDocument, degrees } from 'pdf-lib';
import type {
  PdfCropRect,
  PdfEditMap,
  PdfPageAnnotation,
  PdfPageEdit,
} from '../types/pdfEdit';

export interface ApplyPdfEditsResult {
  bytes: Uint8Array | null;
  totalPages: number;
  byteSize: number;
  /** Maps output page index (0-based) -> original base merged page index (0-based) */
  keptBasePageIndices: number[];
}

export function hasAnyPdfEdits(edits: PdfEditMap): boolean {
  return Object.values(edits).some(
    (edit) =>
      Boolean(edit.deleted) ||
      Boolean(edit.rotation && edit.rotation % 360 !== 0) ||
      Boolean(edit.crop && !isFullCrop(edit.crop)) ||
      edit.annotations.length > 0
  );
}

export function isFullCrop(crop: PdfCropRect | null | undefined): boolean {
  if (!crop) return true;
  return (
    crop.x <= 0.002 &&
    crop.y <= 0.002 &&
    crop.width >= 0.996 &&
    crop.height >= 0.996
  );
}

export function normalizeCropRect(crop: PdfCropRect): PdfCropRect {
  const x = Math.max(0, Math.min(0.95, crop.x));
  const y = Math.max(0, Math.min(0.95, crop.y));
  const width = Math.max(0.05, Math.min(1 - x, crop.width));
  const height = Math.max(0.05, Math.min(1 - y, crop.height));
  return { x, y, width, height };
}

/**
 * Draw all page annotations (rects, drawings, Vietnamese Unicode text)
 * onto an offscreen canvas with transparent background, returning PNG bytes.
 */
async function renderAnnotationsToPngBytes(
  annotations: PdfPageAnnotation[],
  visualWidthPt: number,
  visualHeightPt: number
): Promise<Uint8Array | null> {
  if (annotations.length === 0 || typeof document === 'undefined') {
    return null;
  }

  // Render at ~2.5x PDF points (approx 180 DPI), capped at 2400px for memory safety
  const maxDim = 2400;
  const rawScale = 2.5;
  const scale = Math.min(
    rawScale,
    maxDim / Math.max(1, visualWidthPt),
    maxDim / Math.max(1, visualHeightPt)
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(visualWidthPt * scale));
  canvas.height = Math.max(1, Math.round(visualHeightPt * scale));

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const w = canvas.width;
  const h = canvas.height;

  // Draw in order: rectangles -> drawings -> text (so text always stays crisp on top of whiteout)
  const ordered = [
    ...annotations.filter((a) => a.type === 'rect'),
    ...annotations.filter((a) => a.type === 'draw'),
    ...annotations.filter((a) => a.type === 'text'),
  ];

  for (const item of ordered) {
    ctx.save();
    if (item.type === 'rect') {
      ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity));
      ctx.fillStyle = item.fillColor;
      ctx.fillRect(
        item.x * w,
        item.y * h,
        item.width * w,
        item.height * h
      );
    } else if (item.type === 'draw') {
      if (item.points.length >= 2) {
        ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity));
        ctx.strokeStyle = item.color;
        ctx.lineWidth = Math.max(1, (item.strokeWidth / 1000) * w);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(item.points[0].x * w, item.points[0].y * h);
        for (let i = 1; i < item.points.length; i++) {
          ctx.lineTo(item.points[i].x * w, item.points[i].y * h);
        }
        ctx.stroke();
      }
    } else if (item.type === 'text') {
      const content = item.text;
      if (content.trim().length > 0) {
        const fontPx = Math.max(8, (item.fontSize / 842) * h);
        const weight = item.bold ? '700' : '500';
        ctx.font = `${weight} ${fontPx}px "Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textBaseline = 'top';

        const lines = content.split(/\r?\n/);
        const lineHeight = fontPx * 1.28;
        const padX = fontPx * 0.24;
        const padY = fontPx * 0.14;

        let maxLineW = 0;
        for (const line of lines) {
          maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
        }

        const tx = item.x * w;
        const ty = item.y * h;

        if (item.backgroundColor) {
          ctx.fillStyle = item.backgroundColor;
          ctx.fillRect(
            tx - padX,
            ty - padY,
            maxLineW + padX * 2,
            lines.length * lineHeight + padY * 2
          );
        }

        ctx.fillStyle = item.color;
        lines.forEach((line, idx) => {
          ctx.fillText(line, tx, ty + idx * lineHeight);
        });
      }
    }
    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Compute PDF-coordinate CropBox from a normalized top-left visual crop rect,
 * taking into account the page's current CropBox and rotation angle.
 */
export function mapVisualCropToPdfBox(
  box: { x: number; y: number; width: number; height: number },
  rotationDeg: number,
  crop: PdfCropRect
): { x: number; y: number; width: number; height: number } {
  const norm = normalizeCropRect(crop);
  const rot = ((rotationDeg % 360) + 360) % 360;
  const { x: cx, y: cy, width: cw, height: ch } = box;

  if (rot === 90) {
    return {
      x: cx + norm.y * cw,
      y: cy + norm.x * ch,
      width: norm.height * cw,
      height: norm.width * ch,
    };
  }
  if (rot === 180) {
    return {
      x: cx + (1 - norm.x - norm.width) * cw,
      y: cy + norm.y * ch,
      width: norm.width * cw,
      height: norm.height * ch,
    };
  }
  if (rot === 270) {
    return {
      x: cx + (1 - norm.y - norm.height) * cw,
      y: cy + (1 - norm.x - norm.width) * ch,
      width: norm.height * cw,
      height: norm.width * ch,
    };
  }
  // 0 degrees
  return {
    x: cx + norm.x * cw,
    y: cy + (1 - norm.y - norm.height) * ch,
    width: norm.width * cw,
    height: norm.height * ch,
  };
}

/**
 * Apply page deletions, rotations, crops, and content annotations to a PDF byte array.
 */
export async function applyPdfEdits(
  baseBytes: Uint8Array,
  edits: PdfEditMap
): Promise<ApplyPdfEditsResult> {
  const srcDoc = await PDFDocument.load(baseBytes.slice(0));
  const totalBasePages = srcDoc.getPageCount();

  const keptBasePageIndices: number[] = [];
  for (let i = 0; i < totalBasePages; i++) {
    if (!edits[i]?.deleted) {
      keptBasePageIndices.push(i);
    }
  }

  if (keptBasePageIndices.length === 0) {
    return {
      bytes: null,
      totalPages: 0,
      byteSize: 0,
      keptBasePageIndices: [],
    };
  }

  // Fast path: no edits at all
  if (!hasAnyPdfEdits(edits)) {
    return {
      bytes: baseBytes,
      totalPages: totalBasePages,
      byteSize: baseBytes.byteLength,
      keptBasePageIndices,
    };
  }

  const outDoc = await PDFDocument.create();
  const title = srcDoc.getTitle();
  if (title) {
    outDoc.setTitle(title);
  }

  const copiedPages = await outDoc.copyPages(srcDoc, keptBasePageIndices);

  for (let outIdx = 0; outIdx < copiedPages.length; outIdx++) {
    const baseIdx = keptBasePageIndices[outIdx];
    const page = copiedPages[outIdx];
    const edit: PdfPageEdit | undefined = edits[baseIdx];

    outDoc.addPage(page);

    if (!edit) continue;

    const existingRot = ((page.getRotation().angle % 360) + 360) % 360;
    const baseBox = page.getCropBox() ?? page.getMediaBox();
    const isSideways = existingRot === 90 || existingRot === 270;
    const visW = isSideways ? baseBox.height : baseBox.width;
    const visH = isSideways ? baseBox.width : baseBox.height;

    // 1. Draw annotations overlay (in visual coordinates of the uncropped page)
    if (edit.annotations.length > 0) {
      const pngBytes = await renderAnnotationsToPngBytes(
        edit.annotations,
        visW,
        visH
      );
      if (pngBytes) {
        const embedded = await outDoc.embedPng(pngBytes);
        const { x: cx, y: cy, width: cw, height: ch } = baseBox;

        if (existingRot === 90) {
          page.drawImage(embedded, {
            x: cx,
            y: cy + ch,
            width: ch,
            height: cw,
            rotate: degrees(-90),
          });
        } else if (existingRot === 180) {
          page.drawImage(embedded, {
            x: cx + cw,
            y: cy + ch,
            width: cw,
            height: ch,
            rotate: degrees(180),
          });
        } else if (existingRot === 270) {
          page.drawImage(embedded, {
            x: cx + cw,
            y: cy,
            width: ch,
            height: cw,
            rotate: degrees(90),
          });
        } else {
          page.drawImage(embedded, {
            x: cx,
            y: cy,
            width: cw,
            height: ch,
            rotate: degrees(0),
          });
        }
      }
    }

    // 2. Apply crop (non-destructive vector crop via CropBox + MediaBox)
    if (edit.crop && !isFullCrop(edit.crop)) {
      const nextBox = mapVisualCropToPdfBox(baseBox, existingRot, edit.crop);
      page.setCropBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
      page.setMediaBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
    }

    // 3. Apply additional clockwise rotation
    if (edit.rotation && edit.rotation % 360 !== 0) {
      page.setRotation(degrees((existingRot + edit.rotation) % 360));
    }
  }

  const bytes = await outDoc.save();

  return {
    bytes,
    totalPages: keptBasePageIndices.length,
    byteSize: bytes.byteLength,
    keptBasePageIndices,
  };
}
