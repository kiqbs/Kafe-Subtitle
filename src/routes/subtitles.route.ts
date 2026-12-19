import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';
import type {
  ParsedStremioMediaId,
  StremioContentType,
  StremioExtraArgs,
  StremioSubtitleItem,
  StremioSubtitlesResponse,
} from '../types/stremio.js';
import type { ProviderManager } from '../providers/provider.manager.js';
import type { SubtitleCache } from '../cache/subtitle-cache.js';
import { rankSubtitlePairs } from '../matching/pair-ranker.js';

export interface SubtitlesRouteDeps {
  config: AppConfig;
  providerManager: ProviderManager;
  cache: SubtitleCache;
}

function stripJsonSuffix(value: string): string {
  return value.endsWith('.json') ? value.slice(0, -5) : value;
}

export function parseStremioMediaId(
  type: string,
  rawId: string,
): ParsedStremioMediaId | null {
  if (type !== 'movie' && type !== 'series') {
    return null;
  }

  let decodedId: string;
  try {
    decodedId = decodeURIComponent(rawId);
  } catch {
    return null;
  }

  const cleanId = stripJsonSuffix(decodedId).trim();
  const parts = cleanId.split(':');
  const imdbId = parts[0];

  if (!imdbId || !/^tt\d+$/i.test(imdbId)) {
    return null;
  }

  if (type === 'series') {
    const season = parts[1] !== undefined ? Number(parts[1]) : undefined;
    const episode = parts[2] !== undefined ? Number(parts[2]) : undefined;
    if (
      season === undefined ||
      episode === undefined ||
      !Number.isInteger(season) ||
      !Number.isInteger(episode) ||
      season < 0 ||
      episode < 0
    ) {
      return null;
    }
    return { type: type as StremioContentType, imdbId, season, episode };
  }

  return { type: type as StremioContentType, imdbId };
}

export function parseStremioExtra(rawExtra?: string): StremioExtraArgs {
  if (!rawExtra) return {};

  const clean = stripJsonSuffix(rawExtra);
  const params = new URLSearchParams(clean);

  const videoHash = params.get('videoHash')?.trim() || undefined;
  const filename = params.get('filename')?.trim() || undefined;
  const rawSize = params.get('videoSize');
  const parsedSize = rawSize ? Number(rawSize) : undefined;
  const videoSize =
    parsedSize !== undefined && Number.isFinite(parsedSize) && parsedSize > 0
      ? parsedSize
      : undefined;

  return { videoHash, videoSize, filename };
}

function resolvePublicBaseUrl(request: FastifyRequest, config: AppConfig): string {
  if (config.PUBLIC_URL) {
    return config.PUBLIC_URL.replace(/\/+$/, '');
  }
  const host = request.headers.host || `localhost:${config.PORT}`;
  const protocol = request.protocol || 'http';
  return `${protocol}://${host}`;
}

export async function registerSubtitlesRoute(
  app: FastifyInstance,
  deps: SubtitlesRouteDeps,
): Promise<void> {
  const { config, providerManager, cache } = deps;

  const handler = async (
    request: FastifyRequest<{
      Params: { type: string; id: string; extra?: string };
    }>,
    reply: { header: (k: string, v: string) => unknown },
  ): Promise<StremioSubtitlesResponse> => {
    const media = parseStremioMediaId(request.params.type, request.params.id);
    if (!media) {
      return { subtitles: [] };
    }

    const extra = parseStremioExtra(request.params.extra);
    const candidates = await providerManager.searchAll({
      imdbId: media.imdbId,
      type: media.type,
      season: media.season,
      episode: media.episode,
      videoHash: extra.videoHash,
      videoSize: extra.videoSize,
      filename: extra.filename,
    });

    const rankedPairs = rankSubtitlePairs(candidates, {
      filename: extra.filename,
      maxPairs: 3,
    });

    if (rankedPairs.length === 0) {
      return { subtitles: [] };
    }

    const baseUrl = resolvePublicBaseUrl(request, config);
    const subtitles: StremioSubtitleItem[] = [];

    for (let i = 0; i < rankedPairs.length; i++) {
      const pair = rankedPairs[i]!;
      cache.setPair(pair);

      subtitles.push({
        id: `kafe-dual-${pair.pairId}-ass-${i + 1}`,
        url: `${baseUrl}/download/${pair.pairId}.ass`,
        lang: 'pob',
      });
    }

    // Add 1 SRT fallback option based on the top-ranked pair
    const bestPair = rankedPairs[0]!;
    subtitles.push({
      id: `kafe-dual-${bestPair.pairId}-srt-fallback`,
      url: `${baseUrl}/download/${bestPair.pairId}.srt`,
      lang: 'pob',
    });

    reply.header('Cache-Control', 'public, max-age=120');
    return { subtitles };
  };

  app.get('/subtitles/:type/:id', handler);
  app.get('/subtitles/:type/:id/:extra', handler);
}
