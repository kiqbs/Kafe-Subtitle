import type { AlignedTracks } from '../types/subtitle.js';
import { buildSweepLineSegments } from './merger.js';

/**
 * Formats milliseconds into standard SRT timestamp format: HH:MM:SS,mmm.
 */
export function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const millis = clamped % 1000;
  const totalSeconds = Math.floor(clamped / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

/**
 * Generates a fallback SubRip (.srt) subtitle file from aligned EN & PT-BR tracks
 * using sweep-line segmentation so timestamps are strictly sequential and non-overlapping.
 */
export function generateSrt(aligned: AlignedTracks, minSliceMs = 150): string {
  const segments = buildSweepLineSegments(aligned, minSliceMs);
  const blocks: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const lines: string[] = [];
    if (seg.enText) lines.push(seg.enText);
    if (seg.ptBrText) lines.push(seg.ptBrText);

    if (lines.length === 0) continue;

    blocks.push(
      `${i + 1}\n${formatSrtTimestamp(seg.startMs)} --> ${formatSrtTimestamp(seg.endMs)}\n${lines.join('\n')}`,
    );
  }

  return `${blocks.join('\n\n')}\n`;
}
