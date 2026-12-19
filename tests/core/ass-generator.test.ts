import { describe, expect, it } from 'vitest';
import { DEFAULT_ASS_STYLE, formatAssTimestamp, generateAss } from '../../src/core/ass-generator.js';

describe('ass-generator', () => {
  it('formats ASS timestamps in H:MM:SS.cc', () => {
    expect(formatAssTimestamp(0)).toBe('0:00:00.00');
    expect(formatAssTimestamp(3_661_250)).toBe('1:01:01.25');
  });

  it('generates PTBR (yellow) and EN (white) styles and bumps EN MarginV for 2-line PTBR cues', () => {
    const ass = generateAss(
      {
        en: [
          { startMs: 1000, endMs: 3000, text: '<i>Single line</i>' },
          { startMs: 5000, endMs: 8000, text: 'Above two-line PT' },
        ],
        ptBr: [
          { startMs: 1000, endMs: 3000, text: 'Uma linha' },
          { startMs: 5000, endMs: 8000, text: 'Primeira linha\nSegunda linha' },
        ],
      },
      DEFAULT_ASS_STYLE,
    );

    expect(ass).toContain('Style: PTBR,Arial,54,&H0000FFFF');
    expect(ass).toContain('Style: EN,Arial,46,&H00FFFFFF');

    // First EN cue uses default MarginV (0 in event column -> inherits Style MarginV=115)
    expect(ass).toContain('Dialogue: 1,0:00:01.00,0:00:03.00,EN,,0,0,0,,{\\i1}Single line{\\i0}');

    // Second EN cue bumps MarginV to 115 + 60 = 175 because concurrent PT-BR has 2 lines
    expect(ass).toContain('Dialogue: 1,0:00:05.00,0:00:08.00,EN,,0,0,175,,Above two-line PT');
    expect(ass).toContain('Dialogue: 0,0:00:05.00,0:00:08.00,PTBR,,0,0,0,,Primeira linha\\NSegunda linha');
  });

  it('skips degenerate cues shorter than 10ms so Start never equals End', () => {
    const ass = generateAss(
      {
        en: [{ startMs: 1000, endMs: 1005, text: 'Too short' }],
        ptBr: [{ startMs: 2000, endMs: 3000, text: 'Válido' }],
      },
      DEFAULT_ASS_STYLE,
    );

    expect(ass).not.toContain('Too short');
    expect(ass).toContain('Válido');
  });
});
