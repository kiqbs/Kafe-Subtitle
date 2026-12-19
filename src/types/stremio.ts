export type StremioContentType = 'movie' | 'series';

export interface StremioManifestResource {
  name: 'subtitles';
  types: StremioContentType[];
  idPrefixes?: string[];
}

export interface StremioManifest {
  id: string;
  version: string;
  name: string;
  description: string;
  logo?: string;
  resources: Array<'subtitles' | StremioManifestResource>;
  types: StremioContentType[];
  catalogs: never[];
  idPrefixes: string[];
  behaviorHints?: {
    configurable?: boolean;
    configurationRequired?: boolean;
  };
}

export interface StremioSubtitleItem {
  id: string;
  url: string;
  lang: string;
}

export interface StremioSubtitlesResponse {
  subtitles: StremioSubtitleItem[];
}

export interface StremioExtraArgs {
  videoHash?: string;
  videoSize?: number;
  filename?: string;
}

export interface ParsedStremioMediaId {
  type: StremioContentType;
  imdbId: string;
  season?: number;
  episode?: number;
}
