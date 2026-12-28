import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface PdfPageRenderOutput {
  pageIndex: number;
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Render a single 0-based page from a PDF byte array to a PNG data URL.
 */
export async function renderPdfPageToDataUrl(
  pdfBytes: Uint8Array,
  pageIndex: number,
  targetWidth = 360
): Promise<PdfPageRenderOutput> {
  const dataCopy = new Uint8Array(pdfBytes.byteLength);
  dataCopy.set(pdfBytes);

  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
  const pdfDoc = await loadingTask.promise;

  try {
    const page = await pdfDoc.getPage(pageIndex + 1);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.max(0.25, Math.min(3, targetWidth / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Không thể khởi tạo canvas để hiển thị trang PDF.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    page.cleanup();

    return {
      pageIndex,
      dataUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Render all pages of a PDF byte array to thumbnail PNG data URLs.
 */
export async function renderPdfThumbnails(
  pdfBytes: Uint8Array,
  targetWidth = 320,
  signal?: { cancelled: boolean }
): Promise<PdfPageRenderOutput[]> {
  const dataCopy = new Uint8Array(pdfBytes.byteLength);
  dataCopy.set(pdfBytes);

  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
  const pdfDoc = await loadingTask.promise;
  const results: PdfPageRenderOutput[] = [];

  try {
    const numPages = pdfDoc.numPages;
    for (let i = 0; i < numPages; i++) {
      if (signal?.cancelled) break;
      const page = await pdfDoc.getPage(i + 1);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.max(0.2, Math.min(2.5, targetWidth / Math.max(1, baseViewport.width)));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }).promise;

        results.push({
          pageIndex: i,
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
        });
      }
      page.cleanup();
    }
    return results;
  } finally {
    await loadingTask.destroy();
  }
}
