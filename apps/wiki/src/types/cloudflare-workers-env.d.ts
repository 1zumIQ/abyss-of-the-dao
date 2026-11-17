declare module 'cloudflare:workers' {
  export const env: Readonly<{
    ASSETS: Readonly<{
      fetch(input: Request): Promise<Response>;
    }>;
    /** Bound in Preview (and local development) only; Production has no namespace yet. */
    WIKI_DATASETS?: Readonly<{
      get(key: string, options: Readonly<{ type: 'text'; cacheTtl?: number }>): Promise<string | null>;
    }>;
  }>;
}
