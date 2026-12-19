import type { AlignedTracks, AssStyleConfig, SubtitleCue } from '../types/subtitle.js';

export const DEFAULT_ASS_STYLE: AssStyleConfig = {
  fontName: 'Arial',
  ptFontSize: 54,
  enFontSize: 46,
  ptPrimaryColor: '&H0000FFFF', // Yellow in ASS &HAABBGGRR
  enPrimaryColor: '&H00FFFFFF', // White in ASS &HAABBGGRR
  ptMarginV: 35,
  enBaseMarginV: 115,
  enLineStepV: 60,
};

/**
 * Formats milliseconds into ASS timestamp format: H:MM:SS.cc (centiseconds).
 */
export function formatAssTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalCentiseconds = Math.floor(clamped / 10);
  const cs = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Converts sanitized HTML inline tags (<i>, <b>, <u>) into ASS override tags
 * and escapes newlines as \N.
 */
export function formatAssText(text: string): string {
  return text
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/<i>/gi, '{\\i1}')
    .replace(/<\/i>/gi, '{\\i0}')
    .replace(/<b>/gi, '{\\b1}')
    .replace(/<\/b>/gi, '{\\b0}')
    .replace(/<u>/gi, '{\\u1}')
    .replace(/<\/u>/gi, '{\\u0}')
    .replace(/\n/g, '\\N');
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split('\n').length;
}

function computeDynamicEnMarginV(
  enCue: SubtitleCue,
  ptBrCues: readonly SubtitleCue[],
  style: AssStyleConfig,
): number {
  let maxConcurrentPtLines = 0;

  for (const ptCue of ptBrCues) {
    if (ptCue.endMs <= enCue.startMs) continue;
    if (ptCue.startMs >= enCue.endMs) break;

    const lines = countLines(ptCue.text);
    if (lines > maxConcurrentPtLines) {
      maxConcurrentPtLines = lines;
    }
  }

  if (maxConcurrentPtLines <= 1) {
    return style.enBaseMarginV;
  }

  return style.enBaseMarginV + (maxConcurrentPtLines - 1) * style.enLineStepV;
}

/**
 * Generates a styled Advanced SubStation Alpha (.ass) subtitle file from aligned EN & PT-BR tracks.
 * - PT-BR is rendered in Yellow at the bottom (Layer 0).
 * - EN is rendered in White directly above PT-BR (Layer 1) with dynamic MarginV when PT-BR spans 2+ lines.
 */
export function generateAss(
  aligned: AlignedTracks,
  style: AssStyleConfig = DEFAULT_ASS_STYLE,
): string {
  const header = [
    '[Script Info]',
    'Title: Kafe Subtitle Dual (EN + PT-BR)',
    'ScriptType: v4.00+',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    'PlayResX: 1920',
    'PlayResY: 1080',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: PTBR,${style.fontName},${style.ptFontSize},${style.ptPrimaryColor},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1.5,2,60,60,${style.ptMarginV},1`,
    `Style: EN,${style.fontName},${style.enFontSize},${style.enPrimaryColor},&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1.5,2,60,60,${style.enBaseMarginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  interface AssEvent {
    startMs: number;
    layer: number;
    line: string;
  }

  const events: AssEvent[] = [];

  for (const ptCue of aligned.ptBr) {
    if (ptCue.endMs - ptCue.startMs < 10) continue;
    const start = formatAssTimestamp(ptCue.startMs);
    const end = formatAssTimestamp(ptCue.endMs);
    if (start === end) continue;
    const text = formatAssText(ptCue.text);
    events.push({
      startMs: ptCue.startMs,
      layer: 0,
      line: `Dialogue: 0,${start},${end},PTBR,,0,0,0,,${text}`,
    });
  }

  for (const enCue of aligned.en) {
    if (enCue.endMs - enCue.startMs < 10) continue;
    const start = formatAssTimestamp(enCue.startMs);
    const end = formatAssTimestamp(enCue.endMs);
    if (start === end) continue;
    const text = formatAssText(enCue.text);
    const marginV = computeDynamicEnMarginV(enCue, aligned.ptBr, style);
    const marginVField = marginV === style.enBaseMarginV ? 0 : marginV;

    events.push({
      startMs: enCue.startMs,
      layer: 1,
      line: `Dialogue: 1,${start},${end},EN,,0,0,${marginVField},,${text}`,
    });
  }

  events.sort((a, b) => a.startMs - b.startMs || a.layer - b.layer);

  return `${header.join('\n')}\n${events.map((e) => e.line).join('\n')}\n`;
}
