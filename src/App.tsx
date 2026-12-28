import { useEffect, useMemo, useState } from 'react';
import { Download, Layers } from 'lucide-react';
import { DropZone } from './components/DropZone';
import { FileQueue } from './components/FileQueue';
import { FormatTabs } from './components/FormatTabs';
import { MergeConfigPanel } from './components/MergeConfigPanel';
import {
  ExcelConfigPanel,
  HtmlConfigPanel,
  PdfConfigPanel,
  WordConfigPanel,
} from './components/FormatConfigPanel';
import { XmlPreviewPanel } from './components/XmlPreviewPanel';
import {
  ExcelPreviewPanel,
  HtmlPreviewPanel,
  PdfPreviewPanel,
  WordPreviewPanel,
} from './components/FormatPreviewPanel';
import { ScanWorkspace } from './components/ScanWorkspace';
import { PwaInstallButton, PwaStatusToast } from './components/PwaControls';
import { FORMAT_DEFINITIONS } from './types/merger';
import type {
  ExcelFileItem,
  ExcelMergeOptions,
  ExcelMergeResult,
  FileFormat,
  HtmlFileItem,
  HtmlMergeOptions,
  PdfFileItem,
  PdfMergeOptions,
  PdfMergeResult,
  QueueItemDisplay,
  WordFileItem,
  WordMergeOptions,
  WordMergeResult,
} from './types/merger';
import type { MergeOptions, XmlFileItem } from './types/xml';
import {
  formatBytes,
  formatVnd,
  inspectXmlFile,
  isValidXmlTagName,
  mergeXmlFiles,
  naturalCollator,
  suggestRootTag,
} from './utils/xmlMerger';
import { inspectHtmlFile, mergeHtmlFiles } from './utils/htmlMerger';
import { inspectWordFile, mergeWordFiles } from './utils/wordMerger';
import { inspectExcelFile, mergeExcelFiles } from './utils/excelMerger';
import { inspectPdfFile, mergePdfFiles } from './utils/pdfMerger';
import { applyPdfEdits } from './utils/pdfEditor';
import type { PdfCropRect, PdfEditMap, PdfPageAnnotation } from './types/pdfEdit';
import { buildPdfFromScans } from './utils/documentScanner';
import type {
  ScanPageSize,
  ScanPdfResult,
  ScannedPage,
} from './utils/documentScanner';

const INITIAL_XML_OPTIONS: MergeOptions = {
  mode: 'wrap-roots',
  rootTagName: 'MergedXML',
  includeDeclaration: true,
  formatMode: 'pretty',
  indentSize: 2,
  includeSourceComment: false,
};

const INITIAL_HTML_OPTIONS: HtmlMergeOptions = {
  mode: 'full-document',
  documentTitle: 'Merged HTML',
  preserveStyles: true,
  addDivider: true,
  includeSourceComment: false,
};

const INITIAL_WORD_OPTIONS: WordMergeOptions = {
  insertPageBreak: true,
  addFileHeading: false,
};

const INITIAL_EXCEL_OPTIONS: ExcelMergeOptions = {
  mode: 'keep-sheets',
  prefixSheetWithFileName: false,
  combinedSheetName: 'Merged',
  skipRepeatedHeaders: true,
  addSourceColumn: false,
};

const INITIAL_PDF_OPTIONS: PdfMergeOptions = {
  title: '',
};

const EMPTY_WORD_RESULT: WordMergeResult = {
  bytes: null,
  mergedCount: 0,
  skippedCount: 0,
  totalParagraphs: 0,
  totalTables: 0,
  byteSize: 0,
  previewSections: [],
  warnings: [],
};

const EMPTY_EXCEL_RESULT: ExcelMergeResult = {
  bytes: null,
  mergedCount: 0,
  skippedCount: 0,
  sheetCount: 0,
  totalRows: 0,
  byteSize: 0,
  previewSheets: [],
  warnings: [],
};

const EMPTY_PDF_RESULT: PdfMergeResult = {
  bytes: null,
  mergedCount: 0,
  skippedCount: 0,
  totalPages: 0,
  byteSize: 0,
  warnings: [],
};

const EMPTY_SCAN_PDF_RESULT: ScanPdfResult = {
  bytes: null,
  pageCount: 0,
  byteSize: 0,
};

function makeFileId(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
}

function triggerDownload(data: BlobPart, fileName: string, mime: string, ext: string): void {
  const rawName = fileName.trim() || `merged${ext}`;
  const finalName = rawName.toLowerCase().endsWith(ext)
    ? rawName
    : `${rawName}${ext}`;

  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function toSafeBlobPart(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export default function App() {
  const [activeFormat, setActiveFormat] = useState<FileFormat>('pdf');
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  // Per-format file queues
  const [xmlFiles, setXmlFiles] = useState<XmlFileItem[]>([]);
  const [htmlFiles, setHtmlFiles] = useState<HtmlFileItem[]>([]);
  const [wordFiles, setWordFiles] = useState<WordFileItem[]>([]);
  const [excelFiles, setExcelFiles] = useState<ExcelFileItem[]>([]);
  const [pdfFiles, setPdfFiles] = useState<PdfFileItem[]>([]);
  const [scannedPages, setScannedPages] = useState<ScannedPage[]>([]);
  const [scanPageSize, setScanPageSize] = useState<ScanPageSize>('a4');

  // Per-format sort direction
  const [sortAscMap, setSortAscMap] = useState<Record<FileFormat, boolean>>({
    xml: true,
    html: true,
    word: true,
    excel: true,
    pdf: true,
    scan: true,
  });

  // Per-format output file names
  const [outputNames, setOutputNames] = useState<Record<FileFormat, string>>({
    xml: 'merged.xml',
    html: 'merged.html',
    word: 'merged.docx',
    excel: 'merged.xlsx',
    pdf: 'merged.pdf',
    scan: 'scan.pdf',
  });

  // Per-format merge options
  const [xmlOptions, setXmlOptions] = useState<MergeOptions>(INITIAL_XML_OPTIONS);
  const [hasEditedRootTag, setHasEditedRootTag] = useState(false);
  const [htmlOptions, setHtmlOptions] = useState<HtmlMergeOptions>(INITIAL_HTML_OPTIONS);
  const [wordOptions, setWordOptions] = useState<WordMergeOptions>(INITIAL_WORD_OPTIONS);
  const [excelOptions, setExcelOptions] = useState<ExcelMergeOptions>(INITIAL_EXCEL_OPTIONS);
  const [pdfOptions, setPdfOptions] = useState<PdfMergeOptions>(INITIAL_PDF_OPTIONS);

  // Async merge results for Word, Excel & PDF
  const [wordResult, setWordResult] = useState<WordMergeResult>(EMPTY_WORD_RESULT);
  const [isMergingWord, setIsMergingWord] = useState(false);

  const [excelResult, setExcelResult] = useState<ExcelMergeResult>(EMPTY_EXCEL_RESULT);
  const [isMergingExcel, setIsMergingExcel] = useState(false);

  const [basePdfResult, setBasePdfResult] = useState<PdfMergeResult>(EMPTY_PDF_RESULT);
  const [pdfEdits, setPdfEdits] = useState<PdfEditMap>({});
  const [keptPdfPageIndices, setKeptPdfPageIndices] = useState<number[]>([]);
  const [pdfResult, setPdfResult] = useState<PdfMergeResult>(EMPTY_PDF_RESULT);
  const [isMergingPdf, setIsMergingPdf] = useState(false);

  const [scanPdfResult, setScanPdfResult] = useState<ScanPdfResult>(EMPTY_SCAN_PDF_RESULT);
  const [isBuildingScanPdf, setIsBuildingScanPdf] = useState(false);

  // XML merge (sync)
  const suggestedRootTag = useMemo(
    () => suggestRootTag(xmlFiles, xmlOptions.mode),
    [xmlFiles, xmlOptions.mode]
  );

  const effectiveXmlOptions: MergeOptions = useMemo(
    () => ({
      ...xmlOptions,
      rootTagName: hasEditedRootTag ? xmlOptions.rootTagName : suggestedRootTag,
    }),
    [xmlOptions, hasEditedRootTag, suggestedRootTag]
  );

  const xmlResult = useMemo(
    () => mergeXmlFiles(xmlFiles, effectiveXmlOptions),
    [xmlFiles, effectiveXmlOptions]
  );

  // HTML merge (sync)
  const htmlResult = useMemo(
    () => mergeHtmlFiles(htmlFiles, htmlOptions),
    [htmlFiles, htmlOptions]
  );

  // Excel merge (async — preserves cell styles, merges, widths & heights via ExcelJS)
  useEffect(() => {
    let cancelled = false;
    const hasSelected = excelFiles.some((f) => f.selected);
    if (!hasSelected) {
      setExcelResult(EMPTY_EXCEL_RESULT);
      setIsMergingExcel(false);
      return;
    }

    setIsMergingExcel(true);
    mergeExcelFiles(excelFiles, excelOptions)
      .then((res) => {
        if (!cancelled) {
          setExcelResult(res);
          setIsMergingExcel(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setExcelResult({
            ...EMPTY_EXCEL_RESULT,
            warnings: [
              err instanceof Error ? err.message : 'Lỗi không xác định khi gộp tệp Excel.',
            ],
          });
          setIsMergingExcel(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [excelFiles, excelOptions]);

  // Word merge (async)
  useEffect(() => {
    let cancelled = false;
    const hasSelected = wordFiles.some((f) => f.selected);
    if (!hasSelected) {
      setWordResult(EMPTY_WORD_RESULT);
      setIsMergingWord(false);
      return;
    }

    setIsMergingWord(true);
    mergeWordFiles(wordFiles, wordOptions)
      .then((res) => {
        if (!cancelled) {
          setWordResult(res);
          setIsMergingWord(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWordResult({
            ...EMPTY_WORD_RESULT,
            warnings: [
              err instanceof Error ? err.message : 'Lỗi không xác định khi gộp tệp Word.',
            ],
          });
          setIsMergingWord(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [wordFiles, wordOptions]);

  // PDF merge (async) — base merged PDF
  useEffect(() => {
    let cancelled = false;
    const hasSelected = pdfFiles.some((f) => f.selected);
    setPdfEdits({});
    if (!hasSelected) {
      setBasePdfResult(EMPTY_PDF_RESULT);
      setPdfResult(EMPTY_PDF_RESULT);
      setKeptPdfPageIndices([]);
      setIsMergingPdf(false);
      return;
    }

    setIsMergingPdf(true);
    mergePdfFiles(pdfFiles, pdfOptions)
      .then((res) => {
        if (!cancelled) {
          setBasePdfResult(res);
          setIsMergingPdf(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const fallback: PdfMergeResult = {
            ...EMPTY_PDF_RESULT,
            warnings: [
              err instanceof Error ? err.message : 'Lỗi không xác định khi gộp tệp PDF.',
            ],
          };
          setBasePdfResult(fallback);
          setPdfResult(fallback);
          setKeptPdfPageIndices([]);
          setIsMergingPdf(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfFiles, pdfOptions]);

  // Apply PDF page deletions, crops, rotations, and content edits
  useEffect(() => {
    let cancelled = false;
    if (!basePdfResult.bytes) {
      setPdfResult(basePdfResult);
      setKeptPdfPageIndices([]);
      return;
    }

    setIsMergingPdf(true);
    applyPdfEdits(basePdfResult.bytes, pdfEdits)
      .then((edited) => {
        if (!cancelled) {
          setPdfResult({
            ...basePdfResult,
            bytes: edited.bytes,
            totalPages: edited.totalPages,
            byteSize: edited.byteSize,
          });
          setKeptPdfPageIndices(edited.keptBasePageIndices);
          setIsMergingPdf(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPdfResult({
            ...basePdfResult,
            warnings: [
              ...basePdfResult.warnings,
              err instanceof Error ? err.message : 'Lỗi khi áp dụng chỉnh sửa PDF.',
            ],
          });
          setIsMergingPdf(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [basePdfResult, pdfEdits]);

  const handleDeletePdfPage = (basePageIndex: number) => {
    if (keptPdfPageIndices.length <= 1) return;
    setPdfEdits((prev) => ({
      ...prev,
      [basePageIndex]: {
        annotations: prev[basePageIndex]?.annotations ?? [],
        crop: prev[basePageIndex]?.crop ?? null,
        rotation: prev[basePageIndex]?.rotation ?? 0,
        deleted: true,
      },
    }));
  };

  const handleRotatePdfPage = (basePageIndex: number) => {
    setPdfEdits((prev) => {
      const current = prev[basePageIndex];
      const nextRotation = ((current?.rotation ?? 0) + 90) % 360;
      return {
        ...prev,
        [basePageIndex]: {
          annotations: current?.annotations ?? [],
          crop: current?.crop ?? null,
          deleted: current?.deleted ?? false,
          rotation: nextRotation,
        },
      };
    });
  };

  const handleSavePdfPageEdit = (
    basePageIndex: number,
    patch: { crop: PdfCropRect | null; annotations: PdfPageAnnotation[] }
  ) => {
    setPdfEdits((prev) => {
      const current = prev[basePageIndex];
      return {
        ...prev,
        [basePageIndex]: {
          deleted: current?.deleted ?? false,
          rotation: current?.rotation ?? 0,
          crop: patch.crop,
          annotations: patch.annotations,
        },
      };
    });
  };

  const handleRestoreDeletedPdfPages = () => {
    setPdfEdits((prev) => {
      const next: PdfEditMap = {};
      for (const [key, val] of Object.entries(prev)) {
        next[Number(key)] = { ...val, deleted: false };
      }
      return next;
    });
  };

  const handleResetAllPdfEdits = () => {
    setPdfEdits({});
  };

  // Scan-to-PDF build (async)
  useEffect(() => {
    let cancelled = false;
    const hasSelected = scannedPages.some((p) => p.selected);
    if (!hasSelected) {
      setScanPdfResult(EMPTY_SCAN_PDF_RESULT);
      setIsBuildingScanPdf(false);
      return;
    }

    setIsBuildingScanPdf(true);
    buildPdfFromScans(scannedPages, {
      pageSize: scanPageSize,
      title: outputNames.scan.replace(/\.pdf$/i, ''),
    })
      .then((res) => {
        if (!cancelled) {
          setScanPdfResult(res);
          setIsBuildingScanPdf(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScanPdfResult(EMPTY_SCAN_PDF_RESULT);
          setIsBuildingScanPdf(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [scannedPages, scanPageSize, outputNames.scan]);

  // Tab counts
  const tabCounts: Record<FileFormat, number> = {
    xml: xmlFiles.length,
    html: htmlFiles.length,
    word: wordFiles.length,
    excel: excelFiles.length,
    pdf: pdfFiles.length,
    scan: scannedPages.length,
  };

  // Add files handler for active format
  const handleFilesAdded = async (incomingFiles: File[]) => {
    setIsLoadingFiles(true);
    try {
      const sortedIncoming = [...incomingFiles].sort((a, b) =>
        naturalCollator.compare(a.name, b.name)
      );

      if (activeFormat === 'xml') {
        const parsed = await Promise.all(
          sortedIncoming.map(async (file) =>
            inspectXmlFile(makeFileId(file), file.name, file.size, await file.text())
          )
        );
        setXmlFiles((prev) => [...prev, ...parsed]);
      } else if (activeFormat === 'html') {
        const parsed = await Promise.all(
          sortedIncoming.map(async (file) =>
            inspectHtmlFile(makeFileId(file), file.name, file.size, await file.text())
          )
        );
        setHtmlFiles((prev) => [...prev, ...parsed]);
      } else if (activeFormat === 'word') {
        const parsed = await Promise.all(
          sortedIncoming.map(async (file) =>
            inspectWordFile(
              makeFileId(file),
              file.name,
              file.size,
              await file.arrayBuffer()
            )
          )
        );
        setWordFiles((prev) => [...prev, ...parsed]);
      } else if (activeFormat === 'excel') {
        const parsed = await Promise.all(
          sortedIncoming.map(async (file) =>
            inspectExcelFile(
              makeFileId(file),
              file.name,
              file.size,
              await file.arrayBuffer()
            )
          )
        );
        setExcelFiles((prev) => [...prev, ...parsed]);
      } else if (activeFormat === 'pdf') {
        const parsed = await Promise.all(
          sortedIncoming.map(async (file) =>
            inspectPdfFile(
              makeFileId(file),
              file.name,
              file.size,
              await file.arrayBuffer()
            )
          )
        );
        setPdfFiles((prev) => [...prev, ...parsed]);
      }
    } finally {
      setIsLoadingFiles(false);
    }
  };

  // Unified queue manipulation helpers
  const updateActiveList = <T extends { id: string; name: string; isValid: boolean; selected: boolean }>(
    updater: (prev: T[]) => T[]
  ) => {
    if (activeFormat === 'xml') setXmlFiles(updater as unknown as (prev: XmlFileItem[]) => XmlFileItem[]);
    else if (activeFormat === 'html') setHtmlFiles(updater as unknown as (prev: HtmlFileItem[]) => HtmlFileItem[]);
    else if (activeFormat === 'word') setWordFiles(updater as unknown as (prev: WordFileItem[]) => WordFileItem[]);
    else if (activeFormat === 'excel') setExcelFiles(updater as unknown as (prev: ExcelFileItem[]) => ExcelFileItem[]);
    else if (activeFormat === 'pdf') setPdfFiles(updater as unknown as (prev: PdfFileItem[]) => PdfFileItem[]);
  };

  const handleToggleSelect = (id: string) => {
    updateActiveList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item))
    );
  };

  const handleToggleSelectAll = () => {
    updateActiveList((prev) => {
      const valid = prev.filter((f) => f.isValid);
      const allSelected = valid.length > 0 && valid.every((f) => f.selected);
      return prev.map((item) =>
        item.isValid ? { ...item, selected: !allSelected } : item
      );
    });
  };

  const handleRemoveFile = (id: string) => {
    updateActiveList((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAll = () => {
    updateActiveList(() => []);
    if (activeFormat === 'xml') {
      setHasEditedRootTag(false);
    }
  };

  const handleMoveFile = (fromIndex: number, toIndex: number) => {
    updateActiveList((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleSortByName = () => {
    const nextAsc = !sortAscMap[activeFormat];
    setSortAscMap((prev) => ({ ...prev, [activeFormat]: nextAsc }));
    updateActiveList((prev) =>
      [...prev].sort((a, b) =>
        nextAsc
          ? naturalCollator.compare(a.name, b.name)
          : naturalCollator.compare(b.name, a.name)
      )
    );
  };

  // Build display items for active format's FileQueue
  const queueDisplayItems: QueueItemDisplay[] = useMemo(() => {
    if (activeFormat === 'xml') {
      return xmlFiles.map((file) => {
        const invoiceDetails = file.invoiceMeta
          ? [
              file.invoiceMeta.symbol && file.invoiceMeta.invoiceNo
                ? `${file.invoiceMeta.symbol} · Số ${file.invoiceMeta.invoiceNo}`
                : file.invoiceMeta.invoiceNo
                  ? `Số ${file.invoiceMeta.invoiceNo}`
                  : null,
              file.invoiceMeta.date,
              formatVnd(file.invoiceMeta.total),
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined;

        return {
          id: file.id,
          name: file.name,
          size: file.size,
          isValid: file.isValid,
          selected: file.selected,
          badgeText: file.isValid && file.rootTag ? `<${file.rootTag}>` : 'Lỗi XML',
          badgeVariant: file.isValid ? 'default' : 'error',
          metaText: file.isValid ? `${file.childCount} phần tử con` : undefined,
          subMetaText: invoiceDetails,
          subMetaTitle:
            invoiceDetails && file.invoiceMeta?.seller
              ? `${invoiceDetails} — ${file.invoiceMeta.seller}`
              : invoiceDetails,
          errorMessage: file.errorMessage,
        };
      });
    }

    if (activeFormat === 'html') {
      return htmlFiles.map((file) => ({
        id: file.id,
        name: file.name,
        size: file.size,
        isValid: file.isValid,
        selected: file.selected,
        badgeText: file.isValid ? 'HTML' : 'Lỗi HTML',
        badgeVariant: file.isValid ? 'default' : 'error',
        metaText: file.isValid
          ? `${file.elementCount} thẻ${file.styleCount > 0 ? ` · ${file.styleCount} CSS` : ''}`
          : undefined,
        subMetaText: file.title ? `Tiêu đề: ${file.title}` : undefined,
        errorMessage: file.errorMessage,
      }));
    }

    if (activeFormat === 'word') {
      return wordFiles.map((file) => ({
        id: file.id,
        name: file.name,
        size: file.size,
        isValid: file.isValid,
        selected: file.selected,
        badgeText: !file.isValid
          ? 'Lỗi Word'
          : file.kind === 'doc'
            ? '.DOC cũ'
            : '.DOCX',
        badgeVariant: !file.isValid
          ? 'error'
          : file.kind === 'doc'
            ? 'warning'
            : 'default',
        metaText: file.isValid
          ? `${file.paragraphCount} đoạn${file.tableCount > 0 ? ` · ${file.tableCount} bảng` : ''}`
          : undefined,
        subMetaText:
          file.isValid && file.kind === 'doc'
            ? 'Sẽ trích xuất văn bản và xuất sang .docx'
            : undefined,
        errorMessage: file.errorMessage,
      }));
    }

    if (activeFormat === 'excel') {
      return excelFiles.map((file) => ({
        id: file.id,
        name: file.name,
        size: file.size,
        isValid: file.isValid,
        selected: file.selected,
        badgeText: file.isValid ? `${file.sheetNames.length} sheet` : 'Lỗi Excel',
        badgeVariant: file.isValid ? 'default' : 'error',
        metaText: file.isValid
          ? `${file.totalRows.toLocaleString('vi-VN')} dòng`
          : undefined,
        subMetaText:
          file.isValid && file.sheetNames.length > 0
            ? `Sheet: ${file.sheetNames.join(', ')}`
            : undefined,
        errorMessage: file.errorMessage,
      }));
    }

    return pdfFiles.map((file) => ({
      id: file.id,
      name: file.name,
      size: file.size,
      isValid: file.isValid,
      selected: file.selected,
      badgeText: file.isValid ? `${file.pageCount} trang` : 'Lỗi PDF',
      badgeVariant: file.isValid ? 'default' : 'error',
      errorMessage: file.errorMessage,
    }));
  }, [activeFormat, xmlFiles, htmlFiles, wordFiles, excelFiles, pdfFiles]);

  // Active format export state & download handler
  const activeFormatDef = FORMAT_DEFINITIONS[activeFormat];

  const activeExportSummary = useMemo(() => {
    if (activeFormat === 'xml') {
      return {
        canExport:
          xmlResult.mergedCount > 0 &&
          isValidXmlTagName(effectiveXmlOptions.rootTagName),
        count: xmlResult.mergedCount,
        byteSize: xmlResult.byteSize,
      };
    }
    if (activeFormat === 'html') {
      return {
        canExport: htmlResult.mergedCount > 0,
        count: htmlResult.mergedCount,
        byteSize: htmlResult.byteSize,
      };
    }
    if (activeFormat === 'word') {
      return {
        canExport:
          wordResult.mergedCount > 0 && wordResult.bytes !== null && !isMergingWord,
        count: wordResult.mergedCount,
        byteSize: wordResult.byteSize,
      };
    }
    if (activeFormat === 'excel') {
      return {
        canExport: excelResult.mergedCount > 0 && excelResult.bytes !== null,
        count: excelResult.mergedCount,
        byteSize: excelResult.byteSize,
      };
    }
    if (activeFormat === 'scan') {
      return {
        canExport:
          scanPdfResult.pageCount > 0 &&
          scanPdfResult.bytes !== null &&
          !isBuildingScanPdf,
        count: scanPdfResult.pageCount,
        byteSize: scanPdfResult.byteSize,
      };
    }
    return {
      canExport:
        pdfResult.mergedCount > 0 && pdfResult.bytes !== null && !isMergingPdf,
      count: pdfResult.mergedCount,
      byteSize: pdfResult.byteSize,
    };
  }, [
    activeFormat,
    xmlResult,
    effectiveXmlOptions.rootTagName,
    htmlResult,
    wordResult,
    isMergingWord,
    excelResult,
    pdfResult,
    isMergingPdf,
    scanPdfResult,
    isBuildingScanPdf,
  ]);

  const handleDownloadActive = () => {
    if (!activeExportSummary.canExport) return;
    const def = FORMAT_DEFINITIONS[activeFormat];
    const name = outputNames[activeFormat];

    if (activeFormat === 'xml') {
      triggerDownload(xmlResult.xml, name, def.outputMime, def.outputExtension);
    } else if (activeFormat === 'html') {
      triggerDownload(htmlResult.html, name, def.outputMime, def.outputExtension);
    } else if (activeFormat === 'word' && wordResult.bytes) {
      triggerDownload(
        toSafeBlobPart(wordResult.bytes),
        name,
        def.outputMime,
        def.outputExtension
      );
    } else if (activeFormat === 'excel' && excelResult.bytes) {
      triggerDownload(
        toSafeBlobPart(excelResult.bytes),
        name,
        def.outputMime,
        def.outputExtension
      );
    } else if (activeFormat === 'pdf' && pdfResult.bytes) {
      triggerDownload(
        toSafeBlobPart(pdfResult.bytes),
        name,
        def.outputMime,
        def.outputExtension
      );
    } else if (activeFormat === 'scan' && scanPdfResult.bytes) {
      triggerDownload(
        toSafeBlobPart(scanPdfResult.bytes),
        name,
        def.outputMime,
        def.outputExtension
      );
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Layers size={19} strokeWidth={2.1} />
            </span>
            <div>
              <h1 className="brand-title">File Merger</h1>
              <p className="brand-subtitle">
                Gộp nhiều tệp PDF, Word, Excel, XML và HTML thành một tệp duy nhất
              </p>
            </div>
          </div>

          <div className="header-actions">
            {activeExportSummary.count > 0 && (
              <span className="status-pill">
                {activeExportSummary.count} tệp ·{' '}
                {formatBytes(activeExportSummary.byteSize)}
              </span>
            )}
            <PwaInstallButton />
            <button
              type="button"
              className="btn btn-primary"
              disabled={!activeExportSummary.canExport}
              onClick={handleDownloadActive}
            >
              <Download size={15} />
              Tải xuống {activeFormatDef.outputExtension}
            </button>
          </div>
        </div>
      </header>

      <FormatTabs
        activeFormat={activeFormat}
        counts={tabCounts}
        onSelect={setActiveFormat}
      />

      <main className="workspace">
        {activeFormat === 'scan' ? (
          <ScanWorkspace
            pages={scannedPages}
            outputFileName={outputNames.scan}
            pageSize={scanPageSize}
            pdfResult={scanPdfResult}
            isBuildingPdf={isBuildingScanPdf}
            onAddPage={(page) => setScannedPages((prev) => [...prev, page])}
            onUpdatePage={(id, patch) =>
              setScannedPages((prev) =>
                prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
              )
            }
            onRemovePage={(id) =>
              setScannedPages((prev) => prev.filter((p) => p.id !== id))
            }
            onClearAll={() => setScannedPages([])}
            onMovePage={(fromIndex, toIndex) => {
              setScannedPages((prev) => {
                if (
                  fromIndex === toIndex ||
                  fromIndex < 0 ||
                  toIndex < 0 ||
                  fromIndex >= prev.length ||
                  toIndex >= prev.length
                ) {
                  return prev;
                }
                const next = [...prev];
                const [moved] = next.splice(fromIndex, 1);
                next.splice(toIndex, 0, moved);
                return next;
              });
            }}
            onOutputFileNameChange={(name) =>
              setOutputNames((prev) => ({ ...prev, scan: name }))
            }
            onPageSizeChange={setScanPageSize}
            onDownloadPdf={handleDownloadActive}
          />
        ) : (
          <>
            <div className="column-stack">
              <DropZone
                format={activeFormatDef}
                onFilesAdded={handleFilesAdded}
                isLoading={isLoadingFiles}
              />
              <FileQueue
                formatLabel={activeFormatDef.label}
                items={queueDisplayItems}
                sortAsc={sortAscMap[activeFormat]}
                onToggleSelect={handleToggleSelect}
                onToggleSelectAll={handleToggleSelectAll}
                onRemove={handleRemoveFile}
                onClearAll={handleClearAll}
                onMove={handleMoveFile}
                onSortByName={handleSortByName}
              />
            </div>

            <div className="column-stack">
              {activeFormat === 'xml' && (
                <>
                  <MergeConfigPanel
                    options={effectiveXmlOptions}
                    suggestedRootTag={suggestedRootTag}
                    outputFileName={outputNames.xml}
                    onOptionsChange={(patch) => {
                      if (patch.rootTagName !== undefined) setHasEditedRootTag(true);
                      setXmlOptions((prev) => ({ ...prev, ...patch }));
                    }}
                    onOutputFileNameChange={(name) =>
                      setOutputNames((prev) => ({ ...prev, xml: name }))
                    }
                  />
                  <XmlPreviewPanel
                    result={xmlResult}
                    formatMode={effectiveXmlOptions.formatMode}
                    canExport={activeExportSummary.canExport}
                    onDownload={handleDownloadActive}
                  />
                </>
              )}

              {activeFormat === 'html' && (
                <>
                  <HtmlConfigPanel
                    options={htmlOptions}
                    outputFileName={outputNames.html}
                    onOptionsChange={(patch) =>
                      setHtmlOptions((prev) => ({ ...prev, ...patch }))
                    }
                    onOutputFileNameChange={(name) =>
                      setOutputNames((prev) => ({ ...prev, html: name }))
                    }
                  />
                  <HtmlPreviewPanel
                    result={htmlResult}
                    onDownload={handleDownloadActive}
                  />
                </>
              )}

              {activeFormat === 'word' && (
                <>
                  <WordConfigPanel
                    options={wordOptions}
                    outputFileName={outputNames.word}
                    onOptionsChange={(patch) =>
                      setWordOptions((prev) => ({ ...prev, ...patch }))
                    }
                    onOutputFileNameChange={(name) =>
                      setOutputNames((prev) => ({ ...prev, word: name }))
                    }
                  />
                  <WordPreviewPanel
                    result={wordResult}
                    isMerging={isMergingWord}
                    onDownload={handleDownloadActive}
                  />
                </>
              )}

              {activeFormat === 'excel' && (
                <>
                  <ExcelConfigPanel
                    options={excelOptions}
                    outputFileName={outputNames.excel}
                    onOptionsChange={(patch) =>
                      setExcelOptions((prev) => ({ ...prev, ...patch }))
                    }
                    onOutputFileNameChange={(name) =>
                      setOutputNames((prev) => ({ ...prev, excel: name }))
                    }
                  />
                  <ExcelPreviewPanel
                    result={excelResult}
                    isMerging={isMergingExcel}
                    onDownload={handleDownloadActive}
                  />
                </>
              )}

              {activeFormat === 'pdf' && (
                <>
                  <PdfConfigPanel
                    options={pdfOptions}
                    outputFileName={outputNames.pdf}
                    onOptionsChange={(patch) =>
                      setPdfOptions((prev) => ({ ...prev, ...patch }))
                    }
                    onOutputFileNameChange={(name) =>
                      setOutputNames((prev) => ({ ...prev, pdf: name }))
                    }
                  />
                  <PdfPreviewPanel
                    baseBytes={basePdfResult.bytes}
                    result={pdfResult}
                    keptBasePageIndices={keptPdfPageIndices}
                    edits={pdfEdits}
                    isMerging={isMergingPdf}
                    onDeletePage={handleDeletePdfPage}
                    onRotatePage={handleRotatePdfPage}
                    onSavePageEdit={handleSavePdfPageEdit}
                    onRestoreDeletedPages={handleRestoreDeletedPdfPages}
                    onResetAllEdits={handleResetAllPdfEdits}
                    onDownload={handleDownloadActive}
                  />
                </>
              )}
            </div>
          </>
        )}
      </main>

      {activeExportSummary.count > 0 && (
        <div className="mobile-action-bar" role="region" aria-label="Tải xuống nhanh">
          <div className="mobile-action-meta">
            <strong>{activeExportSummary.count} tệp {activeFormatDef.label}</strong>
            <span>{formatBytes(activeExportSummary.byteSize)}</span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeExportSummary.canExport}
            onClick={handleDownloadActive}
          >
            <Download size={16} />
            Tải {activeFormatDef.outputExtension}
          </button>
        </div>
      )}

      <PwaStatusToast />
    </div>
  );
}
