import { describe, expect, it, vi } from 'vitest';
import iconv from 'iconv-lite';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { ProviderManager } from '../../src/providers/provider.manager.js';
import type { SubtitleProvider } from '../../src/providers/provider.interface.js';
import type { StremioSubtitlesResponse } from '../../src/types/stremio.js';

function createMockProvider(): SubtitleProvider {
  const enSrt = `1\n00:00:01,000 --> 00:00:04,000\nWake up, Neo.\n\n2\n00:00:05,000 --> 00:00:08,000\nThe Matrix has you.\n`;
  const ptSrtWin1252 = iconv.encode(
    `1\r\n00:00:01,200 --> 00:00:04,150\r\nAcorde, Neo.\r\n\r\n2\r\n00:00:05,100 --> 00:00:08,050\r\nA Matrix pegou você.\r\nVocê está pronto?\r\n`,
    'win1252',
  );

  return {
    name: 'opensubtitles',
    isEnabled: () => true,
    search: vi.fn(async () => [
      {
        provider: 'opensubtitles' as const,
        language: 'en' as const,
        providerFileId: '101',
        releaseName: 'The.Matrix.1999.1080p.BluRay-SPARKS',
        hashMatch: true,
        hearingImpaired: false,
        downloadCount: 5000,
      },
      {
        provider: 'opensubtitles' as const,
        language: 'pt-br' as const,
        providerFileId: '202',
        releaseName: 'The.Matrix.1999.1080p.BluRay-SPARKS',
        hashMatch: true,
        hearingImpaired: false,
        downloadCount: 4000,
      },
    ]),
    download: vi.fn(async (candidate) =>
      candidate.language === 'en' ? Buffer.from(enSrt, 'utf8') : ptSrtWin1252,
    ),
  };
}

describe('Stremio/Nuvio Addon Integration', () => {
  it('serves /manifest.json with wildcard CORS', async () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    const app = await buildApp({ config, logger: false });

    const res = await app.inject({
      method: 'GET',
      url: '/manifest.json',
      headers: { origin: 'https://web.stremio.com' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');

    const manifest = res.json();
    expect(manifest.id).toBe('com.kafesubtitle.dual');
    expect(manifest.types).toEqual(['movie', 'series']);
    expect(manifest.idPrefixes).toEqual(['tt']);
    expect(manifest.logo).toBe('http://localhost:80/logo.png');

    const logoRes = await app.inject({
      method: 'GET',
      url: '/logo.png',
      headers: { origin: 'https://web.stremio.com' },
    });

    expect(logoRes.statusCode).toBe(200);
    expect(logoRes.headers['content-type']).toBe('image/png');
    expect(logoRes.headers['access-control-allow-origin']).toBe('*');
    expect(logoRes.rawPayload.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    await app.close();
  });

  it('uses PUBLIC_URL for manifest logo when configured', async () => {
    const config = loadConfig({ NODE_ENV: 'test', PUBLIC_URL: 'https://subs.example.com/' });
    const app = await buildApp({ config, logger: false });

    const res = await app.inject({
      method: 'GET',
      url: '/manifest.json',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().logo).toBe('https://subs.example.com/logo.png');

    await app.close();
  });

  it('runs lazy search -> on-demand .ass & .srt download -> LRU cache hit', async () => {
    const config = loadConfig({ PUBLIC_URL: 'https://subs.example.com' });
    const mockProvider = createMockProvider();
    const providerManager = new ProviderManager([mockProvider]);

    const app = await buildApp({ config, logger: false, providerManager });

    // 1. Stremio requests subtitles with videoHash & videoSize
    const searchRes = await app.inject({
      method: 'GET',
      url: '/subtitles/movie/tt0133093/videoHash=abcdef1234567890&videoSize=2147483648.json',
    });

    expect(searchRes.statusCode).toBe(200);
    const body = searchRes.json() as StremioSubtitlesResponse;
    // 1 pair in .ass + 1 SRT fallback
    expect(body.subtitles).toHaveLength(2);
    expect(body.subtitles[0]?.url).toMatch(/^https:\/\/subs\.example\.com\/download\/[a-f0-9]+\.ass$/);
    expect(body.subtitles[1]?.url).toMatch(/^https:\/\/subs\.example\.com\/download\/[a-f0-9]+\.srt$/);

    // Crucial: download was NOT called during /subtitles search (lazy!)
    expect(mockProvider.download).not.toHaveBeenCalled();

    // 2. Player fetches the .ass subtitle on demand
    const assPath = new URL(body.subtitles[0]!.url).pathname;
    const dl1 = await app.inject({ method: 'GET', url: assPath });

    expect(dl1.statusCode).toBe(200);
    expect(dl1.headers['content-type']).toBe('text/x-ssa; charset=utf-8');
    expect(dl1.headers['x-cache']).toBe('MISS');
    expect(dl1.body).toContain('[V4+ Styles]');
    expect(dl1.body).toContain('Style: PTBR,Arial,54,&H0000FFFF');
    expect(dl1.body).toContain('A Matrix pegou você.\\NVocê está pronto?');
    // Snapped timestamps within ±450ms (0:00:01.00 -> 0:00:04.15)
    expect(dl1.body).toContain('Dialogue: 0,0:00:01.00,0:00:04.15,PTBR,,0,0,0,,Acorde, Neo.');
    expect(dl1.body).toContain('Dialogue: 1,0:00:01.00,0:00:04.15,EN,,0,0,0,,Wake up, Neo.');
    // Second EN line bumps MarginV to 175 because PT-BR has 2 lines
    expect(dl1.body).toContain('Dialogue: 1,0:00:05.00,0:00:08.05,EN,,0,0,175,,The Matrix has you.');
    expect(mockProvider.download).toHaveBeenCalledTimes(2);

    // 3. Second request hits LRU cache (no extra provider downloads!)
    const dl2 = await app.inject({ method: 'GET', url: assPath });
    expect(dl2.statusCode).toBe(200);
    expect(dl2.headers['x-cache']).toBe('HIT');
    expect(mockProvider.download).toHaveBeenCalledTimes(2);

    // 4. Fallback .srt download works too
    const srtPath = new URL(body.subtitles[1]!.url).pathname;
    const dlSrt = await app.inject({ method: 'GET', url: srtPath });
    expect(dlSrt.statusCode).toBe(200);
    expect(dlSrt.headers['content-type']).toBe('application/x-subrip; charset=utf-8');
    expect(dlSrt.body).toContain('Wake up, Neo.\nAcorde, Neo.');

    await app.close();
  });

  it('handles malformed percent-encoding in :id gracefully without 500 error', async () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    const app = await buildApp({ config, logger: false });

    // %25ZZ decodes at Fastify router level to '%ZZ', exercising parseStremioMediaId's try/catch
    const res = await app.inject({
      method: 'GET',
      url: '/subtitles/movie/tt123%25ZZ.json',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ subtitles: [] });

    await app.close();
  });
});
