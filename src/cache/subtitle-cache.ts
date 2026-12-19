import { LRUCache } from 'lru-cache';
import type { RankedSubtitlePair, SubtitleFormat } from '../types/subtitle.js';

export interface SubtitleCacheOptions {
  pairTtlMs: number;
  subtitleTtlMs: number;
  maxItems: number;
}

export class SubtitleCache {
  private readonly pairCache: LRUCache<string, RankedSubtitlePair>;
  private readonly renderedCache: LRUCache<string, string>;
  private readonly inFlight = new Map<string, Promise<string>>();

  constructor(options: SubtitleCacheOptions) {
    this.pairCache = new LRUCache<string, RankedSubtitlePair>({
      max: options.maxItems,
      ttl: options.pairTtlMs,
    });

    this.renderedCache = new LRUCache<string, string>({
      max: options.maxItems,
      ttl: options.subtitleTtlMs,
    });
  }

  public setPair(pair: RankedSubtitlePair): void {
    this.pairCache.set(pair.pairId, pair);
  }

  public getPair(pairId: string): RankedSubtitlePair | undefined {
    return this.pairCache.get(pairId);
  }

  private renderKey(pairId: string, format: SubtitleFormat): string {
    return `${pairId}:${format}`;
  }

  public getRendered(pairId: string, format: SubtitleFormat): string | undefined {
    return this.renderedCache.get(this.renderKey(pairId, format));
  }

  /**
   * Returns cached rendered subtitle or executes `factory` once for concurrent requests (in-flight dedupe).
   */
  public async getOrRender(
    pairId: string,
    format: SubtitleFormat,
    factory: () => Promise<string>,
  ): Promise<{ content: string; cacheHit: boolean }> {
    const key = this.renderKey(pairId, format);
    const cached = this.renderedCache.get(key);
    if (cached !== undefined) {
      return { content: cached, cacheHit: true };
    }

    const existingPromise = this.inFlight.get(key);
    if (existingPromise) {
      const content = await existingPromise;
      return { content, cacheHit: false };
    }

    const promise = factory()
      .then((content) => {
        this.renderedCache.set(key, content);
        return content;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    const content = await promise;
    return { content, cacheHit: false };
  }
}
