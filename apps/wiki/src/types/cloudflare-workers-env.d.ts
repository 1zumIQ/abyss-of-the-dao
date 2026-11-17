declare module 'cloudflare:workers' {
  export const env: Readonly<{
    ASSETS: Readonly<{
      fetch(input: Request): Promise<Response>;
    }>;
    /** Each deployed environment binds its own Wiki Dataset namespace. */
    WIKI_DATASETS?: Readonly<{
      get(key: string, options: Readonly<{ type: 'text'; cacheTtl?: number }>): Promise<string | null>;
    }>;
  }>;
}
