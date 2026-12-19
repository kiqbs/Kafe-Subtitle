import { describe, expect, it } from 'vitest';
import { formatSrtTimestamp, generateSrt } from '../../src/core/srt-generator.js';

describe('srt-generator', () => {
  it('formats SRT timestamps in HH:MM:SS,mmm', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(3_661_255)).toBe('01:01:01,255');
  });

  it('generates clean fallback SRT with EN on top and PT-BR below', () => {
    const srt = generateSrt({
      en: [{ startMs: 1000, endMs: 3000, text: 'Hello' }],
      ptBr: [{ startMs: 1000, endMs: 3000, text: 'Olá' }],
    });

    expect(srt).toBe('1\n00:00:01,000 --> 00:00:03,000\nHello\nOlá\n');
  });
});
