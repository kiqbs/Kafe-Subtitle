import type { AlignedTracks, SubtitleCue } from '../types/subtitle.js';

export interface MergedSegment {
  startMs: number;
  endMs: number;
  enText?: string;
  ptBrText?: string;
}

function intervalsInteract(a: SubtitleCue, b: SubtitleCue, toleranceMs: number): boolean {
  return a.startMs <= b.endMs + toleranceMs && b.startMs <= a.endMs + toleranceMs;
}

/**
 * Aligns EN and PT-BR subtitle tracks using a tolerance window (default 450ms).
 * - Snaps start boundaries within ±toleranceMs to the earliest start (clamped to avoid self-overlaps).
 * - Snaps end boundaries within ±toleranceMs to the latest end (clamped to next cue's start).
 * - Preserves independent tracks for 1-to-N overlaps and single-language cues.
 */
export function alignTracks(
  enCues: readonly SubtitleCue[],
  ptBrCues: readonly SubtitleCue[],
  toleranceMs = 450,
): AlignedTracks {
  const en = enCues.map((c) => ({ ...c }));
  const ptBr = ptBrCues.map((c) => ({ ...c }));

  if (toleranceMs <= 0 || en.length === 0 || ptBr.length === 0) {
    return { en, ptBr };
  }

  let ptCursor = 0;

  for (let i = 0; i < en.length; i++) {
    const enCue = en[i]!;
    const prevEnEnd = i > 0 ? en[i - 1]!.endMs : 0;
    const nextEnStart = i + 1 < en.length ? en[i + 1]!.startMs : Number.POSITIVE_INFINITY;

    while (ptCursor < ptBr.length && ptBr[ptCursor]!.endMs < enCue.startMs - toleranceMs) {
      ptCursor++;
    }

    for (let j = ptCursor; j < ptBr.length; j++) {
      const ptCue = ptBr[j]!;
      if (ptCue.startMs > enCue.endMs + toleranceMs) {
        break;
      }

      if (!intervalsInteract(enCue, ptCue, toleranceMs)) {
        continue;
      }

      const prevPtEnd = j > 0 ? ptBr[j - 1]!.endMs : 0;
      const nextPtStart = j + 1 < ptBr.length ? ptBr[j + 1]!.startMs : Number.POSITIVE_INFINITY;

      // Snap start times if within tolerance window
      if (Math.abs(enCue.startMs - ptCue.startMs) <= toleranceMs) {
        const minAllowedStart = Math.max(prevEnEnd, prevPtEnd);
        const snappedStart = Math.max(minAllowedStart, Math.min(enCue.startMs, ptCue.startMs));
        if (snappedStart < enCue.endMs && snappedStart < ptCue.endMs) {
          enCue.startMs = snappedStart;
          ptCue.startMs = snappedStart;
        }
      }

      // Snap end times if within tolerance window
      if (Math.abs(enCue.endMs - ptCue.endMs) <= toleranceMs) {
        const maxAllowedEnd = Math.min(nextEnStart, nextPtStart);
        const snappedEnd = Math.min(maxAllowedEnd, Math.max(enCue.endMs, ptCue.endMs));
        if (snappedEnd > enCue.startMs && snappedEnd > ptCue.startMs) {
          enCue.endMs = snappedEnd;
          ptCue.endMs = snappedEnd;
        }
      }
    }
  }

  return { en, ptBr };
}

function findActiveCue(cues: readonly SubtitleCue[], midpointMs: number): SubtitleCue | undefined {
  let low = 0;
  let high = cues.length - 1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const cue = cues[mid]!;
    if (midpointMs < cue.startMs) {
      high = mid - 1;
    } else if (midpointMs >= cue.endMs) {
      low = mid + 1;
    } else {
      return cue;
    }
  }

  return undefined;
}

/**
 * Converts aligned EN + PT-BR tracks into strictly non-overlapping sequential segments
 * using a sweep-line over all unique event boundaries, filtering out micro-slices (< minSliceMs)
 * to avoid visual flicker in SRT fallback players.
 */
export function buildSweepLineSegments(
  aligned: AlignedTracks,
  minSliceMs = 150,
): MergedSegment[] {
  const boundarySet = new Set<number>();

  for (const cue of aligned.en) {
    boundarySet.add(cue.startMs);
    boundarySet.add(cue.endMs);
  }
  for (const cue of aligned.ptBr) {
    boundarySet.add(cue.startMs);
    boundarySet.add(cue.endMs);
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  if (boundaries.length < 2) {
    return [];
  }

  const rawSegments: MergedSegment[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const startMs = boundaries[i]!;
    const endMs = boundaries[i + 1]!;
    const duration = endMs - startMs;

    if (duration <= 0) continue;

    const midpoint = startMs + duration / 2;
    const enCue = findActiveCue(aligned.en, midpoint);
    const ptCue = findActiveCue(aligned.ptBr, midpoint);

    if (!enCue && !ptCue) continue;
    if (duration < minSliceMs) continue;

    const prev = rawSegments[rawSegments.length - 1];
    if (
      prev &&
      prev.enText === enCue?.text &&
      prev.ptBrText === ptCue?.text &&
      startMs - prev.endMs <= 50
    ) {
      prev.endMs = endMs;
      continue;
    }

    rawSegments.push({
      startMs,
      endMs,
      enText: enCue?.text,
      ptBrText: ptCue?.text,
    });
  }

  return rawSegments;
}
