// Deployment tooling injects this validated text variable into the materialized
// Wrangler config, so it is not present in the checked-in base config.
interface CloudflareEnv {
  DAOYUAN_ASSET_ORIGIN?: string;
  DAOYUAN_FONT_ORIGIN?: string;
}

declare module 'virtual:vinext-worker-entry' {
  const handler: Readonly<{
    fetch(
      request: Request,
      environment: CloudflareEnv,
      context: ExecutionContext,
    ): Response | Promise<Response>;
  }>;

  export default handler;
}
