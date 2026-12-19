import type { SubtitleCue } from '../types/subtitle.js';

const TIMESTAMP_REGEX =
  /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function parseMilliseconds(raw: string): number {
  if (raw.length === 1) return Number(raw) * 100;
  if (raw.length === 2) return Number(raw) * 10;
  return Number(raw.slice(0, 3));
}

function toMs(hours: string, minutes: string, seconds: string, ms: string): number {
  return (
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1_000 +
    parseMilliseconds(ms)
  );
}

/**
 * Sanitizes subtitle cue text:
 * - Removes legacy ASS override tags (e.g. {\an8}, {\pos(...)}) that would break dual layout
 * - Strips <font ...> wrappers while keeping basic <i>, <b>, <u> tags
 * - Trims each line and collapses empty lines
 */
export function sanitizeCueText(rawText: string): string {
  const cleaned = rawText
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?font[^>]*>/gi, '')
    .replace(/<\/?span[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(?!\/?(?:i|b|u)\b)[^>]+>/gi, '');

  const lines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return lines.join('\n');
}

/**
 * Parses SRT text into sorted, sanitized cues with internal self-overlaps resolved.
 */
export function parseSrt(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) continue;

    let tsIndex = -1;
    let match: RegExpMatchArray | null = null;

    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      const line = lines[i];
      if (!line) continue;
      const m = line.match(TIMESTAMP_REGEX);
      if (m) {
        tsIndex = i;
        match = m;
        break;
      }
    }

    if (!match || tsIndex === -1) continue;

    const startMs = toMs(match[1]!, match[2]!, match[3]!, match[4]!);
    const endMs = toMs(match[5]!, match[6]!, match[7]!, match[8]!);

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }

    const rawText = lines.slice(tsIndex + 1).join('\n');
    const text = sanitizeCueText(rawText);
    if (!text) continue;

    cues.push({ startMs, endMs, text });
  }

  cues.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  // Resolve internal self-overlaps within the same language track
  const resolved: SubtitleCue[] = [];
  for (const cue of cues) {
    const prev = resolved[resolved.length - 1];
    if (prev && prev.endMs > cue.startMs) {
      if (cue.startMs > prev.startMs) {
        prev.endMs = cue.startMs;
      } else {
        // Exact same startMs: combine text into the previous cue and extend endMs
        if (!prev.text.includes(cue.text)) {
          prev.text = `${prev.text}\n${cue.text}`;
        }
        prev.endMs = Math.max(prev.endMs, cue.endMs);
        continue;
      }
    }
    resolved.push({ ...cue });
  }

  return resolved.filter((cue) => cue.endMs > cue.startMs);
}
