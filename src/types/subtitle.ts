export type SubtitleLanguage = 'en' | 'pt-br';

export type SubtitleFormat = 'ass' | 'srt';

export type ProviderName = 'opensubtitles' | 'subdl';

export interface SubtitleSearchQuery {
  imdbId: string;
  type: 'movie' | 'series';
  season?: number;
  episode?: number;
  videoHash?: string;
  videoSize?: number;
  filename?: string;
}

export interface SubtitleCandidate {
  provider: ProviderName;
  language: SubtitleLanguage;
  /** Provider-specific identifier used for on-demand download */
  providerFileId: string;
  /** Optional direct download URL (e.g., SubDL zip URL) */
  downloadUrl?: string;
  /** Human-readable release name or filename */
  releaseName: string;
  /** Whether the provider reported an exact OpenSubtitles moviehash match */
  hashMatch: boolean;
  /** Hearing-impaired subtitle flag */
  hearingImpaired: boolean;
  /** Download popularity count if provided */
  downloadCount: number;
  /** FPS if known (e.g., 23.976, 25) */
  fps?: number;
}

export interface SubtitleCue {
  startMs: number;
  endMs: number;
  /** Multi-line text normalized with '\n' */
  text: string;
}

export interface AlignedTracks {
  en: SubtitleCue[];
  ptBr: SubtitleCue[];
}

export interface RankedSubtitlePair {
  pairId: string;
  en: SubtitleCandidate;
  ptBr: SubtitleCandidate;
  score: number;
  matchReason: string;
}

export interface AssStyleConfig {
  fontName: string;
  ptFontSize: number;
  enFontSize: number;
  ptPrimaryColor: string;
  enPrimaryColor: string;
  ptMarginV: number;
  enBaseMarginV: number;
  enLineStepV: number;
}
