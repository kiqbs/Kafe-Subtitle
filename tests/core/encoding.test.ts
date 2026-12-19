import { describe, expect, it } from 'vitest';
import iconv from 'iconv-lite';
import { decodeSubtitleBuffer } from '../../src/core/encoding.js';

describe('decodeSubtitleBuffer', () => {
  it('decodes UTF-8 with Portuguese accents cleanly', () => {
    const input = '1\r\n00:00:01,000 --> 00:00:03,000\r\nNão é possível, coração!\r\n';
    const decoded = decodeSubtitleBuffer(Buffer.from(input, 'utf8'));
    expect(decoded).toBe('1\n00:00:01,000 --> 00:00:03,000\nNão é possível, coração!\n');
  });

  it('strips UTF-8 BOM', () => {
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const body = Buffer.from('Olá, mundo!', 'utf8');
    const decoded = decodeSubtitleBuffer(Buffer.concat([bom, body]));
    expect(decoded).toBe('Olá, mundo!');
  });

  it('decodes Windows-1252 / ISO-8859-1 PT-BR subtitles without breaking accents', () => {
    const ptText = '1\r\n00:00:01,000 --> 00:00:04,000\r\nVocê está bem? Ação, emoção e café!\r\n';
    const win1252Buffer = iconv.encode(ptText, 'win1252');
    const decoded = decodeSubtitleBuffer(win1252Buffer);
    expect(decoded).toContain('Você está bem? Ação, emoção e café!');
    expect(decoded).not.toContain('\r');
  });

  it('returns empty string for empty buffer', () => {
    expect(decodeSubtitleBuffer(Buffer.alloc(0))).toBe('');
  });
});
