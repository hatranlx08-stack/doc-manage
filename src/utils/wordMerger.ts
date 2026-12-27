import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { WordFileItem, WordMergeOptions, WordMergeResult } from '../types/merger';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';

const EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
};

function isZipSignature(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const view = new Uint8Array(buffer, 0, 4);
  return view[0] === 0x50 && view[1] === 0x4b && view[2] === 0x03 && view[3] === 0x04;
}

function isOleSignature(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 8) return false;
  const view = new Uint8Array(buffer, 0, 8);
  return (
    view[0] === 0xd0 &&
    view[1] === 0xcf &&
    view[2] === 0x11 &&
    view[3] === 0xe0 &&
    view[4] === 0xa1 &&
    view[5] === 0xb1 &&
    view[6] === 0x1a &&
    view[7] === 0xe1
  );
}

/**
 * Extracts readable paragraphs from a legacy binary .doc (OLE2 CFB) file.
 * Reads the WordDocument stream via SheetJS CFB and recovers printable text chunks.
 */
function extractLegacyDocParagraphs(buffer: ArrayBuffer): string[] {
  const cfb = XLSX.CFB.read(new Uint8Array(buffer), { type: 'array' });
  const entry = XLSX.CFB.find(cfb, '/WordDocument');
  if (!entry || !entry.content) {
    throw new Error('Không tìm thấy luồng dữ liệu WordDocument trong tệp .doc.');
  }

  const bytes = new Uint8Array(entry.content as Uint8Array);
  // Legacy Word files store text either as UTF-16LE or CP1252/ASCII runs.
  // Decode UTF-16LE and keep clean readable runs (Vietnamese & Latin characters).
  const utf16Decoder = new TextDecoder('utf-16le', { fatal: false });
  const decoded16 = utf16Decoder.decode(bytes);
  const utf16Runs = decoded16
    .split(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]+/)
    .map((s) => s.replace(/\r/g, '\n'))
    .flatMap((s) => s.split('\n'))
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && /[A-Za-zÀ-ỹ0-9]/.test(s) && !/^[^\p{L}\p{N}]+$/u.test(s));

  // Filter out typical Word binary metadata tokens (font names / XML fragments / control strings)
  const cleanParagraphs = utf16Runs.filter(
    (line) =>
      !/^(Times New Roman|Calibri|Cambria|Arial|Tahoma|Symbol|Wingdings|Normal|Heading\s*\d|Default Paragraph Font|Root Entry|WordDocument|CompObj|SummaryInformation|Microsoft Word)/i.test(
        line
      ) &&
      !/^[\w.-]+\.(xml|rels|bin|png|jpg)$/i.test(line) &&
      !/^[0-9A-F]{16,}$/i.test(line)
  );

  if (cleanParagraphs.length > 0) {
    return cleanParagraphs;
  }

  // Fallback to Latin-1 extraction for pure ASCII .doc files
  const latinDecoder = new TextDecoder('windows-1252', { fatal: false });
  const decoded8 = latinDecoder.decode(bytes);
  return decoded8
    .split(/[\x00-\x08\x0b\x0c\x0e-\x1f]+/)
    .map((s) => s.replace(/\r/g, '\n'))
    .flatMap((s) => s.split('\n'))
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && /[A-Za-z0-9]{2,}/.test(s));
}

function extractDocxTextPreview(doc: Document): {
  paragraphCount: number;
  tableCount: number;
  previewText: string;
} {
  const paragraphs = Array.from(doc.getElementsByTagNameNS(W_NS, 'p'));
  const tables = Array.from(doc.getElementsByTagNameNS(W_NS, 'tbl'));

  const lines: string[] = [];
  for (const p of paragraphs) {
    const textNodes = Array.from(p.getElementsByTagNameNS(W_NS, 't'));
    const line = textNodes.map((t) => t.textContent ?? '').join('').trim();
    if (line) {
      lines.push(line);
    }
  }

  return {
    paragraphCount: paragraphs.length,
    tableCount: tables.length,
    previewText: lines.join('\n'),
  };
}

export async function inspectWordFile(
  id: string,
  name: string,
  size: number,
  buffer: ArrayBuffer
): Promise<WordFileItem> {
  if (buffer.byteLength === 0) {
    return {
      id,
      name,
      size,
      buffer,
      kind: name.toLowerCase().endsWith('.doc') ? 'doc' : 'docx',
      paragraphCount: 0,
      tableCount: 0,
      previewText: '',
      isValid: false,
      errorMessage: 'Tệp Word trống.',
      selected: false,
    };
  }

  // Check if it is a .docx (ZIP/OOXML) — note: some .doc files are actually renamed .docx
  if (isZipSignature(buffer)) {
    try {
      const zip = await JSZip.loadAsync(buffer.slice(0));
      const docXmlFile = zip.file('word/document.xml');
      if (!docXmlFile) {
        return {
          id,
          name,
          size,
          buffer,
          kind: 'docx',
          paragraphCount: 0,
          tableCount: 0,
          previewText: '',
          isValid: false,
          errorMessage: 'Không tìm thấy word/document.xml trong tệp .docx.',
          selected: false,
        };
      }

      const xmlText = await docXmlFile.async('string');
      const parser = new DOMParser();
      const doc = parser.parseFromString(xmlText, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length > 0) {
        return {
          id,
          name,
          size,
          buffer,
          kind: 'docx',
          paragraphCount: 0,
          tableCount: 0,
          previewText: '',
          isValid: false,
          errorMessage: 'Nội dung XML bên trong tệp .docx bị lỗi.',
          selected: false,
        };
      }

      const { paragraphCount, tableCount, previewText } = extractDocxTextPreview(doc);
      return {
        id,
        name,
        size,
        buffer,
        kind: 'docx',
        paragraphCount,
        tableCount,
        previewText,
        isValid: true,
        selected: true,
      };
    } catch {
      return {
        id,
        name,
        size,
        buffer,
        kind: 'docx',
        paragraphCount: 0,
        tableCount: 0,
        previewText: '',
        isValid: false,
        errorMessage: 'Không thể giải nén tệp .docx.',
        selected: false,
      };
    }
  }

  // Legacy .doc (OLE2 CFB)
  if (isOleSignature(buffer)) {
    try {
      const paragraphs = extractLegacyDocParagraphs(buffer.slice(0));
      return {
        id,
        name,
        size,
        buffer,
        kind: 'doc',
        paragraphCount: paragraphs.length,
        tableCount: 0,
        previewText: paragraphs.join('\n'),
        isValid: true,
        selected: true,
      };
    } catch (err) {
      return {
        id,
        name,
        size,
        buffer,
        kind: 'doc',
        paragraphCount: 0,
        tableCount: 0,
        previewText: '',
        isValid: false,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Không thể đọc tệp .doc cũ. Hãy lưu lại dưới dạng .docx để giữ nguyên định dạng.',
        selected: false,
      };
    }
  }

  return {
    id,
    name,
    size,
    buffer,
    kind: name.toLowerCase().endsWith('.doc') ? 'doc' : 'docx',
    paragraphCount: 0,
    tableCount: 0,
    previewText: '',
    isValid: false,
    errorMessage: 'Định dạng tệp Word không hợp lệ (.docx hoặc .doc).',
    selected: false,
  };
}

function createMinimalDocxZip(): JSZip {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${CT_NS}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${RELS_NS}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${RELS_NS}"/>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}">
  <w:body>
    <w:sectPr/>
  </w:body>
</w:document>`
  );

  return zip;
}

function createParagraphElement(doc: Document, text: string, bold = false): Element {
  const p = doc.createElementNS(W_NS, 'w:p');
  const r = doc.createElementNS(W_NS, 'w:r');
  if (bold) {
    const rPr = doc.createElementNS(W_NS, 'w:rPr');
    rPr.appendChild(doc.createElementNS(W_NS, 'w:b'));
    r.appendChild(rPr);
  }
  const t = doc.createElementNS(W_NS, 'w:t');
  t.setAttribute('xml:space', 'preserve');
  t.textContent = text;
  r.appendChild(t);
  p.appendChild(r);
  return p;
}

function createPageBreakElement(doc: Document): Element {
  const p = doc.createElementNS(W_NS, 'w:p');
  const r = doc.createElementNS(W_NS, 'w:r');
  const br = doc.createElementNS(W_NS, 'w:br');
  br.setAttributeNS(W_NS, 'w:type', 'page');
  r.appendChild(br);
  p.appendChild(r);
  return p;
}

function ensureContentTypeExtension(ctDoc: Document, ext: string): void {
  const lower = ext.toLowerCase();
  const mime = EXTENSION_MIME[lower];
  if (!mime) return;

  const existing = Array.from(ctDoc.getElementsByTagName('Default')).some(
    (el) => el.getAttribute('Extension')?.toLowerCase() === lower
  );
  if (existing) return;

  const def = ctDoc.createElementNS(CT_NS, 'Default');
  def.setAttribute('Extension', lower);
  def.setAttribute('ContentType', mime);
  ctDoc.documentElement.appendChild(def);
}

function remapRelationshipIds(element: Element, idMap: Map<string, string>): void {
  const walk = (el: Element) => {
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      if (
        attr.name === 'r:embed' ||
        attr.name === 'r:id' ||
        attr.name === 'r:link' ||
        attr.localName === 'embed' ||
        attr.localName === 'id' ||
        attr.localName === 'link'
      ) {
        const mapped = idMap.get(attr.value);
        if (mapped) {
          attr.value = mapped;
        }
      }
    }
    for (let i = 0; i < el.children.length; i++) {
      walk(el.children[i]);
    }
  };
  walk(element);
}

export async function mergeWordFiles(
  files: WordFileItem[],
  options: WordMergeOptions
): Promise<WordMergeResult> {
  const activeFiles = files.filter((f) => f.selected);
  const warnings: string[] = [];

  if (activeFiles.length === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount: 0,
      totalParagraphs: 0,
      totalTables: 0,
      byteSize: 0,
      previewSections: [],
      warnings: [],
    };
  }

  const validFiles: WordFileItem[] = [];
  let skippedCount = 0;

  for (const file of activeFiles) {
    if (!file.isValid) {
      skippedCount++;
      warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'Tệp Word không hợp lệ'}`);
    } else {
      validFiles.push(file);
    }
  }

  if (validFiles.length === 0) {
    return {
      bytes: null,
      mergedCount: 0,
      skippedCount,
      totalParagraphs: 0,
      totalTables: 0,
      byteSize: 0,
      previewSections: [],
      warnings,
    };
  }

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  // Pick the first .docx as base OOXML package (preserves styles/theme/numbering),
  // or build a clean minimal .docx if all inputs are legacy .doc.
  const firstDocxIndex = validFiles.findIndex((f) => f.kind === 'docx');
  const baseZip =
    firstDocxIndex >= 0
      ? await JSZip.loadAsync(validFiles[firstDocxIndex].buffer.slice(0))
      : createMinimalDocxZip();

  const baseDocXml = await baseZip.file('word/document.xml')!.async('string');
  const baseDoc = parser.parseFromString(baseDocXml, 'application/xml');
  const baseBody = baseDoc.getElementsByTagNameNS(W_NS, 'body')[0];

  if (!baseBody) {
    throw new Error('Không tìm thấy thẻ <w:body> trong tài liệu Word gốc.');
  }

  // Keep the final sectPr so page margins/orientation are preserved,
  // and clear existing body nodes so we append all files in exact user order.
  const existingSectPr = Array.from(baseBody.children).find(
    (el) => el.localName === 'sectPr'
  );
  const savedSectPr = existingSectPr ? (existingSectPr.cloneNode(true) as Element) : null;
  while (baseBody.firstChild) {
    baseBody.removeChild(baseBody.firstChild);
  }

  // Load base relationships & content types for media/hyperlink remapping
  const baseRelsFile = baseZip.file('word/_rels/document.xml.rels');
  const baseRelsXml = baseRelsFile
    ? await baseRelsFile.async('string')
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${RELS_NS}"/>`;
  const baseRelsDoc = parser.parseFromString(baseRelsXml, 'application/xml');

  const baseCtFile = baseZip.file('[Content_Types].xml');
  const baseCtXml = baseCtFile ? await baseCtFile.async('string') : null;
  const baseCtDoc = baseCtXml ? parser.parseFromString(baseCtXml, 'application/xml') : null;

  let nextRelCounter = 1000;
  let totalParagraphs = 0;
  let totalTables = 0;
  const previewSections: Array<{ fileName: string; text: string }> = [];

  for (let fileIdx = 0; fileIdx < validFiles.length; fileIdx++) {
    const file = validFiles[fileIdx];

    if (fileIdx > 0 && options.insertPageBreak) {
      baseBody.appendChild(createPageBreakElement(baseDoc));
    }

    if (options.addFileHeading) {
      baseBody.appendChild(createParagraphElement(baseDoc, file.name, true));
    }

    if (file.kind === 'doc') {
      const paragraphs = extractLegacyDocParagraphs(file.buffer.slice(0));
      for (const line of paragraphs) {
        baseBody.appendChild(createParagraphElement(baseDoc, line));
      }
      totalParagraphs += paragraphs.length;
      previewSections.push({
        fileName: file.name,
        text: paragraphs.join('\n') || '(Không trích xuất được văn bản từ tệp .doc)',
      });
      warnings.push(
        `Tệp "${file.name}" là định dạng .doc cũ — đã trích xuất văn bản và chuyển sang .docx.`
      );
      continue;
    }

    // .docx merge
    const srcZip = await JSZip.loadAsync(file.buffer.slice(0));
    const srcDocXml = await srcZip.file('word/document.xml')!.async('string');
    const srcDoc = parser.parseFromString(srcDocXml, 'application/xml');
    const srcBody = srcDoc.getElementsByTagNameNS(W_NS, 'body')[0];

    if (!srcBody) continue;

    // If this isn't the base .docx file, remap its media & hyperlink relationships
    const idMap = new Map<string, string>();
    if (fileIdx !== firstDocxIndex) {
      const srcRelsFile = srcZip.file('word/_rels/document.xml.rels');
      if (srcRelsFile) {
        const srcRelsXml = await srcRelsFile.async('string');
        const srcRelsDoc = parser.parseFromString(srcRelsXml, 'application/xml');
        const rels = Array.from(srcRelsDoc.getElementsByTagName('Relationship'));

        for (const rel of rels) {
          const oldId = rel.getAttribute('Id');
          const type = rel.getAttribute('Type') ?? '';
          const target = rel.getAttribute('Target') ?? '';
          const targetMode = rel.getAttribute('TargetMode');

          if (!oldId || !target) continue;

          // Copy images/media and external hyperlinks
          const isExternal = targetMode === 'External';
          const isMedia = target.startsWith('media/') || target.includes('/media/');

          if (!isExternal && !isMedia) continue;

          const newId = `rIdMerged${nextRelCounter++}`;
          idMap.set(oldId, newId);

          let newTarget = target;
          if (isMedia && !isExternal) {
            const normalizedPath = target.startsWith('word/') ? target : `word/${target.replace(/^\/+/, '')}`;
            const mediaEntry = srcZip.file(normalizedPath);
            if (mediaEntry) {
              const extMatch = target.match(/\.([a-zA-Z0-9]+)$/);
              const ext = extMatch ? extMatch[1] : 'bin';
              const newMediaName = `media/merged_${fileIdx}_${nextRelCounter}.${ext}`;
              const mediaBytes = await mediaEntry.async('uint8array');
              baseZip.file(`word/${newMediaName}`, mediaBytes);
              newTarget = newMediaName;
              if (baseCtDoc) {
                ensureContentTypeExtension(baseCtDoc, ext);
              }
            }
          }

          const newRel = baseRelsDoc.createElementNS(RELS_NS, 'Relationship');
          newRel.setAttribute('Id', newId);
          newRel.setAttribute('Type', type);
          newRel.setAttribute('Target', newTarget);
          if (targetMode) {
            newRel.setAttribute('TargetMode', targetMode);
          }
          baseRelsDoc.documentElement.appendChild(newRel);
        }
      }
    }

    const bodyChildren = Array.from(srcBody.children).filter(
      (child) => child.localName !== 'sectPr'
    );

    for (const child of bodyChildren) {
      const imported = baseDoc.importNode(child, true) as Element;
      if (idMap.size > 0) {
        remapRelationshipIds(imported, idMap);
      }
      baseBody.appendChild(imported);
    }

    totalParagraphs += file.paragraphCount;
    totalTables += file.tableCount;
    previewSections.push({
      fileName: file.name,
      text: file.previewText || '(Không có văn bản thuần — có thể chỉ chứa hình ảnh hoặc bảng trống)',
    });
  }

  if (savedSectPr) {
    baseBody.appendChild(savedSectPr);
  }

  baseZip.file('word/document.xml', serializer.serializeToString(baseDoc));
  baseZip.file('word/_rels/document.xml.rels', serializer.serializeToString(baseRelsDoc));
  if (baseCtDoc) {
    baseZip.file('[Content_Types].xml', serializer.serializeToString(baseCtDoc));
  }

  const bytes = await baseZip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });

  return {
    bytes,
    mergedCount: validFiles.length,
    skippedCount,
    totalParagraphs,
    totalTables,
    byteSize: bytes.byteLength,
    previewSections,
    warnings,
  };
}
