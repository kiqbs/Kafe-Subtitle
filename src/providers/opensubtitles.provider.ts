import type {
  SubtitleCandidate,
  SubtitleLanguage,
  SubtitleSearchQuery,
} from '../types/subtitle.js';
import type { FetchLike, SubtitleProvider } from './provider.interface.js';

export interface OpenSubtitlesConfig {
  apiKey?: string;
  username?: string;
  password?: string;
  userAgent: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}

interface OsSearchResponse {
  data?: Array<{
    attributes?: {
      language?: string;
      release?: string;
      download_count?: number;
      hearing_impaired?: boolean;
      moviehash_match?: boolean;
      fps?: number;
      files?: Array<{
        file_id?: number;
        file_name?: string;
      }>;
    };
  }>;
}

interface OsLoginResponse {
  token?: string;
  base_url?: string;
}

interface OsDownloadResponse {
  link?: string;
}

const DEFAULT_BASE_URL = 'https://api.opensubtitles.com/api/v1';

function mapOsLanguage(lang: string | undefined): SubtitleLanguage | null {
  if (!lang) return null;
  const normalized = lang.toLowerCase();
  if (normalized === 'en') return 'en';
  if (normalized === 'pt-br' || normalized === 'pb' || normalized === 'pob') return 'pt-br';
  return null;
}

function stripImdbPrefix(imdbId: string): string {
  return imdbId.replace(/^tt/i, '');
}

export class OpenSubtitlesProvider implements SubtitleProvider {
  public readonly name = 'opensubtitles' as const;
  private readonly apiKey?: string;
  private readonly username?: string;
  private readonly password?: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: FetchLike;

  private authToken?: string;
  private apiBaseUrl = DEFAULT_BASE_URL;
  private tokenExpiresAt = 0;
  private loginPromise?: Promise<void>;

  constructor(config: OpenSubtitlesConfig) {
    this.apiKey = config.apiKey;
    this.username = config.username;
    this.password = config.password;
    this.userAgent = config.userAgent;
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  public isEnabled(): boolean {
    return Boolean(this.apiKey);
  }

  private buildHeaders(includeAuth = false): Record<string, string> {
    const headers: Record<string, string> = {
      'Api-Key': this.apiKey ?? '',
      'User-Agent': this.userAgent,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (includeAuth && this.authToken) {
      headers.Authorization = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  private async ensureAuthToken(): Promise<void> {
    if (!this.username || !this.password) return;
    if (this.authToken && Date.now() < this.tokenExpiresAt) return;

    if (this.loginPromise) {
      return this.loginPromise;
    }

    this.loginPromise = (async () => {
      const response = await this.fetchFn(`${DEFAULT_BASE_URL}/login`, {
        method: 'POST',
        headers: this.buildHeaders(false),
        body: JSON.stringify({
          username: this.username,
          password: this.password,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        return;
      }

      const data = (await response.json()) as OsLoginResponse;
      if (data.token) {
        this.authToken = data.token;
        // Refresh token every 12 hours
        this.tokenExpiresAt = Date.now() + 12 * 60 * 60 * 1000;
      }
      if (data.base_url) {
        const cleanHost = data.base_url.replace(/^https?:\/\//, '').replace(/\/+$/, '');
        this.apiBaseUrl = `https://${cleanHost}/api/v1`;
      }
    })().finally(() => {
      this.loginPromise = undefined;
    });

    return this.loginPromise;
  }

  private async searchLanguage(
    query: SubtitleSearchQuery,
    languageCode: 'en' | 'pt-br',
  ): Promise<SubtitleCandidate[]> {
    const params = new URLSearchParams();
    params.set('imdb_id', stripImdbPrefix(query.imdbId));
    params.set('languages', languageCode);
    params.set('order_by', 'download_count');
    params.set('order_direction', 'desc');

    if (query.type === 'series') {
      if (query.season !== undefined) params.set('season_number', String(query.season));
      if (query.episode !== undefined) params.set('episode_number', String(query.episode));
    }

    if (query.videoHash) {
      params.set('moviehash', query.videoHash);
      params.set('moviehash_match', 'include');
    }

    const url = `${this.apiBaseUrl}/subtitles?${params.toString()}`;
    const response = await this.fetchFn(url, {
      method: 'GET',
      headers: this.buildHeaders(false),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`OpenSubtitles search (${languageCode}) failed with status ${response.status}`);
    }

    const payload = (await response.json()) as OsSearchResponse;
    const candidates: SubtitleCandidate[] = [];

    for (const item of payload.data ?? []) {
      const attrs = item.attributes;
      if (!attrs) continue;

      const language = mapOsLanguage(attrs.language);
      const firstFile = attrs.files?.[0];
      if (!language || !firstFile?.file_id) continue;

      candidates.push({
        provider: 'opensubtitles',
        language,
        providerFileId: String(firstFile.file_id),
        releaseName: attrs.release || firstFile.file_name || `os-${firstFile.file_id}`,
        hashMatch: Boolean(attrs.moviehash_match),
        hearingImpaired: Boolean(attrs.hearing_impaired),
        downloadCount: attrs.download_count ?? 0,
        fps: typeof attrs.fps === 'number' && attrs.fps > 0 ? attrs.fps : undefined,
      });
    }

    return candidates;
  }

  public async search(query: SubtitleSearchQuery): Promise<SubtitleCandidate[]> {
    if (!this.isEnabled()) return [];

    // Query EN and PT-BR in parallel so popular titles never starve PT-BR results on page 1
    const settled = await Promise.allSettled([
      this.searchLanguage(query, 'en'),
      this.searchLanguage(query, 'pt-br'),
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

  private async requestDownloadLink(fileId: number): Promise<Response> {
    return this.fetchFn(`${this.apiBaseUrl}/download`, {
      method: 'POST',
      headers: this.buildHeaders(true),
      body: JSON.stringify({ file_id: fileId }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  public async download(candidate: SubtitleCandidate): Promise<Buffer> {
    if (!this.isEnabled()) {
      throw new Error('OpenSubtitles provider is not configured');
    }

    await this.ensureAuthToken();

    const fileId = Number(candidate.providerFileId);
    let dlMetaResponse = await this.requestDownloadLink(fileId);

    // If token expired prematurely, invalidate and retry login once
    if (dlMetaResponse.status === 401 && this.authToken && this.username && this.password) {
      this.authToken = undefined;
      this.tokenExpiresAt = 0;
      await this.ensureAuthToken();
      dlMetaResponse = await this.requestDownloadLink(fileId);
    }

    if (!dlMetaResponse.ok) {
      throw new Error(`OpenSubtitles download link request failed (${dlMetaResponse.status})`);
    }

    const meta = (await dlMetaResponse.json()) as OsDownloadResponse;
    if (!meta.link) {
      throw new Error('OpenSubtitles did not return a download link');
    }

    const fileResponse = await this.fetchFn(meta.link, {
      method: 'GET',
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!fileResponse.ok) {
      throw new Error(`OpenSubtitles file download failed (${fileResponse.status})`);
    }

    const arrayBuffer = await fileResponse.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}
