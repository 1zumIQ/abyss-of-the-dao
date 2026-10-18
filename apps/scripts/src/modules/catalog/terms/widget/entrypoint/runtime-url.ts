export function runtimeModuleUrlFor(scriptUrl: string): string {
  const url = new URL(scriptUrl);
  if (url.pathname.endsWith('/daoyuan-term-widget.min.js')) {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.min\.js$/, 'daoyuan-term-widget.runtime.min.js');
  } else {
    url.pathname = url.pathname.replace(/daoyuan-term-widget\.js$/, 'daoyuan-term-widget.runtime.js');
  }
  return url.href;
}

export function termIndexUrlFor(scriptUrl: string, version = 'latest'): string {
  const url = new URL(scriptUrl);
  url.pathname = url.pathname.replace(
    /\/daoyuan-term-widget(?:\.runtime)?(?:\.min)?\.js$/,
    `/term-index/${encodeURIComponent(version)}.json`,
  );
  return url.href;
}
