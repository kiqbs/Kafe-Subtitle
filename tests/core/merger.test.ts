import { describe, expect, it } from 'vitest';
import { alignTracks, buildSweepLineSegments } from '../../src/core/merger.js';
import type { SubtitleCue } from '../../src/types/subtitle.js';

describe('alignTracks', () => {
  it('snaps start and end boundaries within ±450ms tolerance to avoid flicker', () => {
    const en: SubtitleCue[] = [{ startMs: 1000, endMs: 4000, text: 'Hello there' }];
    const pt: SubtitleCue[] = [{ startMs: 1250, endMs: 4300, text: 'Olá' }];

    const aligned = alignTracks(en, pt, 450);

    expect(aligned.en[0]?.startMs).toBe(1000);
    expect(aligned.ptBr[0]?.startMs).toBe(1000);
    expect(aligned.en[0]?.endMs).toBe(4300);
    expect(aligned.ptBr[0]?.endMs).toBe(4300);
  });

  it('handles 1-to-N split by snapping only outer edges within tolerance', () => {
    const en: SubtitleCue[] = [
      { startMs: 10000, endMs: 15000, text: 'One long English sentence.' },
    ];
    const pt: SubtitleCue[] = [
      { startMs: 10150, endMs: 12400, text: 'Primeira parte em PT.' },
      { startMs: 12500, endMs: 15200, text: 'Segunda parte em PT.' },
    ];

    const aligned = alignTracks(en, pt, 450);

    // Outer edges snapped
    expect(aligned.en[0]?.startMs).toBe(10000);
    expect(aligned.ptBr[0]?.startMs).toBe(10000);
    expect(aligned.en[0]?.endMs).toBe(15200);
    expect(aligned.ptBr[1]?.endMs).toBe(15200);

    // Inner split preserved
    expect(aligned.ptBr[0]?.endMs).toBe(12400);
    expect(aligned.ptBr[1]?.startMs).toBe(12500);
  });

  it('preserves single-language exclusive cues without distortion', () => {
    const en: SubtitleCue[] = [{ startMs: 1000, endMs: 3000, text: 'English only' }];
    const pt: SubtitleCue[] = [{ startMs: 8000, endMs: 10000, text: 'Placa traduzida' }];

    const aligned = alignTracks(en, pt, 450);
    expect(aligned.en[0]).toEqual(en[0]);
    expect(aligned.ptBr[0]).toEqual(pt[0]);
  });
});

describe('buildSweepLineSegments', () => {
  it('produces non-overlapping sequential segments and drops micro-slices (<150ms)', () => {
    const en: SubtitleCue[] = [{ startMs: 1000, endMs: 5000, text: 'EN line' }];
    const pt: SubtitleCue[] = [
      { startMs: 1050, endMs: 3000, text: 'PT part 1' },
      { startMs: 3050, endMs: 5000, text: 'PT part 2' },
    ];

    const segments = buildSweepLineSegments({ en, ptBr: pt }, 150);

    // The 50ms micro-slices (1000-1050 and 3000-3050) are dropped
    expect(segments).toEqual([
      { startMs: 1050, endMs: 3000, enText: 'EN line', ptBrText: 'PT part 1' },
      { startMs: 3050, endMs: 5000, enText: 'EN line', ptBrText: 'PT part 2' },
    ]);
  });
});
