import { describe, expect, it } from 'vitest';
import { rankSubtitlePairs } from '../../src/matching/pair-ranker.js';
import type { SubtitleCandidate } from '../../src/types/subtitle.js';

describe('rankSubtitlePairs', () => {
  it('prioritizes exact videoHash matches above release matches', () => {
    const candidates: SubtitleCandidate[] = [
      {
        provider: 'opensubtitles',
        language: 'en',
        providerFileId: 'en-popular',
        releaseName: 'Movie.2024.1080p.WEB-DL-FLUX',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 50000,
      },
      {
        provider: 'opensubtitles',
        language: 'en',
        providerFileId: 'en-hash',
        releaseName: 'Movie.2024.1080p.BluRay-SPARKS',
        hashMatch: true,
        hearingImpaired: false,
        downloadCount: 100,
      },
      {
        provider: 'opensubtitles',
        language: 'pt-br',
        providerFileId: 'pt-popular',
        releaseName: 'Movie.2024.1080p.WEB-DL-FLUX',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 50000,
      },
      {
        provider: 'opensubtitles',
        language: 'pt-br',
        providerFileId: 'pt-hash',
        releaseName: 'Movie.2024.1080p.BluRay-SPARKS',
        hashMatch: true,
        hearingImpaired: false,
        downloadCount: 50,
      },
    ];

    const ranked = rankSubtitlePairs(candidates, {
      filename: 'Movie.2024.1080p.BluRay-SPARKS.mkv',
      maxPairs: 3,
    });

    expect(ranked).toHaveLength(3);
    expect(ranked[0]?.en.providerFileId).toBe('en-hash');
    expect(ranked[0]?.ptBr.providerFileId).toBe('pt-hash');
    expect(ranked[0]?.matchReason).toBe('Hash Sync');
  });

  it('matches compatible EN and PT-BR releases when no videoHash is available', () => {
    const candidates: SubtitleCandidate[] = [
      {
        provider: 'subdl',
        language: 'en',
        providerFileId: 'en-web',
        releaseName: 'Show.S01E01.1080p.WEB-DL.DDP5.1-NTb',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 10,
      },
      {
        provider: 'subdl',
        language: 'pt-br',
        providerFileId: 'pt-dvd',
        releaseName: 'Show.S01E01.DVDRip-OTHER',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 500,
      },
      {
        provider: 'subdl',
        language: 'pt-br',
        providerFileId: 'pt-web',
        releaseName: 'Show.S01E01.1080p.WEB-DL-NTb',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 5,
      },
    ];

    const ranked = rankSubtitlePairs(candidates, {
      filename: 'Show.S01E01.1080p.WEB-DL.H264-NTb.mkv',
    });

    expect(ranked[0]?.en.providerFileId).toBe('en-web');
    expect(ranked[0]?.ptBr.providerFileId).toBe('pt-web');
  });

  it('preserves hashMatch candidates even when they appear after 20 non-hash candidates', () => {
    const candidates: SubtitleCandidate[] = [];
    for (let i = 0; i < 20; i++) {
      candidates.push({
        provider: 'opensubtitles',
        language: 'en',
        providerFileId: `en-${i}`,
        releaseName: `Movie.2024.WEB-DL-${i}`,
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 1000 - i,
      });
    }
    candidates.push({
      provider: 'opensubtitles',
      language: 'en',
      providerFileId: 'en-late-hash',
      releaseName: 'Movie.2024.BluRay-EXACT',
      hashMatch: true,
      hearingImpaired: false,
      downloadCount: 5,
    });
    candidates.push({
      provider: 'opensubtitles',
      language: 'pt-br',
      providerFileId: 'pt-hash',
      releaseName: 'Movie.2024.BluRay-EXACT',
      hashMatch: true,
      hearingImpaired: false,
      downloadCount: 5,
    });

    const ranked = rankSubtitlePairs(candidates);
    expect(ranked[0]?.en.providerFileId).toBe('en-late-hash');
    expect(ranked[0]?.matchReason).toBe('Hash Sync');
  });

  it('returns empty array when one of the languages is missing', () => {
    const onlyEn: SubtitleCandidate[] = [
      {
        provider: 'subdl',
        language: 'en',
        providerFileId: '1',
        releaseName: 'Only.EN',
        hashMatch: false,
        hearingImpaired: false,
        downloadCount: 0,
      },
    ];

    expect(rankSubtitlePairs(onlyEn)).toEqual([]);
  });
});
