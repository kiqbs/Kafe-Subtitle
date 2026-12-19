import { describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { OpenSubtitlesProvider } from '../../src/providers/opensubtitles.provider.js';
import { SubDlProvider, extractSrtFromZip } from '../../src/providers/subdl.provider.js';
import { ProviderManager } from '../../src/providers/provider.manager.js';

describe('OpenSubtitlesProvider', () => {
  it('queries EN and PT-BR separately with moviehash_match and downloads via link', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/subtitles?') && url.includes('languages=en')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  language: 'en',
                  release: 'The.Matrix.1999.1080p.BluRay.x264-SPARKS',
                  download_count: 5000,
                  hearing_impaired: false,
                  moviehash_match: true,
                  fps: 23.976,
                  files: [{ file_id: 101, file_name: 'matrix.en.srt' }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/subtitles?') && url.includes('languages=pt-br')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  language: 'pt-br',
                  release: 'The.Matrix.1999.1080p.BluRay.x264-SPARKS',
                  download_count: 3200,
                  hearing_impaired: false,
                  moviehash_match: true,
                  files: [{ file_id: 202, file_name: 'matrix.pt.srt' }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.endsWith('/download')) {
        return new Response(JSON.stringify({ link: 'https://cdn.opensubtitles.test/file.srt' }), {
          status: 200,
        });
      }

      if (url === 'https://cdn.opensubtitles.test/file.srt') {
        return new Response('1\n00:00:01,000 --> 00:00:03,000\nWake up, Neo.\n', { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const provider = new OpenSubtitlesProvider({
      apiKey: 'test-key',
      userAgent: 'KafeSubtitle Test',
      fetchFn: fetchMock,
    });

    const candidates = await provider.search({
      imdbId: 'tt0133093',
      type: 'movie',
      videoHash: 'abcdef1234567890',
    });

    expect(candidates).toHaveLength(2);
    expect(candidates[0]?.hashMatch).toBe(true);
    expect(candidates[1]?.language).toBe('pt-br');

    const buf = await provider.download(candidates[0]!);
    expect(buf.toString('utf8')).toContain('Wake up, Neo.');
  });

  it('deduplicates concurrent login calls when downloading EN and PT-BR in parallel', async () => {
    let loginCount = 0;

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/login')) {
        loginCount++;
        return new Response(JSON.stringify({ token: 'jwt-123' }), { status: 200 });
      }
      if (url.endsWith('/download')) {
        return new Response(JSON.stringify({ link: 'https://cdn.opensubtitles.test/sub.srt' }), {
          status: 200,
        });
      }
      return new Response('1\n00:00:01,000 --> 00:00:02,000\nHi\n', { status: 200 });
    }) as unknown as typeof fetch;

    const provider = new OpenSubtitlesProvider({
      apiKey: 'key',
      username: 'user',
      password: 'secret',
      userAgent: 'Test',
      fetchFn: fetchMock,
    });

    const baseCandidate = {
      provider: 'opensubtitles' as const,
      releaseName: 'Test',
      hashMatch: false,
      hearingImpaired: false,
      downloadCount: 0,
    };

    await Promise.all([
      provider.download({ ...baseCandidate, language: 'en', providerFileId: '1' }),
      provider.download({ ...baseCandidate, language: 'pt-br', providerFileId: '2' }),
    ]);

    expect(loginCount).toBe(1);
  });
});

describe('SubDlProvider', () => {
  it('extracts .srt from zip archives in memory', () => {
    const zipped = zipSync({
      'readme.txt': strToU8('info'),
      'Movie.1080p.WEB-DL.srt': strToU8('1\n00:00:01,000 --> 00:00:02,000\nOlá!\n'),
    });

    const extracted = extractSrtFromZip(Buffer.from(zipped), 'Movie.1080p');
    expect(extracted.toString('utf8')).toContain('Olá!');
  });

  it('searches EN and BR_PT separately, filters untrusted URLs, and downloads zipped subtitle', async () => {
    const zipped = zipSync({
      'sub.srt': strToU8('1\n00:00:01,000 --> 00:00:02,000\nBem-vindo!\n'),
    });

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('api.subdl.com') && url.includes('languages=BR_PT')) {
        return new Response(
          JSON.stringify({
            status: true,
            subtitles: [
              {
                sd_id: 999,
                lang: 'brazillian_portuguese',
                release_name: 'Matrix.1080p.WEB-DL',
                url: '/subtitle/999.zip',
                hi: false,
              },
              {
                sd_id: 666,
                lang: 'brazillian_portuguese',
                release_name: 'Evil.SSRF',
                url: 'https://evil.internal/metadata',
                hi: false,
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('api.subdl.com') && url.includes('languages=EN')) {
        return new Response(JSON.stringify({ status: true, subtitles: [] }), { status: 200 });
      }

      if (url === 'https://dl.subdl.com/subtitle/999.zip') {
        return new Response(zipped, { status: 200 });
      }

      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const provider = new SubDlProvider({ apiKey: 'subdl-key', fetchFn: fetchMock });
    const results = await provider.search({ imdbId: 'tt0133093', type: 'movie' });

    // Untrusted evil.internal URL was filtered out
    expect(results).toHaveLength(1);
    expect(results[0]?.language).toBe('pt-br');

    const buf = await provider.download(results[0]!);
    expect(buf.toString('utf8')).toContain('Bem-vindo!');
  });
});

describe('ProviderManager', () => {
  it('continues gracefully when one provider fails and returns results from healthy provider', async () => {
    const failingProvider = {
      name: 'opensubtitles' as const,
      isEnabled: () => true,
      search: vi.fn(async () => {
        throw new Error('429 Too Many Requests');
      }),
      download: vi.fn(),
    };

    const healthyProvider = {
      name: 'subdl' as const,
      isEnabled: () => true,
      search: vi.fn(async () => [
        {
          provider: 'subdl' as const,
          language: 'en' as const,
          providerFileId: '1',
          releaseName: 'Test.1080p.WEB-DL',
          hashMatch: false,
          hearingImpaired: false,
          downloadCount: 0,
        },
      ]),
      download: vi.fn(),
    };

    const manager = new ProviderManager([failingProvider, healthyProvider]);
    const results = await manager.searchAll({ imdbId: 'tt0133093', type: 'movie' });

    expect(results).toHaveLength(1);
    expect(results[0]?.provider).toBe('subdl');
  });
});
