import type { InvoiceMeta, MergeMode, MergeOptions, MergeResult, XmlFileItem } from '../types/xml';

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const XML_TAG_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9._-]*$/;

export const naturalCollator = new Intl.Collator('vi', {
  numeric: true,
  sensitivity: 'base',
});

export function isValidXmlTagName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (/^xml/i.test(trimmed)) return false;
  return XML_TAG_NAME_REGEX.test(trimmed);
}

export function stripBom(content: string): string {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

function getFirstText(root: Element, tagName: string): string | undefined {
  const el = root.getElementsByTagName(tagName)[0];
  const value = el?.textContent?.trim();
  return value ? value : undefined;
}

function extractInvoiceMeta(root: Element): InvoiceMeta | undefined {
  if (root.tagName !== 'HDon') return undefined;

  const ttChung = root.getElementsByTagName('TTChung')[0];
  const nBan = root.getElementsByTagName('NBan')[0];
  const tToan = root.getElementsByTagName('TToan')[0];

  const meta: InvoiceMeta = {
    invoiceNo: ttChung ? getFirstText(ttChung, 'SHDon') : undefined,
    symbol: ttChung ? getFirstText(ttChung, 'KHHDon') : undefined,
    date: ttChung ? getFirstText(ttChung, 'NLap') : undefined,
    seller: nBan ? getFirstText(nBan, 'Ten') : undefined,
    total: tToan ? getFirstText(tToan, 'TgTTTBSo') : undefined,
  };

  const hasAny = Object.values(meta).some(Boolean);
  return hasAny ? meta : undefined;
}

export function parseXmlDocument(rawContent: string): {
  doc: Document | null;
  errorMessage?: string;
} {
  const cleaned = stripBom(rawContent).trim();
  if (!cleaned) {
    return { doc: null, errorMessage: 'Tệp XML trống.' };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'application/xml');
  const parserError = doc.getElementsByTagName('parsererror')[0];

  if (parserError) {
    const rawMsg = parserError.textContent?.replace(/\s+/g, ' ').trim() || 'Cú pháp XML không hợp lệ.';
    return { doc: null, errorMessage: rawMsg };
  }

  if (!doc.documentElement) {
    return { doc: null, errorMessage: 'Không tìm thấy thẻ gốc (root element).' };
  }

  return { doc };
}

export function inspectXmlFile(
  id: string,
  name: string,
  size: number,
  rawContent: string
): XmlFileItem {
  const { doc, errorMessage } = parseXmlDocument(rawContent);

  if (!doc || !doc.documentElement) {
    return {
      id,
      name,
      size,
      rawContent,
      rootTag: null,
      childCount: 0,
      isValid: false,
      errorMessage: errorMessage ?? 'Không thể phân tích tệp XML.',
      selected: false,
    };
  }

  const root = doc.documentElement;
  return {
    id,
    name,
    size,
    rawContent,
    rootTag: root.tagName,
    childCount: root.children.length,
    isValid: true,
    selected: true,
    invoiceMeta: extractInvoiceMeta(root),
  };
}

export function suggestRootTag(files: XmlFileItem[], mode: MergeMode): string {
  const validRoots = files
    .filter((f) => f.isValid && f.selected && f.rootTag)
    .map((f) => f.rootTag as string);

  if (validRoots.length === 0) {
    return 'MergedXML';
  }

  const uniqueRoots = Array.from(new Set(validRoots));
  if (uniqueRoots.length === 1) {
    const onlyRoot = uniqueRoots[0];
    if (mode === 'merge-children') {
      return onlyRoot;
    }
    if (onlyRoot === 'HDon') {
      return 'DSHDon';
    }
    return `DS${onlyRoot}`;
  }

  return 'MergedXML';
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeComment(text: string): string {
  return text.replace(/--/g, '- -').replace(/-$/, '- ');
}

function serializeAttributes(el: Element): string {
  if (!el.attributes || el.attributes.length === 0) return '';
  const parts: string[] = [];
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    parts.push(`${attr.name}="${escapeXmlAttr(attr.value)}"`);
  }
  return ' ' + parts.join(' ');
}

function hasSignificantElementOrCommentChild(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === 1 || child.nodeType === 8) {
      return true;
    }
  }
  return false;
}

function serializeNodePretty(node: Node, indentUnit: string, level: number): string {
  const pad = indentUnit.repeat(level);

  // Comment node
  if (node.nodeType === 8) {
    return `${pad}<!--${node.nodeValue ?? ''}-->`;
  }

  // CDATA section
  if (node.nodeType === 4) {
    return `${pad}<![CDATA[${node.nodeValue ?? ''}]]>`;
  }

  // Processing instruction
  if (node.nodeType === 7) {
    const pi = node as ProcessingInstruction;
    return `${pad}<?${pi.target}${pi.data ? ' ' + pi.data : ''}?>`;
  }

  // Text node
  if (node.nodeType === 3) {
    const text = node.nodeValue ?? '';
    if (!text.trim()) return '';
    return `${pad}${escapeXmlText(text)}`;
  }

  // Element node
  if (node.nodeType === 1) {
    const el = node as Element;
    const tag = el.tagName;
    const attrs = serializeAttributes(el);

    if (el.childNodes.length === 0) {
      return `${pad}<${tag}${attrs}/>`;
    }

    // Leaf element with only text / CDATA children -> keep on a single line
    if (!hasSignificantElementOrCommentChild(el)) {
      let inner = '';
      for (let i = 0; i < el.childNodes.length; i++) {
        const child = el.childNodes[i];
        if (child.nodeType === 4) {
          inner += `<![CDATA[${child.nodeValue ?? ''}]]>`;
        } else if (child.nodeType === 3) {
          inner += escapeXmlText(child.nodeValue ?? '');
        }
      }
      if (!inner) {
        return `${pad}<${tag}${attrs}/>`;
      }
      return `${pad}<${tag}${attrs}>${inner}</${tag}>`;
    }

    // Container element
    const childLines: string[] = [];
    for (let i = 0; i < el.childNodes.length; i++) {
      const rendered = serializeNodePretty(el.childNodes[i], indentUnit, level + 1);
      if (rendered) {
        childLines.push(rendered);
      }
    }

    if (childLines.length === 0) {
      return `${pad}<${tag}${attrs}/>`;
    }

    return `${pad}<${tag}${attrs}>\n${childLines.join('\n')}\n${pad}</${tag}>`;
  }

  return '';
}

function serializeNodeCompact(node: Node): string {
  if (node.nodeType === 8) {
    return `<!--${node.nodeValue ?? ''}-->`;
  }
  if (node.nodeType === 4) {
    return `<![CDATA[${node.nodeValue ?? ''}]]>`;
  }
  if (node.nodeType === 7) {
    const pi = node as ProcessingInstruction;
    return `<?${pi.target}${pi.data ? ' ' + pi.data : ''}?>`;
  }
  if (node.nodeType === 3) {
    const text = node.nodeValue ?? '';
    return escapeXmlText(text);
  }
  if (node.nodeType === 1) {
    const el = node as Element;
    const tag = el.tagName;
    const attrs = serializeAttributes(el);

    if (el.childNodes.length === 0) {
      return `<${tag}${attrs}/>`;
    }

    const hasElemOrComment = hasSignificantElementOrCommentChild(el);
    let inner = '';
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (hasElemOrComment && child.nodeType === 3 && !(child.nodeValue ?? '').trim()) {
        continue;
      }
      inner += serializeNodeCompact(child);
    }

    if (!inner) {
      return `<${tag}${attrs}/>`;
    }
    return `<${tag}${attrs}>${inner}</${tag}>`;
  }

  return '';
}

export function mergeXmlFiles(files: XmlFileItem[], options: MergeOptions): MergeResult {
  const rootTagName = isValidXmlTagName(options.rootTagName)
    ? options.rootTagName.trim()
    : 'MergedXML';

  const activeFiles = files.filter((f) => f.selected);
  const warnings: string[] = [];

  if (activeFiles.length === 0) {
    return {
      xml: '',
      mergedCount: 0,
      skippedCount: 0,
      byteSize: 0,
      lineCount: 0,
      warnings: [],
    };
  }

  const mergedDoc = document.implementation.createDocument(null, rootTagName, null);
  const targetRoot = mergedDoc.documentElement;

  let mergedCount = 0;
  let skippedCount = 0;

  for (const file of activeFiles) {
    if (!file.isValid) {
      skippedCount++;
      warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'XML không hợp lệ'}`);
      continue;
    }

    const { doc, errorMessage } = parseXmlDocument(file.rawContent);
    if (!doc || !doc.documentElement) {
      skippedCount++;
      warnings.push(`Bỏ qua "${file.name}": ${errorMessage ?? 'Không thể đọc XML'}`);
      continue;
    }

    if (options.includeSourceComment) {
      const comment = mergedDoc.createComment(` Source: ${sanitizeComment(file.name)} `);
      targetRoot.appendChild(comment);
    }

    if (options.mode === 'wrap-roots') {
      const imported = mergedDoc.importNode(doc.documentElement, true);
      targetRoot.appendChild(imported);
    } else {
      const children = Array.from(doc.documentElement.childNodes);
      for (const child of children) {
        if (child.nodeType === 3 && !(child.nodeValue ?? '').trim()) {
          continue;
        }
        const imported = mergedDoc.importNode(child, true);
        targetRoot.appendChild(imported);
      }
    }

    mergedCount++;
  }

  if (mergedCount === 0) {
    return {
      xml: '',
      mergedCount: 0,
      skippedCount,
      byteSize: 0,
      lineCount: 0,
      warnings,
    };
  }

  const indentUnit = ' '.repeat(options.indentSize);
  const body =
    options.formatMode === 'pretty'
      ? serializeNodePretty(targetRoot, indentUnit, 0)
      : serializeNodeCompact(targetRoot);

  const xml = options.includeDeclaration
    ? options.formatMode === 'pretty'
      ? `${XML_DECLARATION}\n${body}`
      : `${XML_DECLARATION}${body}`
    : body;

  const byteSize = new TextEncoder().encode(xml).length;
  const lineCount = xml ? xml.split('\n').length : 0;

  return {
    xml,
    mergedCount,
    skippedCount,
    byteSize,
    lineCount,
    warnings,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatVnd(rawAmount?: string): string | undefined {
  if (!rawAmount) return undefined;
  const parsed = Number(rawAmount);
  if (!Number.isFinite(parsed)) return rawAmount;
  return new Intl.NumberFormat('vi-VN').format(Math.round(parsed)) + ' ₫';
}
