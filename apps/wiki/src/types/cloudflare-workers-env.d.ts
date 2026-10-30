declare module 'cloudflare:workers' {
  export const env: Readonly<{
    ASSETS: Readonly<{
      fetch(input: Request): Promise<Response>;
    }>;
  }>;
}
