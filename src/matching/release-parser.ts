export interface ReleaseProfile {
  source?: string;
  resolution?: string;
  group?: string;
  tokens: Set<string>;
}

const SOURCE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:blu-?ray|bdrip|brrip|bdremux|remux)\b/i, 'bluray'],
  [/\b(?:web-?dl|webdl)\b/i, 'web-dl'],
  [/\b(?:web-?rip|webrip)\b/i, 'webrip'],
  [/\b(?:hdtv|pdtv)\b/i, 'hdtv'],
  [/\b(?:dvdrip|dvd)\b/i, 'dvd'],
];

const RESOLUTION_REGEX = /\b(2160p|4k|1080p|720p|480p)\b/i;

const STOP_WORDS = new Set([
  'srt',
  'ass',
  'sub',
  'mkv',
  'mp4',
  'avi',
  'en',
  'eng',
  'pt',
  'ptbr',
  'br',
  'pob',
  'por',
  'x264',
  'x265',
  'h264',
  'h265',
  'hevc',
  'aac',
  'ac3',
  'ddp5',
  'dd5',
  '10bit',
  'hdr',
  'dv',
]);

/**
 * Extracts normalized release metadata (source, resolution, release group, and general tokens)
 * from a video filename or subtitle release name.
 */
export function parseReleaseName(raw: string): ReleaseProfile {
  const cleaned = raw.replace(/\.(srt|ass|mkv|mp4|avi|zip)$/i, '').trim();

  let source: string | undefined;
  for (const [pattern, label] of SOURCE_PATTERNS) {
    if (pattern.test(cleaned)) {
      source = label;
      break;
    }
  }

  const resMatch = cleaned.match(RESOLUTION_REGEX);
  const resolution = resMatch?.[1]?.toLowerCase() === '4k' ? '2160p' : resMatch?.[1]?.toLowerCase();

  // Extract trailing release group after final hyphen (e.g., "-SPARKS", "-FLUX", "-NTb")
  let group: string | undefined;
  const groupMatch = cleaned.match(/-([a-z0-9]{2,16})(?:\[.*\])?$/i);
  if (groupMatch?.[1]) {
    const candidate = groupMatch[1].toLowerCase();
    if (!STOP_WORDS.has(candidate) && candidate !== 'dl' && candidate !== 'rip') {
      group = candidate;
    }
  }

  const tokens = new Set<string>();
  for (const token of cleaned.toLowerCase().split(/[^a-z0-9]+/)) {
    if (token.length >= 2 && !STOP_WORDS.has(token)) {
      tokens.add(token);
    }
  }

  return { source, resolution, group, tokens };
}

/**
 * Computes a similarity score (0..40) between two parsed release profiles.
 */
export function computeReleaseSimilarity(a: ReleaseProfile, b: ReleaseProfile): number {
  let score = 0;

  if (a.group && b.group && a.group === b.group) {
    score += 20;
  }

  if (a.source && b.source && a.source === b.source) {
    score += 10;
  }

  if (a.resolution && b.resolution && a.resolution === b.resolution) {
    score += 5;
  }

  // Jaccard-like bonus on remaining tokens
  if (a.tokens.size > 0 && b.tokens.size > 0) {
    let shared = 0;
    for (const token of a.tokens) {
      if (b.tokens.has(token)) shared++;
    }
    const union = a.tokens.size + b.tokens.size - shared;
    if (union > 0) {
      score += Math.round((shared / union) * 5);
    }
  }

  return Math.min(score, 40);
}
