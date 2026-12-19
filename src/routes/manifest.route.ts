import type { FastifyInstance } from 'fastify';
import type { StremioManifest } from '../types/stremio.js';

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

export async function registerManifestRoute(app: FastifyInstance): Promise<void> {
  app.get('/manifest.json', async (_request, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600');
    return ADDON_MANIFEST;
  });
}
