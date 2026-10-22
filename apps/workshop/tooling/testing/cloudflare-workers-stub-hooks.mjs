const stubUrl = new URL('./cloudflare-workers-stub.ts', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  return specifier === 'cloudflare:workers'
    ? { url: stubUrl, shortCircuit: true }
    : nextResolve(specifier, context);
}
