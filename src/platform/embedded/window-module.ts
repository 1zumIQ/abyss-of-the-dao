export function injectWindowModule(
  targetWindow: Window,
  source: string,
  dataset: Record<string, string> = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = targetWindow.document.createElement('script');
    script.type = 'module';
    script.textContent = source;
    Object.assign(script.dataset, dataset);
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Failed to load DaoYuan widget module.')), {
      once: true,
    });
    (targetWindow.document.head ?? targetWindow.document.documentElement).append(script);

    // Inline module load events are not reliable in every host WebView.
    // Import evaluation still reports its own failures.
    queueMicrotask(resolve);
  });
}
