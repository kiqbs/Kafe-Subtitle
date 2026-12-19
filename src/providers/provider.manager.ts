import type {
  ProviderName,
  SubtitleCandidate,
  SubtitleSearchQuery,
} from '../types/subtitle.js';
import type { SubtitleProvider } from './provider.interface.js';

export interface ProviderLogger {
  warn(obj: Record<string, unknown>, msg: string): void;
  debug?(obj: Record<string, unknown>, msg: string): void;
}

export class ProviderManager {
  private readonly providers: Map<ProviderName, SubtitleProvider> = new Map();
  private readonly logger?: ProviderLogger;

  constructor(providers: SubtitleProvider[], logger?: ProviderLogger) {
    for (const provider of providers) {
      this.providers.set(provider.name, provider);
    }
    this.logger = logger;
  }

  public getEnabledProviders(): SubtitleProvider[] {
    return Array.from(this.providers.values()).filter((p) => p.isEnabled());
  }

  public async searchAll(query: SubtitleSearchQuery): Promise<SubtitleCandidate[]> {
    const enabled = this.getEnabledProviders();
    if (enabled.length === 0) {
      this.logger?.warn({}, 'No subtitle providers enabled (check .env API keys)');
      return [];
    }

    const settled = await Promise.allSettled(enabled.map((p) => p.search(query)));
    const results: SubtitleCandidate[] = [];

    for (let i = 0; i < settled.length; i++) {
      const outcome = settled[i]!;
      const provider = enabled[i]!;

      if (outcome.status === 'fulfilled') {
        results.push(...outcome.value);
      } else {
        this.logger?.warn(
          { provider: provider.name, err: outcome.reason },
          'Subtitle provider search failed; continuing with remaining providers',
        );
      }
    }

    return results;
  }

  public async download(candidate: SubtitleCandidate): Promise<Buffer> {
    const provider = this.providers.get(candidate.provider);
    if (!provider) {
      throw new Error(`Unknown subtitle provider: ${candidate.provider}`);
    }
    return provider.download(candidate);
  }
}
