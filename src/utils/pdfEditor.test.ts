import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  applyPdfEdits,
  hasAnyPdfEdits,
  isFullCrop,
  mapVisualCropToPdfBox,
} from './pdfEditor';
import type { PdfEditMap } from '../types/pdfEdit';

async function createSamplePdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([600, 800]);
  }
  return doc.save();
}

describe('pdfEditor', () => {
  it('deletes specified pages and preserves remaining page indices', async () => {
    const baseBytes = await createSamplePdf(3);
    const edits: PdfEditMap = {
      1: { deleted: true, annotations: [] },
    };

    const result = await applyPdfEdits(baseBytes, edits);
    expect(result.totalPages).toBe(2);
    expect(result.keptBasePageIndices).toEqual([0, 2]);
    expect(result.bytes).not.toBeNull();

    const loaded = await PDFDocument.load(result.bytes!);
    expect(loaded.getPageCount()).toBe(2);
  });

  it('crops a page accurately in PDF coordinates and updates MediaBox/CropBox', async () => {
    const baseBytes = await createSamplePdf(1);
    const edits: PdfEditMap = {
      0: {
        crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
        annotations: [],
      },
    };

    const result = await applyPdfEdits(baseBytes, edits);
    expect(result.bytes).not.toBeNull();

    const loaded = await PDFDocument.load(result.bytes!);
    const page = loaded.getPage(0);
    const cropBox = page.getCropBox();
    const mediaBox = page.getMediaBox();

    expect(cropBox.x).toBeCloseTo(60, 1);
    expect(cropBox.y).toBeCloseTo(240, 1);
    expect(cropBox.width).toBeCloseTo(300, 1);
    expect(cropBox.height).toBeCloseTo(400, 1);

    expect(mediaBox.width).toBeCloseTo(300, 1);
    expect(mediaBox.height).toBeCloseTo(400, 1);
  });

  it('rotates a page clockwise by 90 degrees', async () => {
    const baseBytes = await createSamplePdf(1);
    const edits: PdfEditMap = {
      0: { rotation: 90, annotations: [] },
    };

    const result = await applyPdfEdits(baseBytes, edits);
    const loaded = await PDFDocument.load(result.bytes!);
    expect(loaded.getPage(0).getRotation().angle).toBe(90);
  });

  it('maps visual crop correctly for 90-degree rotated pages', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.setRotation(degrees(90));

    const mapped = mapVisualCropToPdfBox(
      { x: 0, y: 0, width: 600, height: 800 },
      90,
      { x: 0.1, y: 0.2, width: 0.5, height: 0.4 }
    );
    expect(mapped.x).toBeCloseTo(120, 1);
    expect(mapped.y).toBeCloseTo(80, 1);
    expect(mapped.width).toBeCloseTo(240, 1);
    expect(mapped.height).toBeCloseTo(400, 1);
  });

  it('detects full crop and empty edit maps accurately', () => {
    expect(isFullCrop({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
    expect(isFullCrop({ x: 0.1, y: 0, width: 0.9, height: 1 })).toBe(false);
    expect(hasAnyPdfEdits({})).toBe(false);
    expect(hasAnyPdfEdits({ 0: { annotations: [] } })).toBe(false);
    expect(hasAnyPdfEdits({ 0: { deleted: true, annotations: [] } })).toBe(true);
  });
});
