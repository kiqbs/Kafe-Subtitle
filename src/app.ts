import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { AppConfig } from './config/env.js';
import { registerHealthRoute } from './routes/health.route.js';
import { registerManifestRoute } from './routes/manifest.route.js';
import { registerSubtitlesRoute } from './routes/subtitles.route.js';
import { registerDownloadRoute } from './routes/download.route.js';
import { OpenSubtitlesProvider } from './providers/opensubtitles.provider.js';
import { SubDlProvider } from './providers/subdl.provider.js';
import { ProviderManager } from './providers/provider.manager.js';
import { SubtitleCache } from './cache/subtitle-cache.js';

export interface BuildAppOptions {
  config: AppConfig;
  logger?: boolean;
  providerManager?: ProviderManager;
  cache?: SubtitleCache;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config, logger = true } = options;

  const app = Fastify({
    logger: logger
      ? {
          level: config.LOG_LEVEL,
        }
      : false,
    trustProxy: true,
  });

  await app.register(cors, {
    origin: '*',
    methods: ['GET', 'HEAD', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'Origin', 'X-Requested-With'],
  });

  const providerManager =
    options.providerManager ??
    new ProviderManager(
      [
        new OpenSubtitlesProvider({
          apiKey: config.OPENSUBTITLES_API_KEY,
          username: config.OPENSUBTITLES_USERNAME,
          password: config.OPENSUBTITLES_PASSWORD,
          userAgent: config.OPENSUBTITLES_USER_AGENT,
        }),
        new SubDlProvider({
          apiKey: config.SUBDL_API_KEY,
        }),
      ],
      app.log,
    );

  const cache =
    options.cache ??
    new SubtitleCache({
      pairTtlMs: config.PAIR_CACHE_TTL_SECONDS * 1000,
      subtitleTtlMs: config.SUBTITLE_CACHE_TTL_SECONDS * 1000,
      maxItems: config.CACHE_MAX_ITEMS,
    });

  await registerHealthRoute(app);
  await registerManifestRoute(app, { config });
  await registerSubtitlesRoute(app, { config, providerManager, cache });
  await registerDownloadRoute(app, { config, providerManager, cache });

  return app;
}
