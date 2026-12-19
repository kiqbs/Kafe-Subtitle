import chardet from 'chardet';
import iconv from 'iconv-lite';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

function hasUtf8Bom(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
}

function hasUtf16LeBom(buffer: Buffer): boolean {
  return buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe;
}

function hasUtf16BeBom(buffer: Buffer): boolean {
  return buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff;
}

function normalizeLineEndings(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function resolveIconvEncoding(detected: string | null): string {
  if (!detected) return 'win1252';
  const normalized = detected.toLowerCase().trim();

  if (
    normalized === 'iso-8859-1' ||
    normalized === 'iso-8859-2' ||
    normalized === 'windows-1252' ||
    normalized === 'cp1252' ||
    normalized === 'ascii'
  ) {
    return 'win1252';
  }

  if (iconv.encodingExists(normalized)) {
    return normalized;
  }

  return 'win1252';
}

/**
 * Decodes a raw subtitle buffer safely into a UTF-8 string with normalized '\n' line endings.
 * Handles UTF-8 (with or without BOM), UTF-16, and Windows-1252 / ISO-8859-1 (common in PT-BR SRTs).
 */
export function decodeSubtitleBuffer(buffer: Buffer): string {
  if (buffer.length === 0) {
    return '';
  }

  if (hasUtf16LeBom(buffer)) {
    return normalizeLineEndings(iconv.decode(buffer, 'utf16-le'));
  }

  if (hasUtf16BeBom(buffer)) {
    return normalizeLineEndings(iconv.decode(buffer, 'utf16-be'));
  }

  const slice = hasUtf8Bom(buffer) ? buffer.subarray(3) : buffer;

  try {
    return normalizeLineEndings(UTF8_DECODER.decode(slice));
  } catch {
    const detected = chardet.detect(buffer);
    const encoding = resolveIconvEncoding(detected);
    return normalizeLineEndings(iconv.decode(buffer, encoding));
  }
}
