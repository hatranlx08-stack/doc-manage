import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  inspectXmlFile,
  isValidXmlTagName,
  mergeXmlFiles,
  naturalCollator,
  parseXmlDocument,
  suggestRootTag,
} from './xmlMerger';
import type { MergeOptions } from '../types/xml';

const defaultOptions: MergeOptions = {
  mode: 'wrap-roots',
  rootTagName: 'DSHDon',
  includeDeclaration: true,
  formatMode: 'pretty',
  indentSize: 2,
  includeSourceComment: false,
};

describe('xmlMerger', () => {
  it('validates XML tag names properly', () => {
    expect(isValidXmlTagName('DSHDon')).toBe(true);
    expect(isValidXmlTagName('_Root_1')).toBe(true);
    expect(isValidXmlTagName('123Invalid')).toBe(false);
    expect(isValidXmlTagName('xmlReserved')).toBe(false);
    expect(isValidXmlTagName('Tag With Space')).toBe(false);
    expect(isValidXmlTagName('')).toBe(false);
  });

  it('parses valid and invalid XML files', () => {
    const valid = inspectXmlFile('1', 'a.xml', 30, '<Item><Name>A &amp; B</Name></Item>');
    expect(valid.isValid).toBe(true);
    expect(valid.rootTag).toBe('Item');
    expect(valid.childCount).toBe(1);

    const invalid = inspectXmlFile('2', 'bad.xml', 15, '<Item><Broken></Item>');
    expect(invalid.isValid).toBe(false);
    expect(invalid.rootTag).toBeNull();
    expect(invalid.errorMessage).toBeTruthy();
  });

  it('merges multiple XML files in wrap-roots mode and produces valid XML', () => {
    const f1 = inspectXmlFile('1', 'a.xml', 40, '<?xml version="1.0"?><Item id="1"><Name>Một &amp; Hai</Name></Item>');
    const f2 = inspectXmlFile('2', 'b.xml', 40, '<Item id="2"><Name>Ba</Name></Item>');

    const result = mergeXmlFiles([f1, f2], {
      ...defaultOptions,
      rootTagName: 'Items',
      includeSourceComment: true,
    });

    expect(result.mergedCount).toBe(2);
    expect(result.skippedCount).toBe(0);
    expect(result.xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(result.xml).toContain('<!-- Source: a.xml -->');
    expect(result.xml).toContain('<Name>Một &amp; Hai</Name>');

    const reparsed = parseXmlDocument(result.xml);
    expect(reparsed.errorMessage).toBeUndefined();
    expect(reparsed.doc?.documentElement.tagName).toBe('Items');
    expect(reparsed.doc?.documentElement.children.length).toBe(2);
  });

  it('merges children in merge-children mode', () => {
    const f1 = inspectXmlFile('1', 'a.xml', 40, '<List><Row>1</Row><Row>2</Row></List>');
    const f2 = inspectXmlFile('2', 'b.xml', 40, '<List><Row>3</Row></List>');

    const result = mergeXmlFiles([f1, f2], {
      ...defaultOptions,
      mode: 'merge-children',
      rootTagName: 'List',
      formatMode: 'minify',
    });

    expect(result.mergedCount).toBe(2);
    expect(result.xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><List><Row>1</Row><Row>2</Row><Row>3</Row></List>'
    );
  });

  it('sorts filenames naturally', () => {
    const names = ['invoice10.xml', 'invoice2.xml', 'invoice1.xml', 'invoice21.xml'];
    names.sort(naturalCollator.compare);
    expect(names).toEqual(['invoice1.xml', 'invoice2.xml', 'invoice10.xml', 'invoice21.xml']);
  });

  it('merges all 21 real invoice XML files in XML/ into a single valid XML document', () => {
    const xmlDir = path.resolve(process.cwd(), 'XML');
    const fileNames = fs
      .readdirSync(xmlDir)
      .filter((f) => f.toLowerCase().endsWith('.xml'))
      .sort(naturalCollator.compare);

    expect(fileNames.length).toBe(21);

    const items = fileNames.map((name, idx) => {
      const raw = fs.readFileSync(path.join(xmlDir, name), 'utf-8');
      return inspectXmlFile(String(idx), name, Buffer.byteLength(raw, 'utf-8'), raw);
    });

    expect(items.every((item) => item.isValid)).toBe(true);
    expect(suggestRootTag(items, 'wrap-roots')).toBe('DSHDon');

    const result = mergeXmlFiles(items, defaultOptions);
    expect(result.mergedCount).toBe(21);
    expect(result.skippedCount).toBe(0);
    expect(result.warnings).toEqual([]);

    const reparsed = parseXmlDocument(result.xml);
    expect(reparsed.errorMessage).toBeUndefined();
    expect(reparsed.doc?.documentElement.tagName).toBe('DSHDon');
    expect(reparsed.doc?.documentElement.children.length).toBe(21);
  });
});
