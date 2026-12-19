import type { FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';

export function resolvePublicBaseUrl(request: FastifyRequest, config: AppConfig): string {
  if (config.PUBLIC_URL) {
    return config.PUBLIC_URL.replace(/\/+$/, '');
  }
  const host = request.headers.host || `localhost:${config.PORT}`;
  const protocol = request.protocol || 'http';
  return `${protocol}://${host}`;
}
