import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config/env.js';
import type { AssStyleConfig, SubtitleFormat } from '../types/subtitle.js';
import type { ProviderManager } from '../providers/provider.manager.js';
import type { SubtitleCache } from '../cache/subtitle-cache.js';
import { decodeSubtitleBuffer } from '../core/encoding.js';
import { parseSrt } from '../core/srt-parser.js';
import { alignTracks } from '../core/merger.js';
import { generateAss } from '../core/ass-generator.js';
import { generateSrt } from '../core/srt-generator.js';

export interface DownloadRouteDeps {
  config: AppConfig;
  providerManager: ProviderManager;
  cache: SubtitleCache;
}

const FILENAME_REGEX = /^([a-f0-9]{8,64})\.(ass|srt)$/i;

function buildAssStyleFromConfig(config: AppConfig): AssStyleConfig {
  return {
    fontName: config.ASS_FONT_NAME,
    ptFontSize: config.ASS_PT_FONT_SIZE,
    enFontSize: config.ASS_EN_FONT_SIZE,
    ptPrimaryColor: config.ASS_PT_PRIMARY_COLOR,
    enPrimaryColor: config.ASS_EN_PRIMARY_COLOR,
    ptMarginV: config.ASS_PT_MARGIN_V,
    enBaseMarginV: config.ASS_EN_BASE_MARGIN_V,
    enLineStepV: config.ASS_EN_LINE_STEP_V,
  };
}

export async function registerDownloadRoute(
  app: FastifyInstance,
  deps: DownloadRouteDeps,
): Promise<void> {
  const { config, providerManager, cache } = deps;
  const assStyle = buildAssStyleFromConfig(config);

  app.get<{ Params: { filename: string } }>('/download/:filename', async (request, reply) => {
    const match = request.params.filename.match(FILENAME_REGEX);
    if (!match) {
      return reply.code(400).send({
        error: 'Invalid subtitle download path. Expected /download/<id>.ass or /download/<id>.srt',
      });
    }

    const pairId = match[1]!.toLowerCase();
    const format = match[2]!.toLowerCase() as SubtitleFormat;

    const cached = cache.getRendered(pairId, format);
    if (cached !== undefined) {
      const contentType =
        format === 'ass' ? 'text/x-ssa; charset=utf-8' : 'application/x-subrip; charset=utf-8';
      return reply
        .header('Content-Type', contentType)
        .header('Content-Disposition', `inline; filename="kafe-dual-${pairId}.${format}"`)
        .header('Cache-Control', `public, max-age=${config.SUBTITLE_CACHE_TTL_SECONDS}`)
        .header('X-Cache', 'HIT')
        .send(cached);
    }

    const pair = cache.getPair(pairId);
    if (!pair) {
      return reply.code(404).send({
        error: 'Subtitle pair not found or expired. Please refresh subtitles in your player.',
      });
    }

    try {
      const { content, cacheHit } = await cache.getOrRender(pairId, format, async () => {
        const [enBuf, ptBuf] = await Promise.all([
          providerManager.download(pair.en),
          providerManager.download(pair.ptBr),
        ]);

        const enCues = parseSrt(decodeSubtitleBuffer(enBuf));
        const ptCues = parseSrt(decodeSubtitleBuffer(ptBuf));

        if (enCues.length === 0 && ptCues.length === 0) {
          throw new Error('Both downloaded subtitles contained no valid cues');
        }

        const aligned = alignTracks(enCues, ptCues, config.MERGE_TOLERANCE_MS);

        return format === 'ass'
          ? generateAss(aligned, assStyle)
          : generateSrt(aligned, config.SRT_MIN_SLICE_MS);
      });

      const contentType =
        format === 'ass' ? 'text/x-ssa; charset=utf-8' : 'application/x-subrip; charset=utf-8';

      return reply
        .header('Content-Type', contentType)
        .header('Content-Disposition', `inline; filename="kafe-dual-${pairId}.${format}"`)
        .header('Cache-Control', `public, max-age=${config.SUBTITLE_CACHE_TTL_SECONDS}`)
        .header('X-Cache', cacheHit ? 'HIT' : 'MISS')
        .send(content);
    } catch (error) {
      request.log.error({ err: error, pairId, format }, 'Failed to build merged subtitle');
      return reply.code(502).send({
        error: 'Failed to download or merge subtitles from upstream provider',
      });
    }
  });
}
