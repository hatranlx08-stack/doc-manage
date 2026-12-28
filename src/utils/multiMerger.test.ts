import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { inspectHtmlFile, mergeHtmlFiles } from './htmlMerger';
import { inspectPdfFile, mergePdfFiles } from './pdfMerger';
import { inspectExcelFile, mergeExcelFiles } from './excelMerger';
import { inspectWordFile, mergeWordFiles } from './wordMerger';

async function createSamplePdf(pageCount: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([400, 300]);
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function createSampleDocx(paragraphs: string[]): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`
  );
  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
    .join('');
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>${bodyXml}<w:sectPr/></w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('multi-format mergers', () => {
  it('merges HTML files preserving styles and body sections', () => {
    const h1 = inspectHtmlFile(
      '1',
      'page1.html',
      100,
      '<!doctype html><html><head><title>Trang 1</title><style>.a{color:red}</style></head><body><h1>Một</h1></body></html>'
    );
    const h2 = inspectHtmlFile(
      '2',
      'page2.html',
      100,
      '<html><head><style>.b{color:blue}</style></head><body><p>Hai</p></body></html>'
    );

    const res = mergeHtmlFiles([h1, h2], {
      mode: 'full-document',
      documentTitle: 'Gộp HTML',
      preserveStyles: true,
      addDivider: true,
      includeSourceComment: true,
    });

    expect(res.mergedCount).toBe(2);
    expect(res.html).toContain('<title>Gộp HTML</title>');
    expect(res.html).toContain('.a{color:red}');
    expect(res.html).toContain('.b{color:blue}');
    expect(res.html).toContain('<!-- Source: page1.html -->');
    expect(res.html).toContain('<h1>Một</h1>');
    expect(res.html).toContain('<p>Hai</p>');
    expect(res.html).toContain('<hr class="merged-html-divider" />');
  });

  it('merges PDF files and preserves total page count', async () => {
    const buf1 = await createSamplePdf(2);
    const buf2 = await createSamplePdf(3);

    const p1 = await inspectPdfFile('1', 'a.pdf', buf1.byteLength, buf1);
    const p2 = await inspectPdfFile('2', 'b.pdf', buf2.byteLength, buf2);

    expect(p1.isValid).toBe(true);
    expect(p1.pageCount).toBe(2);
    expect(p2.pageCount).toBe(3);

    const res = await mergePdfFiles([p1, p2], { title: 'Gộp PDF' });
    expect(res.mergedCount).toBe(2);
    expect(res.totalPages).toBe(5);
    expect(res.bytes).not.toBeNull();

    const reparsed = await PDFDocument.load(res.bytes!);
    expect(reparsed.getPageCount()).toBe(5);
  });

  it('merges Excel files in keep-sheets and append-rows modes while preserving formatting', async () => {
    const createStyledExcel = async (
      sheetName: string,
      rowValue: [string, number]
    ): Promise<ArrayBuffer> => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(sheetName);
      ws.getColumn(1).width = 25;
      ws.getColumn(2).width = 18;

      const headerRow = ws.addRow(['Tên', 'Giá']);
      headerRow.height = 28;
      headerRow.getCell(1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.getCell(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F766E' },
      };

      const dataRow = ws.addRow(rowValue);
      dataRow.getCell(2).numFmt = '#,##0';
      dataRow.getCell(2).border = {
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };

      const buf = await wb.xlsx.writeBuffer();
      return buf as ArrayBuffer;
    };

    const buf1 = await createStyledExcel('Data', ['SP A', 100]);
    const buf2 = await createStyledExcel('Data', ['SP B', 200]);

    const e1 = inspectExcelFile('1', 'f1.xlsx', buf1.byteLength, buf1);
    const e2 = inspectExcelFile('2', 'f2.xlsx', buf2.byteLength, buf2);

    expect(e1.isValid).toBe(true);
    expect(e1.sheetNames).toEqual(['Data']);

    const keepRes = await mergeExcelFiles([e1, e2], {
      mode: 'keep-sheets',
      prefixSheetWithFileName: false,
      combinedSheetName: 'Merged',
      skipRepeatedHeaders: true,
      addSourceColumn: false,
    });
    expect(keepRes.sheetCount).toBe(2);
    expect(keepRes.previewSheets.map((s) => s.name)).toEqual(['Data', 'Data (2)']);
    expect(keepRes.bytes).not.toBeNull();

    // Verify original formatting is preserved in output .xlsx
    const outKeepWb = new ExcelJS.Workbook();
    await outKeepWb.xlsx.load(keepRes.bytes!.buffer as ArrayBuffer);
    const outSheet1 = outKeepWb.getWorksheet('Data')!;
    expect(outSheet1.getColumn(1).width).toBe(25);
    expect(outSheet1.getRow(1).height).toBe(28);
    expect(outSheet1.getCell('A1').font?.bold).toBe(true);
    expect((outSheet1.getCell('A1').fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FF0F766E');
    expect(outSheet1.getCell('B2').numFmt).toBe('#,##0');

    const appendRes = await mergeExcelFiles([e1, e2], {
      mode: 'append-rows',
      prefixSheetWithFileName: false,
      combinedSheetName: 'TongHop',
      skipRepeatedHeaders: true,
      addSourceColumn: true,
    });
    expect(appendRes.sheetCount).toBe(1);
    expect(appendRes.totalRows).toBe(3);
    expect(appendRes.previewSheets[0].rows[0]).toEqual(['Tệp nguồn', 'Tên', 'Giá']);
    expect(appendRes.previewSheets[0].rows[2]).toEqual(['f2.xlsx', 'SP B', '200']);

    const outAppendWb = new ExcelJS.Workbook();
    await outAppendWb.xlsx.load(appendRes.bytes!.buffer as ArrayBuffer);
    const mergedSheet = outAppendWb.getWorksheet('TongHop')!;
    expect(mergedSheet.getCell('B1').font?.bold).toBe(true);
    expect(mergedSheet.getCell('C3').numFmt).toBe('#,##0');
  });

  it('merges Word (.docx) files into a single valid .docx', async () => {
    const buf1 = await createSampleDocx(['Xin chào tài liệu 1']);
    const buf2 = await createSampleDocx(['Nội dung tài liệu 2']);

    const w1 = await inspectWordFile('1', 'doc1.docx', buf1.byteLength, buf1);
    const w2 = await inspectWordFile('2', 'doc2.docx', buf2.byteLength, buf2);

    expect(w1.isValid).toBe(true);
    expect(w2.isValid).toBe(true);

    const res = await mergeWordFiles([w1, w2], {
      insertPageBreak: true,
      addFileHeading: true,
    });

    expect(res.mergedCount).toBe(2);
    expect(res.bytes).not.toBeNull();

    // Verify merged .docx is a valid zip containing both documents' text
    const mergedZip = await JSZip.loadAsync(res.bytes!);
    const mergedDocXml = await mergedZip.file('word/document.xml')!.async('string');
    expect(mergedDocXml).toContain('Xin chào tài liệu 1');
    expect(mergedDocXml).toContain('Nội dung tài liệu 2');
    expect(mergedDocXml).toContain('w:type="page"');
  });
});
