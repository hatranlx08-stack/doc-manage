import { PDFDocument } from 'pdf-lib';

export type ScanFilterMode = 'enhanced' | 'bw' | 'original';
export type ScanPageSize = 'a4' | 'fit';

export interface Point2D {
  x: number; // normalized 0..1 when stored on ScannedPage, or pixels internally
  y: number;
}

/** 4 corners in clockwise order: Top-Left, Top-Right, Bottom-Right, Bottom-Left */
export type DocumentQuad = [Point2D, Point2D, Point2D, Point2D];

export interface ScannedPage {
  id: string;
  label: string;
  originalDataUrl: string;
  processedDataUrl: string;
  width: number;
  height: number;
  sharpnessScore: number; // 0..100
  isBlurry: boolean;
  detectedAngle: number; // degrees
  manualRotation: number; // 0 | 90 | 180 | 270
  filterMode: ScanFilterMode;
  /** Normalized (0..1) 4 corners of the detected/adjusted paper sheet, or null if full frame */
  cropQuad: DocumentQuad | null;
  autoCropped: boolean;
  selected: boolean;
}

export interface ScanAnalysis {
  sharpnessScore: number;
  laplacianVariance: number;
  isBlurry: boolean;
  detectedAngle: number;
  detectedQuad: DocumentQuad | null;
}

export interface ScanPdfOptions {
  pageSize: ScanPageSize;
  title: string;
}

export interface ScanPdfResult {
  bytes: Uint8Array | null;
  pageCount: number;
  byteSize: number;
}

// Tuned for document photography: clear text pages typically score > 45;
// motion-blurred or out-of-focus captures score < 24.
export const BLUR_SCORE_THRESHOLD = 24;

/**
 * Computes Laplacian variance on a grayscale pixel array (width x height)
 * to measure focus sharpness.
 */
export function computeLaplacianVariance(
  gray: Uint8ClampedArray,
  width: number,
  height: number
): number {
  if (width < 3 || height < 3) return 0;

  const xStart = Math.max(1, Math.floor(width * 0.1));
  const xEnd = Math.min(width - 2, Math.floor(width * 0.9));
  const yStart = Math.max(1, Math.floor(height * 0.1));
  const yEnd = Math.min(height - 2, Math.floor(height * 0.9));

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = yStart; y <= yEnd; y++) {
    const rowOffset = y * width;
    for (let x = xStart; x <= xEnd; x++) {
      const idx = rowOffset + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

export function varianceToSharpnessScore(variance: number): number {
  if (variance <= 0) return 0;
  const score = Math.round(
    Math.min(100, (Math.log1p(variance) / Math.log1p(1200)) * 100)
  );
  return Math.max(0, Math.min(100, score));
}

/**
 * Estimates document skew angle in degrees (-15..+15) using horizontal
 * projection profile variance of vertical/horizontal edge magnitudes.
 */
export function estimateSkewAngle(
  gray: Uint8ClampedArray,
  width: number,
  height: number
): number {
  if (width < 16 || height < 16) return 0;

  const pointsX: number[] = [];
  const pointsY: number[] = [];
  const cx = width / 2;
  const cy = height / 2;

  const step = Math.max(1, Math.floor(Math.min(width, height) / 140));

  for (let y = 2; y < height - 2; y += step) {
    const row = y * width;
    for (let x = 2; x < width - 2; x += step) {
      const idx = row + x;
      const gy = Math.abs(gray[idx + width] - gray[idx - width]);
      const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
      if (gy > 22 && gy >= gx * 0.7) {
        pointsX.push(x - cx);
        pointsY.push(y - cy);
      }
    }
  }

  if (pointsX.length < 40) return 0;

  const scoreAngle = (deg: number): number => {
    const rad = (-deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const bins = new Int32Array(height);

    for (let i = 0; i < pointsX.length; i++) {
      const ry = Math.round(pointsX[i] * sin + pointsY[i] * cos + cy);
      if (ry >= 0 && ry < height) {
        bins[ry]++;
      }
    }

    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < height; i++) {
      const v = bins[i];
      sum += v;
      sumSq += v * v;
    }
    const mean = sum / height;
    return sumSq / height - mean * mean;
  };

  let bestAngle = 0;
  let bestScore = -1;
  for (let deg = -15; deg <= 15; deg += 1) {
    const s = scoreAngle(deg);
    if (s > bestScore) {
      bestScore = s;
      bestAngle = deg;
    }
  }

  const coarseBest = bestAngle;
  for (let deg = coarseBest - 1.25; deg <= coarseBest + 1.25; deg += 0.25) {
    const s = scoreAngle(deg);
    if (s > bestScore) {
      bestScore = s;
      bestAngle = deg;
    }
  }

  if (Math.abs(bestAngle) < 0.6) {
    return 0;
  }

  return Math.round(bestAngle * 10) / 10;
}

function boxBlur3x3(
  gray: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let sum = 0;
      let cnt = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx++) {
          sum += gray[row + xx];
          cnt++;
        }
      }
      out[y * width + x] = Math.round(sum / cnt);
    }
  }
  return out;
}

function computeOtsuThreshold(gray: Uint8ClampedArray): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) {
    hist[gray[i]]++;
  }

  const total = gray.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) {
    sumAll += i * hist[i];
  }

  let sumB = 0;
  let weightB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;

    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sumAll - sumB) / weightF;
    const diff = meanB - meanF;
    const betweenVar = weightB * weightF * diff * diff;

    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }

  return threshold;
}

function quadArea(q: DocumentQuad): number {
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Automatically detects the 4 corners of a paper document (A4 or any rectangular
 * page) against a darker desk/background, returning normalized 0..1 coordinates
 * in [TL, TR, BR, BL] order, or null if the paper already fills the frame or has
 * no distinguishable border.
 */
export function detectDocumentQuad(
  gray: Uint8ClampedArray,
  width: number,
  height: number
): DocumentQuad | null {
  if (width < 24 || height < 24) return null;

  const smooth = boxBlur3x3(gray, width, height);
  const otsu = computeOtsuThreshold(smooth);
  const total = width * height;

  // Slightly bias threshold downward so gentle shadows near paper edges stay included
  const threshold = Math.max(25, Math.min(235, otsu - 6));

  // Flood-fill exterior dark background starting from all 4 image borders.
  // Any dark text printed INSIDE the white paper is isolated from the border,
  // so it naturally stays inside the foreground paper mask!
  const exterior = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const tryEnqueueBg = (idx: number) => {
    if (exterior[idx] === 0 && smooth[idx] < threshold) {
      exterior[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueueBg(x);
    tryEnqueueBg((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    tryEnqueueBg(y * width);
    tryEnqueueBg(y * width + (width - 1));
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) tryEnqueueBg(idx - 1);
    if (x + 1 < width) tryEnqueueBg(idx + 1);
    if (y > 0) tryEnqueueBg(idx - width);
    if (y + 1 < height) tryEnqueueBg(idx + width);
  }

  // If almost no exterior background was found (< 3% of frame), the paper already fills the frame
  if (qTail < total * 0.03) {
    return null;
  }

  // Find the largest connected component among non-exterior pixels (the paper sheet)
  const visited = new Uint8Array(total);
  let bestCount = 0;
  let bestPixels: Int32Array | null = null;
  const compQueue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (exterior[i] === 1 || visited[i] === 1) continue;

    let cHead = 0;
    let cTail = 0;
    visited[i] = 1;
    compQueue[cTail++] = i;

    while (cHead < cTail) {
      const idx = compQueue[cHead++];
      const x = idx % width;
      const y = (idx - x) / width;

      if (x > 0 && exterior[idx - 1] === 0 && visited[idx - 1] === 0) {
        visited[idx - 1] = 1;
        compQueue[cTail++] = idx - 1;
      }
      if (x + 1 < width && exterior[idx + 1] === 0 && visited[idx + 1] === 0) {
        visited[idx + 1] = 1;
        compQueue[cTail++] = idx + 1;
      }
      if (y > 0 && exterior[idx - width] === 0 && visited[idx - width] === 0) {
        visited[idx - width] = 1;
        compQueue[cTail++] = idx - width;
      }
      if (y + 1 < height && exterior[idx + width] === 0 && visited[idx + width] === 0) {
        visited[idx + width] = 1;
        compQueue[cTail++] = idx + width;
      }
    }

    if (cTail > bestCount) {
      bestCount = cTail;
      bestPixels = compQueue.slice(0, cTail);
    }
  }

  if (!bestPixels) return null;

  const areaRatio = bestCount / total;
  if (areaRatio < 0.12 || areaRatio > 0.96) {
    return null;
  }

  // Verify real luminance contrast between paper and exterior desk
  let fgSum = 0;
  for (let i = 0; i < bestPixels.length; i++) {
    fgSum += smooth[bestPixels[i]];
  }
  let bgSum = 0;
  for (let i = 0; i < qTail; i++) {
    bgSum += smooth[queue[i]];
  }
  const fgMean = fgSum / bestPixels.length;
  const bgMean = bgSum / qTail;
  if (fgMean - bgMean < 16) {
    return null;
  }

  // Locate the 4 extreme corners of the paper component using diagonal projections
  let tl: Point2D = { x: width, y: height };
  let tr: Point2D = { x: 0, y: height };
  let br: Point2D = { x: 0, y: 0 };
  let bl: Point2D = { x: width, y: 0 };

  let minSum = Infinity;
  let maxSum = -Infinity;
  let maxDiff = -Infinity; // x - y
  let minDiff = Infinity; // x - y

  for (let i = 0; i < bestPixels.length; i++) {
    const idx = bestPixels[i];
    const x = idx % width;
    const y = (idx - x) / width;

    const sum = x + y;
    const diff = x - y;

    if (sum < minSum) {
      minSum = sum;
      tl = { x, y };
    }
    if (sum > maxSum) {
      maxSum = sum;
      br = { x, y };
    }
    if (diff > maxDiff) {
      maxDiff = diff;
      tr = { x, y };
    }
    if (diff < minDiff) {
      minDiff = diff;
      bl = { x, y };
    }
  }

  // Normalize to 0..1 and apply a tiny 0.4% inward inset so dark desk edges don't bleed in
  const rawQuad: DocumentQuad = [
    { x: tl.x / (width - 1), y: tl.y / (height - 1) },
    { x: tr.x / (width - 1), y: tr.y / (height - 1) },
    { x: br.x / (width - 1), y: br.y / (height - 1) },
    { x: bl.x / (width - 1), y: bl.y / (height - 1) },
  ];

  // Validate quad geometry
  const normArea = quadArea(rawQuad);
  if (normArea < 0.12 || normArea > 0.96) {
    return null;
  }

  const minEdge = Math.min(
    dist2D(rawQuad[0], rawQuad[1]),
    dist2D(rawQuad[1], rawQuad[2]),
    dist2D(rawQuad[2], rawQuad[3]),
    dist2D(rawQuad[3], rawQuad[0])
  );
  if (minEdge < 0.15) {
    return null;
  }

  const cx = (rawQuad[0].x + rawQuad[1].x + rawQuad[2].x + rawQuad[3].x) / 4;
  const cy = (rawQuad[0].y + rawQuad[1].y + rawQuad[2].y + rawQuad[3].y) / 4;
  const inset = 0.004;

  const insetPoint = (p: Point2D): Point2D => ({
    x: Math.max(0, Math.min(1, p.x + (cx - p.x) * inset)),
    y: Math.max(0, Math.min(1, p.y + (cy - p.y) * inset)),
  });

  return [
    insetPoint(rawQuad[0]),
    insetPoint(rawQuad[1]),
    insetPoint(rawQuad[2]),
    insetPoint(rawQuad[3]),
  ];
}

/**
 * Solves 3x3 homography matrix H (returned as 9-element array) mapping
 * source 4 points (e.g. destination rectangle) to target 4 points (source quad).
 */
export function solveHomography(
  src: DocumentQuad,
  dst: DocumentQuad
): number[] | null {
  // Build 8x9 augmented matrix A * h = b
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < 8; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < 8; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;

    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }

    const pivot = A[col][col];
    for (let c = col; c < 9; c++) {
      A[col][c] /= pivot;
    }

    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (factor === 0) continue;
      for (let c = col; c < 9; c++) {
        A[r][c] -= factor * A[col][c];
      }
    }
  }

  return [
    A[0][8],
    A[1][8],
    A[2][8],
    A[3][8],
    A[4][8],
    A[5][8],
    A[6][8],
    A[7][8],
    1,
  ];
}

function warpQuadToCanvas(
  srcCanvas: HTMLCanvasElement,
  normQuad: DocumentQuad,
  maxDim: number
): HTMLCanvasElement | null {
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return null;

  const quadPx: DocumentQuad = [
    { x: normQuad[0].x * (sw - 1), y: normQuad[0].y * (sh - 1) },
    { x: normQuad[1].x * (sw - 1), y: normQuad[1].y * (sh - 1) },
    { x: normQuad[2].x * (sw - 1), y: normQuad[2].y * (sh - 1) },
    { x: normQuad[3].x * (sw - 1), y: normQuad[3].y * (sh - 1) },
  ];

  const rawOutW = Math.max(dist2D(quadPx[0], quadPx[1]), dist2D(quadPx[3], quadPx[2]));
  const rawOutH = Math.max(dist2D(quadPx[0], quadPx[3]), dist2D(quadPx[1], quadPx[2]));
  if (rawOutW < 32 || rawOutH < 32) return null;

  const scale = Math.min(1, maxDim / Math.max(rawOutW, rawOutH));
  const outW = Math.max(32, Math.round(rawOutW * scale));
  const outH = Math.max(32, Math.round(rawOutH * scale));

  const dstRect: DocumentQuad = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const H = solveHomography(dstRect, quadPx);
  if (!H) return null;

  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return null;

  const outImg = outCtx.createImageData(outW, outH);
  const dstData = outImg.data;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;

  for (let y = 0; y < outH; y++) {
    const rowBase = y * outW * 4;
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + h8;
      if (Math.abs(denom) < 1e-8) continue;

      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;

      const outIdx = rowBase + x * 4;

      if (sx < 0 || sy < 0 || sx >= sw - 1 || sy >= sh - 1) {
        dstData[outIdx] = 255;
        dstData[outIdx + 1] = 255;
        dstData[outIdx + 2] = 255;
        dstData[outIdx + 3] = 255;
        continue;
      }

      // Bilinear interpolation for smooth, crisp text
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const invFx = 1 - fx;
      const invFy = 1 - fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;

      const w00 = invFx * invFy;
      const w10 = fx * invFy;
      const w01 = invFx * fy;
      const w11 = fx * fy;

      dstData[outIdx] = Math.round(
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11
      );
      dstData[outIdx + 1] = Math.round(
        srcData[i00 + 1] * w00 +
          srcData[i10 + 1] * w10 +
          srcData[i01 + 1] * w01 +
          srcData[i11 + 1] * w11
      );
      dstData[outIdx + 2] = Math.round(
        srcData[i00 + 2] * w00 +
          srcData[i10 + 2] * w10 +
          srcData[i01 + 2] * w01 +
          srcData[i11 + 2] * w11
      );
      dstData[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function rgbaToGrayscale(data: Uint8ClampedArray): Uint8ClampedArray {
  const len = data.length / 4;
  const gray = new Uint8ClampedArray(len);
  for (let i = 0, j = 0; i < len; i++, j += 4) {
    gray[i] = Math.round(0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]);
  }
  return gray;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải hình ảnh đã chụp.'));
    img.src = src;
  });
}

export function analyzeCanvas(sourceCanvas: HTMLCanvasElement): ScanAnalysis {
  const maxWorkW = 420;
  const scale = Math.min(1, maxWorkW / Math.max(sourceCanvas.width, sourceCanvas.height));
  const workW = Math.max(32, Math.round(sourceCanvas.width * scale));
  const workH = Math.max(32, Math.round(sourceCanvas.height * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      sharpnessScore: 50,
      laplacianVariance: 200,
      isBlurry: false,
      detectedAngle: 0,
      detectedQuad: null,
    };
  }

  ctx.drawImage(sourceCanvas, 0, 0, workW, workH);
  const imageData = ctx.getImageData(0, 0, workW, workH);
  const gray = rgbaToGrayscale(imageData.data);

  const laplacianVariance = computeLaplacianVariance(gray, workW, workH);
  const sharpnessScore = varianceToSharpnessScore(laplacianVariance);
  const isBlurry = sharpnessScore < BLUR_SCORE_THRESHOLD;
  const detectedAngle = estimateSkewAngle(gray, workW, workH);
  const detectedQuad = detectDocumentQuad(gray, workW, workH);

  return {
    sharpnessScore,
    laplacianVariance,
    isBlurry,
    detectedAngle,
    detectedQuad,
  };
}

function applyDocumentFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: ScanFilterMode
): void {
  if (mode === 'original') return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  if (mode === 'enhanced') {
    const contrast = 1.24;
    const brightness = 10;
    for (let i = 0; i < d.length; i += 4) {
      let r = (d[i] - 128) * contrast + 128 + brightness;
      let g = (d[i + 1] - 128) * contrast + 128 + brightness;
      let b = (d[i + 2] - 128) * contrast + 128 + brightness;

      if (r > 220 && g > 220 && b > 220) {
        r = Math.min(255, r + 18);
        g = Math.min(255, g + 18);
        b = Math.min(255, b + 18);
      }

      d[i] = Math.max(0, Math.min(255, r));
      d[i + 1] = Math.max(0, Math.min(255, g));
      d[i + 2] = Math.max(0, Math.min(255, b));
    }
  } else if (mode === 'bw') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let val = (lum - 135) * 1.9 + 145;
      if (val > 215) val = 255;
      if (val < 35) val = 15;
      const clamped = Math.max(0, Math.min(255, Math.round(val)));
      d[i] = clamped;
      d[i + 1] = clamped;
      d[i + 2] = clamped;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Renders a processed scan image:
 * - If cropQuad is provided, warps ONLY the interior of the paper sheet into a flat rectangle (removing all background outside the paper).
 * - Otherwise applies optional projection-profile auto-deskew.
 * - Then applies manual 90° rotation and document enhancement filter.
 */
export async function renderProcessedScan(
  originalDataUrl: string,
  options: {
    deskewAngle: number;
    autoDeskew: boolean;
    manualRotation: number;
    filterMode: ScanFilterMode;
    cropQuad?: DocumentQuad | null;
  }
): Promise<{ dataUrl: string; width: number; height: number; cropped: boolean }> {
  const img = await loadImageElement(originalDataUrl);
  const maxDim = 1800;

  let workingCanvas: HTMLCanvasElement | null = null;
  let cropped = false;

  // Step 1: Perspective warp to extract ONLY the paper page if a quad is available
  if (options.cropQuad) {
    const srcScale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = Math.max(32, Math.round(img.width * srcScale));
    srcCanvas.height = Math.max(32, Math.round(img.height * srcScale));
    const srcCtx = srcCanvas.getContext('2d');
    if (srcCtx) {
      srcCtx.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
      const warped = warpQuadToCanvas(srcCanvas, options.cropQuad, maxDim);
      if (warped) {
        workingCanvas = warped;
        cropped = true;
      }
    }
  }

  // Fallback if no quad crop: draw full image capped at maxDim
  const baseW = workingCanvas
    ? workingCanvas.width
    : Math.max(1, Math.round(img.width * Math.min(1, maxDim / Math.max(img.width, img.height))));
  const baseH = workingCanvas
    ? workingCanvas.height
    : Math.max(1, Math.round(img.height * Math.min(1, maxDim / Math.max(img.width, img.height))));

  const effectiveManual = ((options.manualRotation % 360) + 360) % 360;
  const isQuarterTurn = effectiveManual === 90 || effectiveManual === 270;
  const outW = isQuarterTurn ? baseH : baseW;
  const outH = isQuarterTurn ? baseW : baseH;

  // Perspective warp already straightens the paper; only apply deskew angle if not quad-warped
  const deskewDeg = !cropped && options.autoDeskew ? -options.deskewAngle : 0;
  const totalRad = ((effectiveManual + deskewDeg) * Math.PI) / 180;

  const deskewRad = Math.abs((deskewDeg * Math.PI) / 180);
  const zoomFactor =
    deskewRad > 0.005 ? 1 + Math.min(0.14, Math.sin(deskewRad) * 0.9) : 1;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { dataUrl: originalDataUrl, width: baseW, height: baseH, cropped };
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(totalRad);
  ctx.scale(zoomFactor, zoomFactor);
  ctx.drawImage(workingCanvas ?? img, -baseW / 2, -baseH / 2, baseW, baseH);
  ctx.restore();

  applyDocumentFilter(ctx, outW, outH, options.filterMode);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return { dataUrl, width: outW, height: outH, cropped };
}

export async function captureAndAnalyzeDataUrl(
  originalDataUrl: string,
  options: {
    autoDeskew: boolean;
    autoCropPaper: boolean;
    filterMode: ScanFilterMode;
  }
): Promise<{
  analysis: ScanAnalysis;
  processedDataUrl: string;
  width: number;
  height: number;
  cropQuad: DocumentQuad | null;
  autoCropped: boolean;
}> {
  const img = await loadImageElement(originalDataUrl);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.width;
  srcCanvas.height = img.height;
  const ctx = srcCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0);
  }

  const analysis = analyzeCanvas(srcCanvas);
  const cropQuad = options.autoCropPaper ? analysis.detectedQuad : null;

  const rendered = await renderProcessedScan(originalDataUrl, {
    deskewAngle: analysis.detectedAngle,
    autoDeskew: options.autoDeskew,
    manualRotation: 0,
    filterMode: options.filterMode,
    cropQuad,
  });

  return {
    analysis,
    processedDataUrl: rendered.dataUrl,
    width: rendered.width,
    height: rendered.height,
    cropQuad,
    autoCropped: rendered.cropped,
  };
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const A4_MARGIN = 18;

export async function buildPdfFromScans(
  pages: ScannedPage[],
  options: ScanPdfOptions
): Promise<ScanPdfResult> {
  const activePages = pages.filter((p) => p.selected);
  if (activePages.length === 0) {
    return { bytes: null, pageCount: 0, byteSize: 0 };
  }

  const pdfDoc = await PDFDocument.create();
  if (options.title.trim()) {
    pdfDoc.setTitle(options.title.trim());
  }

  for (const scan of activePages) {
    const imgBytes = dataUrlToUint8Array(scan.processedDataUrl);
    const isPng = scan.processedDataUrl.startsWith('data:image/png');
    const embedded = isPng
      ? await pdfDoc.embedPng(imgBytes)
      : await pdfDoc.embedJpg(imgBytes);

    const imgW = embedded.width;
    const imgH = embedded.height;

    if (options.pageSize === 'fit') {
      const page = pdfDoc.addPage([imgW, imgH]);
      page.drawImage(embedded, { x: 0, y: 0, width: imgW, height: imgH });
    } else {
      const isLandscape = imgW > imgH;
      const pageW = isLandscape ? A4_HEIGHT : A4_WIDTH;
      const pageH = isLandscape ? A4_WIDTH : A4_HEIGHT;
      const page = pdfDoc.addPage([pageW, pageH]);

      const availW = pageW - A4_MARGIN * 2;
      const availH = pageH - A4_MARGIN * 2;
      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    }
  }

  const bytes = await pdfDoc.save();
  return {
    bytes,
    pageCount: activePages.length,
    byteSize: bytes.byteLength,
  };
}
