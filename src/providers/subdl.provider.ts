import { unzipSync } from 'fflate';
import type {
  SubtitleCandidate,
  SubtitleLanguage,
  SubtitleSearchQuery,
} from '../types/subtitle.js';
import type { FetchLike, SubtitleProvider } from './provider.interface.js';

export interface SubDlConfig {
  apiKey?: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}

interface SubDlSearchResponse {
  status?: boolean;
  subtitles?: Array<{
    release_name?: string;
    name?: string;
    lang?: string;
    language?: string;
    url?: string;
    hi?: boolean;
    sd_id?: number;
  }>;
}

const SUBDL_API_URL = 'https://api.subdl.com/api/v1/subtitles';
const SUBDL_DOWNLOAD_BASE = 'https://dl.subdl.com';
const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024; // 5 MB safety limit against oversized archives / zip bombs

function resolveSafeSubDlUrl(rawUrl: string): string | null {
  try {
    const candidate = rawUrl.startsWith('http')
      ? new URL(rawUrl)
      : new URL(`${SUBDL_DOWNLOAD_BASE}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`);

    if (candidate.protocol !== 'https:') {
      return null;
    }

    const host = candidate.hostname.toLowerCase();
    if (host !== 'subdl.com' && !host.endsWith('.subdl.com')) {
      return null;
    }

    return candidate.toString();
  } catch {
    return null;
  }
}

function mapSubDlLanguage(lang: string | undefined): SubtitleLanguage | null {
  if (!lang) return null;
  const normalized = lang.toLowerCase().trim();
  if (normalized === 'english' || normalized === 'en') {
    return 'en';
  }
  if (
    normalized === 'brazillian_portuguese' ||
    normalized === 'brazilian_portuguese' ||
    normalized === 'brazilian portuguese' ||
    normalized === 'br_pt' ||
    normalized === 'pt-br' ||
    normalized === 'pb'
  ) {
    return 'pt-br';
  }
  return null;
}

function isZipBuffer(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/**
 * Extracts the best matching .srt file from a SubDL zip archive in memory.
 */
export function extractSrtFromZip(zipBuffer: Buffer, preferredHint?: string): Buffer {
  if (zipBuffer.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error('SubDL zip archive exceeds maximum allowed size');
  }

  const entries = unzipSync(new Uint8Array(zipBuffer), {
    filter: (file) =>
      file.name.toLowerCase().endsWith('.srt') &&
      !file.name.startsWith('__MACOSX/') &&
      file.originalSize <= MAX_DOWNLOAD_BYTES,
  });
  const srtNames = Object.keys(entries);

  if (srtNames.length === 0) {
    throw new Error('No .srt file found inside SubDL zip archive');
  }

  if (srtNames.length === 1) {
    return Buffer.from(entries[srtNames[0]!]!);
  }

  const normalizedHint = preferredHint?.toLowerCase() ?? '';
  let bestName = srtNames[0]!;
  let bestScore = -1;

  for (const name of srtNames) {
    const lowerName = name.toLowerCase();
    const size = entries[name]?.byteLength ?? 0;
    let score = 0;

    if (normalizedHint && lowerName.includes(normalizedHint)) {
      score += 100;
    }

    // Prefer larger .srt files over tiny sample/forced files as a tiebreaker
    score += Math.min(size / 1000, 50);

    if (score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }

  return Buffer.from(entries[bestName]!);
}

export class SubDlProvider implements SubtitleProvider {
  public readonly name = 'subdl' as const;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchLike;

  constructor(config: SubDlConfig) {
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  public isEnabled(): boolean {
    return Boolean(this.apiKey);
  }

  private async searchLanguage(
    query: SubtitleSearchQuery,
    languageCode: 'EN' | 'BR_PT',
  ): Promise<SubtitleCandidate[]> {
    const params = new URLSearchParams();
    params.set('api_key', this.apiKey!);
    params.set('imdb_id', query.imdbId);
    params.set('languages', languageCode);
    params.set('subs_per_page', '30');
    params.set('type', query.type === 'series' ? 'tv' : 'movie');

    if (query.type === 'series') {
      if (query.season !== undefined) params.set('season_number', String(query.season));
      if (query.episode !== undefined) params.set('episode_number', String(query.episode));
    }

    const url = `${SUBDL_API_URL}?${params.toString()}`;
    const response = await this.fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`SubDL search (${languageCode}) failed with status ${response.status}`);
    }

    const payload = (await response.json()) as SubDlSearchResponse;
    if (payload.status === false) {
      return [];
    }

    const candidates: SubtitleCandidate[] = [];

    for (const sub of payload.subtitles ?? []) {
      const language = mapSubDlLanguage(sub.lang ?? sub.language);
      if (!language || !sub.url) continue;

      const downloadUrl = resolveSafeSubDlUrl(sub.url);
      if (!downloadUrl) continue;

      candidates.push({
        provider: 'subdl',
        language,
        providerFileId: String(sub.sd_id ?? sub.url),
        downloadUrl,
        releaseName: sub.release_name || sub.name || sub.url,
        hashMatch: false,
        hearingImpaired: Boolean(sub.hi),
        downloadCount: 0,
      });
    }

    return candidates;
  }

  public async search(query: SubtitleSearchQuery): Promise<SubtitleCandidate[]> {
    if (!this.isEnabled()) return [];

    // Query EN and BR_PT in parallel so popular titles never starve BR_PT results
    const settled = await Promise.allSettled([
      this.searchLanguage(query, 'EN'),
      this.searchLanguage(query, 'BR_PT'),
    ]);

    const candidates: SubtitleCandidate[] = [];
    let firstError: unknown;

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        candidates.push(...outcome.value);
      } else if (firstError === undefined) {
        firstError = outcome.reason;
      }
    }

    if (candidates.length === 0 && firstError !== undefined) {
      throw firstError;
    }

    return candidates;
  }

  public async download(candidate: SubtitleCandidate): Promise<Buffer> {
    if (!candidate.downloadUrl) {
      throw new Error('SubDL candidate is missing downloadUrl');
    }

    const safeUrl = resolveSafeSubDlUrl(candidate.downloadUrl);
    if (!safeUrl) {
      throw new Error('SubDL candidate has an untrusted downloadUrl');
    }

    const response = await this.fetchFn(safeUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`SubDL file download failed (${response.status})`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_DOWNLOAD_BYTES) {
      throw new Error('SubDL downloaded file exceeds maximum allowed size');
    }
    if (isZipBuffer(buffer)) {
      return extractSrtFromZip(buffer, candidate.releaseName);
    }

    return buffer;
  }
}
