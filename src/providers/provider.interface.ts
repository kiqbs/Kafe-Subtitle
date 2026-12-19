import type {
  ProviderName,
  SubtitleCandidate,
  SubtitleSearchQuery,
} from '../types/subtitle.js';

export interface SubtitleProvider {
  readonly name: ProviderName;
  isEnabled(): boolean;
  search(query: SubtitleSearchQuery): Promise<SubtitleCandidate[]>;
  download(candidate: SubtitleCandidate): Promise<Buffer>;
}

export type FetchLike = typeof fetch;
