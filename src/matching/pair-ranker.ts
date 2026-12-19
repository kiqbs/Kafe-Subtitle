import { createHash } from 'node:crypto';
import type { RankedSubtitlePair, SubtitleCandidate } from '../types/subtitle.js';
import {
  computeReleaseSimilarity,
  parseReleaseName,
  type ReleaseProfile,
} from './release-parser.js';

export interface RankPairsOptions {
  filename?: string;
  maxPairs?: number;
}

export function buildPairId(en: SubtitleCandidate, ptBr: SubtitleCandidate): string {
  const raw = `${en.provider}:${en.providerFileId}|${ptBr.provider}:${ptBr.providerFileId}`;
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function popularityBonus(downloadCount: number): number {
  if (downloadCount <= 0) return 0;
  return Math.min(5, Math.floor(Math.log10(downloadCount + 1)));
}

function describeMatchReason(
  en: SubtitleCandidate,
  ptBr: SubtitleCandidate,
  crossSim: number,
  fileSim: number,
): string {
  if (en.hashMatch && ptBr.hashMatch) return 'Hash Sync';
  if (en.hashMatch || ptBr.hashMatch) return 'Partial Hash';
  if (fileSim >= 25) return 'Release Match';
  if (crossSim >= 20) return 'Synced Pair';
  return 'Auto';
}

function selectTopCandidates(
  list: readonly SubtitleCandidate[],
  limit = 16,
): SubtitleCandidate[] {
  if (list.length <= limit) {
    return [...list];
  }

  // Always preserve hashMatch candidates first, then balance top candidates across providers
  const sorted = [...list].sort(
    (a, b) => Number(b.hashMatch) - Number(a.hashMatch) || b.downloadCount - a.downloadCount,
  );

  const selected: SubtitleCandidate[] = [];
  const seen = new Set<SubtitleCandidate>();

  for (const c of sorted) {
    if (!c.hashMatch) break;
    selected.push(c);
    seen.add(c);
    if (selected.length >= limit) return selected;
  }

  const byProvider = new Map<string, SubtitleCandidate[]>();
  for (const c of sorted) {
    if (seen.has(c)) continue;
    const bucket = byProvider.get(c.provider) ?? [];
    bucket.push(c);
    byProvider.set(c.provider, bucket);
  }

  const buckets = Array.from(byProvider.values());
  let cursor = 0;
  while (selected.length < limit) {
    let addedInRound = false;
    for (const bucket of buckets) {
      const item = bucket[cursor];
      if (item) {
        selected.push(item);
        addedInRound = true;
        if (selected.length >= limit) break;
      }
    }
    if (!addedInRound) break;
    cursor++;
  }

  return selected;
}

/**
 * Ranks combinations of EN and PT-BR subtitle candidates and returns the top distinct pairs.
 * Prioritizes:
 * 1. Exact videoHash match (+100 per track)
 * 2. Release similarity with player filename (up to +40 per track)
 * 3. Cross-release compatibility between EN and PT-BR (up to +35)
 * 4. FPS compatibility (+10) & popularity bonus (+0..10), with mild HI penalty (-10)
 */
export function rankSubtitlePairs(
  candidates: readonly SubtitleCandidate[],
  options: RankPairsOptions = {},
): RankedSubtitlePair[] {
  const maxPairs = options.maxPairs ?? 3;
  const enList = candidates.filter((c) => c.language === 'en');
  const ptList = candidates.filter((c) => c.language === 'pt-br');

  if (enList.length === 0 || ptList.length === 0) {
    return [];
  }

  // Pre-select top candidates prioritizing hashMatch & provider diversity before cartesian scoring
  const topEn = selectTopCandidates(enList, 16);
  const topPt = selectTopCandidates(ptList, 16);

  const fileProfile: ReleaseProfile | undefined = options.filename
    ? parseReleaseName(options.filename)
    : undefined;

  const enProfiles = topEn.map((c) => parseReleaseName(c.releaseName));
  const ptProfiles = topPt.map((c) => parseReleaseName(c.releaseName));

  const scored: RankedSubtitlePair[] = [];

  for (let i = 0; i < topEn.length; i++) {
    const en = topEn[i]!;
    const enProf = enProfiles[i]!;
    const enFileSim = fileProfile ? computeReleaseSimilarity(enProf, fileProfile) : 0;

    for (let j = 0; j < topPt.length; j++) {
      const ptBr = topPt[j]!;
      const ptProf = ptProfiles[j]!;
      const ptFileSim = fileProfile ? computeReleaseSimilarity(ptProf, fileProfile) : 0;

      let score = 0;

      // 1. Hash match
      if (en.hashMatch) score += 100;
      if (ptBr.hashMatch) score += 100;

      // 2. Match against player filename
      score += Math.round((enFileSim + ptFileSim) / 2);

      // 3. Cross-release compatibility (EN <-> PT-BR)
      const crossSim = computeReleaseSimilarity(enProf, ptProf);
      score += Math.round((crossSim / 40) * 35);

      // 4. FPS match bonus
      if (en.fps && ptBr.fps && Math.abs(en.fps - ptBr.fps) < 0.05) {
        score += 10;
      }

      // 5. Popularity & HI preference
      score += popularityBonus(en.downloadCount) + popularityBonus(ptBr.downloadCount);
      if (en.hearingImpaired) score -= 10;
      if (ptBr.hearingImpaired) score -= 10;

      scored.push({
        pairId: buildPairId(en, ptBr),
        en,
        ptBr,
        score,
        matchReason: describeMatchReason(en, ptBr, crossSim, Math.max(enFileSim, ptFileSim)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Select top diverse pairs so user gets genuinely distinct alternatives if #1 is out of sync
  const selected: RankedSubtitlePair[] = [];
  const usedPairIds = new Set<string>();

  for (const pair of scored) {
    if (usedPairIds.has(pair.pairId)) continue;
    usedPairIds.add(pair.pairId);
    selected.push(pair);
    if (selected.length >= maxPairs) break;
  }

  return selected;
}
