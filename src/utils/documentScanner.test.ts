import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  BLUR_SCORE_THRESHOLD,
  buildPdfFromScans,
  computeLaplacianVariance,
  detectDocumentQuad,
  estimateSkewAngle,
  solveHomography,
  varianceToSharpnessScore,
} from './documentScanner';
import type { DocumentQuad, ScannedPage } from './documentScanner';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

describe('documentScanner', () => {
  it('distinguishes sharp text-like patterns from blurry smooth images', () => {
    const w = 100;
    const h = 100;

    const blurry = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        blurry[y * w + x] = 180 + Math.round(Math.sin(x / 10) * 3);
      }
    }
    const blurryVar = computeLaplacianVariance(blurry, w, h);
    const blurryScore = varianceToSharpnessScore(blurryVar);
    expect(blurryScore).toBeLessThan(BLUR_SCORE_THRESHOLD);

    const sharp = new Uint8ClampedArray(w * h).fill(245);
    for (let y = 15; y < 85; y += 8) {
      for (let x = 15; x < 85; x++) {
        if (x % 3 !== 0) {
          sharp[y * w + x] = 20;
          sharp[(y + 1) * w + x] = 20;
        }
      }
    }
    const sharpVar = computeLaplacianVariance(sharp, w, h);
    const sharpScore = varianceToSharpnessScore(sharpVar);
    expect(sharpScore).toBeGreaterThan(BLUR_SCORE_THRESHOLD);
  });

  it('estimates skew angle for tilted horizontal lines', () => {
    const w = 160;
    const h = 160;
    const gray = new Uint8ClampedArray(w * h).fill(250);
    const trueTiltDeg = 6;
    const tan = Math.tan((trueTiltDeg * Math.PI) / 180);

    for (let lineY = 30; lineY <= 130; lineY += 16) {
      for (let x = 20; x < 140; x++) {
        const y = Math.round(lineY + (x - w / 2) * tan);
        if (y >= 2 && y < h - 2) {
          gray[y * w + x] = 15;
          gray[(y + 1) * w + x] = 15;
        }
      }
    }

    const estimated = estimateSkewAngle(gray, w, h);
    expect(Math.abs(estimated - trueTiltDeg)).toBeLessThanOrEqual(1.25);
  });

  it('detects paper boundaries on a darker desk and excludes outer background', () => {
    const w = 200;
    const h = 240;
    // Dark desk background (luminance 45)
    const gray = new Uint8ClampedArray(w * h).fill(45);

    // Bright A4-like paper sheet from x=[40..160], y=[30..210] with dark text lines inside
    for (let y = 30; y <= 210; y++) {
      for (let x = 40; x <= 160; x++) {
        gray[y * w + x] = 240;
      }
    }
    // Dark text inside the paper must NOT break paper detection
    for (let y = 60; y <= 180; y += 15) {
      for (let x = 55; x <= 145; x++) {
        gray[y * w + x] = 25;
      }
    }

    const quad = detectDocumentQuad(gray, w, h);
    expect(quad).not.toBeNull();

    // Expected normalized bounds: x in [0.20, 0.80], y in [0.125, 0.875]
    expect(quad![0].x).toBeGreaterThan(0.17);
    expect(quad![0].x).toBeLessThan(0.24);
    expect(quad![0].y).toBeGreaterThan(0.10);
    expect(quad![0].y).toBeLessThan(0.16);
    expect(quad![2].x).toBeGreaterThan(0.76);
    expect(quad![2].x).toBeLessThan(0.83);
    expect(quad![2].y).toBeGreaterThan(0.84);
    expect(quad![2].y).toBeLessThan(0.90);
  });

  it('solves 3x3 homography mapping rectangle corners accurately to a perspective quad', () => {
    const rect: DocumentQuad = [
      { x: 0, y: 0 },
      { x: 500, y: 0 },
      { x: 500, y: 700 },
      { x: 0, y: 700 },
    ];
    const quad: DocumentQuad = [
      { x: 120, y: 80 },
      { x: 460, y: 95 },
      { x: 510, y: 660 },
      { x: 75, y: 640 },
    ];

    const H = solveHomography(rect, quad);
    expect(H).not.toBeNull();
    const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H!;

    for (let i = 0; i < 4; i++) {
      const { x, y } = rect[i];
      const w = h6 * x + h7 * y + h8;
      const u = (h0 * x + h1 * y + h2) / w;
      const v = (h3 * x + h4 * y + h5) / w;
      expect(u).toBeCloseTo(quad[i].x, 4);
      expect(v).toBeCloseTo(quad[i].y, 4);
    }
  });

  it('builds a multi-page PDF in the exact user-selected order', async () => {
    const makePage = (id: string, label: string, selected = true): ScannedPage => ({
      id,
      label,
      originalDataUrl: TINY_PNG_DATA_URL,
      processedDataUrl: TINY_PNG_DATA_URL,
      width: 800,
      height: 1100,
      sharpnessScore: 80,
      isBlurry: false,
      detectedAngle: 0,
      manualRotation: 0,
      filterMode: 'enhanced',
      cropQuad: null,
      autoCropped: false,
      selected,
    });

    const pages = [
      makePage('1', 'Trang 1', true),
      makePage('2', 'Trang 2', false),
      makePage('3', 'Trang 3', true),
    ];

    const res = await buildPdfFromScans(pages, {
      pageSize: 'a4',
      title: 'Tài liệu scan',
    });

    expect(res.pageCount).toBe(2);
    expect(res.bytes).not.toBeNull();

    const pdf = await PDFDocument.load(res.bytes!);
    expect(pdf.getPageCount()).toBe(2);
  });
});
