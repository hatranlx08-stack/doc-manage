import type { HtmlFileItem, HtmlMergeOptions, HtmlMergeResult } from '../types/merger';
import { stripBom } from './xmlMerger';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeComment(text: string): string {
  return text.replace(/--/g, '- -');
}

export function inspectHtmlFile(
  id: string,
  name: string,
  size: number,
  rawContent: string
): HtmlFileItem {
  const cleaned = stripBom(rawContent).trim();
  if (!cleaned) {
    return {
      id,
      name,
      size,
      rawContent,
      elementCount: 0,
      styleCount: 0,
      isValid: false,
      errorMessage: 'Tệp HTML trống.',
      selected: false,
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'text/html');
  const title = doc.title?.trim() || undefined;
  const elementCount = doc.body ? doc.body.querySelectorAll('*').length : 0;
  const styleCount = doc.querySelectorAll('style, link[rel="stylesheet"]').length;

  return {
    id,
    name,
    size,
    rawContent: cleaned,
    title,
    elementCount,
    styleCount,
    isValid: true,
    selected: true,
  };
}

export function mergeHtmlFiles(
  files: HtmlFileItem[],
  options: HtmlMergeOptions
): HtmlMergeResult {
  const activeFiles = files.filter((f) => f.selected);
  const warnings: string[] = [];

  if (activeFiles.length === 0) {
    return {
      html: '',
      mergedCount: 0,
      skippedCount: 0,
      byteSize: 0,
      lineCount: 0,
      warnings: [],
    };
  }

  const parser = new DOMParser();
  const styleSet = new Set<string>();
  const headStyles: string[] = [];
  const bodySections: string[] = [];

  let mergedCount = 0;
  let skippedCount = 0;

  for (const file of activeFiles) {
    if (!file.isValid) {
      skippedCount++;
      warnings.push(`Bỏ qua "${file.name}": ${file.errorMessage ?? 'HTML không hợp lệ'}`);
      continue;
    }

    const doc = parser.parseFromString(file.rawContent, 'text/html');

    if (options.preserveStyles) {
      const styleNodes = doc.head.querySelectorAll('style, link[rel="stylesheet"]');
      styleNodes.forEach((node) => {
        const serialized = node.outerHTML.trim();
        if (serialized && !styleSet.has(serialized)) {
          styleSet.add(serialized);
          headStyles.push(serialized);
        }
      });
    }

    const innerBody = doc.body ? doc.body.innerHTML.trim() : file.rawContent;
    const sectionParts: string[] = [];

    if (options.includeSourceComment) {
      sectionParts.push(`<!-- Source: ${sanitizeComment(file.name)} -->`);
    }

    sectionParts.push(`<section class="merged-html-section" data-source="${escapeHtml(file.name)}">\n${innerBody}\n</section>`);
    bodySections.push(sectionParts.join('\n'));
    mergedCount++;
  }

  if (mergedCount === 0) {
    return {
      html: '',
      mergedCount: 0,
      skippedCount,
      byteSize: 0,
      lineCount: 0,
      warnings,
    };
  }

  const separator = options.addDivider
    ? '\n\n<hr class="merged-html-divider" />\n\n'
    : '\n\n';
  const combinedBody = bodySections.join(separator);

  let html: string;
  if (options.mode === 'body-only') {
    html = combinedBody;
  } else {
    const title = escapeHtml(options.documentTitle.trim() || 'Merged HTML');
    const dividerStyle = options.addDivider
      ? '  <style>\n    .merged-html-divider { border: 0; border-top: 1px solid #cbd5e1; margin: 24px 0; }\n  </style>\n'
      : '';
    const extraHead =
      headStyles.length > 0
        ? headStyles.map((s) => `  ${s}`).join('\n') + '\n'
        : '';

    html =
      `<!DOCTYPE html>\n` +
      `<html lang="vi">\n` +
      `<head>\n` +
      `  <meta charset="UTF-8" />\n` +
      `  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n` +
      `  <title>${title}</title>\n` +
      `${extraHead}${dividerStyle}` +
      `</head>\n` +
      `<body>\n` +
      `${combinedBody}\n` +
      `</body>\n` +
      `</html>`;
  }

  const byteSize = new TextEncoder().encode(html).length;
  const lineCount = html ? html.split('\n').length : 0;

  return {
    html,
    mergedCount,
    skippedCount,
    byteSize,
    lineCount,
    warnings,
  };
}
