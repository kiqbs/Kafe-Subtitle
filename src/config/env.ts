import 'dotenv/config';
import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(7000),
  HOST: z.string().min(1).default('0.0.0.0'),
  PUBLIC_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  OPENSUBTITLES_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  OPENSUBTITLES_USERNAME: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  OPENSUBTITLES_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  OPENSUBTITLES_USER_AGENT: z.string().min(1).default('KafeSubtitle v1.0.0'),

  SUBDL_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),

  MERGE_TOLERANCE_MS: z.coerce.number().int().min(0).max(2000).default(450),
  SRT_MIN_SLICE_MS: z.coerce.number().int().min(0).max(1000).default(150),

  PAIR_CACHE_TTL_SECONDS: z.coerce.number().int().min(30).default(7200),
  SUBTITLE_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).default(3600),
  CACHE_MAX_ITEMS: z.coerce.number().int().min(10).default(500),

  ASS_FONT_NAME: z.string().min(1).default('Arial'),
  ASS_PT_FONT_SIZE: z.coerce.number().int().min(16).max(120).default(54),
  ASS_EN_FONT_SIZE: z.coerce.number().int().min(16).max(120).default(46),
  ASS_PT_PRIMARY_COLOR: z.string().regex(/^&H[0-9A-Fa-f]{8}$/).default('&H0000FFFF'),
  ASS_EN_PRIMARY_COLOR: z.string().regex(/^&H[0-9A-Fa-f]{8}$/).default('&H00FFFFFF'),
  ASS_PT_MARGIN_V: z.coerce.number().int().min(0).max(400).default(35),
  ASS_EN_BASE_MARGIN_V: z.coerce.number().int().min(0).max(500).default(115),
  ASS_EN_LINE_STEP_V: z.coerce.number().int().min(10).max(200).default(60),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
