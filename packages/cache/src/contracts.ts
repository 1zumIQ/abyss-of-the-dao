/** Disposable JSON storage; callers own decoding, freshness and failure policy. */
export interface RuntimeCache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options: Readonly<{
    ttl: number;
    name?: string;
    tags?: string[];
  }>): Promise<void>;
}
