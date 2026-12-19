import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config/env.js';
import type { StremioManifest } from '../types/stremio.js';
import { resolvePublicBaseUrl } from '../utils/public-url.js';

const LOGO_PATH = fileURLToPath(new URL('../../ico/logo.png', import.meta.url));

export interface ManifestRouteDeps {
  config: AppConfig;
}

export const ADDON_MANIFEST: StremioManifest = {
  id: 'com.kafesubtitle.dual',
  version: '1.0.0',
  name: 'Kafe Subtitle (Dual EN + PT-BR)',
  description:
    'Exibe legendas simultâneas em Inglês e Português do Brasil fundidas no servidor em formato ASS estilizado (com fallback SRT).',
  resources: [
    {
      name: 'subtitles',
      types: ['movie', 'series'],
      idPrefixes: ['tt'],
    },
  ],
  types: ['movie', 'series'],
  catalogs: [],
  idPrefixes: ['tt'],
  behaviorHints: {
    configurable: false,
    configurationRequired: false,
  },
};

export async function registerManifestRoute(
  app: FastifyInstance,
  deps: ManifestRouteDeps,
): Promise<void> {
  let logoBuffer: Buffer | null = null;
  try {
    logoBuffer = await readFile(LOGO_PATH);
  } catch {
    app.log.warn({ path: LOGO_PATH }, 'Addon logo file not found; /logo.png will return 404');
  }

  app.get('/logo.png', async (_request, reply) => {
    if (!logoBuffer) {
      return reply.code(404).send({ error: 'Logo not found' });
    }
    reply.header('Content-Type', 'image/png');
    reply.header('Cache-Control', 'public, max-age=86400');
    return reply.send(logoBuffer);
  });

  app.get('/manifest.json', async (request, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600');
    const baseUrl = resolvePublicBaseUrl(request, deps.config);
    return {
      ...ADDON_MANIFEST,
      ...(logoBuffer ? { logo: `${baseUrl}/logo.png` } : {}),
    };
  });
}
