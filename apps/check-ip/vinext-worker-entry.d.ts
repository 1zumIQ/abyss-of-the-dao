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
