type SampleFrame = Readonly<{
  /** Milliseconds since the sample started. */
  time: number;
  scrollY: number;
  /** 整个文档在跑的动画数与其中作用在瀑布流卡片上的动画数。 */
  animations: number;
  itemAnimations: number;
  /** Position of every mounted card, keyed by its view-transition name. */
  cards: readonly Readonly<{ key: string; x: number; y: number; width: number; height: number }>[];
}>;

export type SampleReport = Readonly<{
  label: string;
  frames: readonly SampleFrame[];
  longTasks: readonly Readonly<{ start: number; duration: number }>[];
  mutations: number;
  commits: readonly Readonly<{ phase: string; actualDuration: number }>[];
  commitTotal: number;
  commitMax: number;
}>;

declare global {
  interface Window {
    __directorySample: SampleReport | null;
    __directorySampleDone: boolean;
    __directoryCommits: { phase: string; actualDuration: number }[];
  }
}

const SAMPLE_DURATION_MS = 1_500;

function indexOfPackage(packageId: string): number {
  return Number(packageId.split('_').at(-1) ?? 0);
}

/**
 * Answers the directory's download-count endpoint locally with a configurable
 * round trip, so the fixture exercises the real hook (fetch → decode → SWR)
 * without a registry.
 */
export function installDownloadCountsStub(rttMs: number): void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes('/workshop/api/registry/downloads/counts')) return originalFetch(input, init);
    const requested = new URL(url, location.origin).searchParams.getAll('packageId');
    const body = {
      schemaVersion: 1,
      data: {
        asOf: new Date(Date.now()).toISOString(),
        items: [...requested].sort().map((packageId) => ({
          packageId,
          downloadCount: (indexOfPackage(packageId) * 37) % 500,
        })),
      },
    };
    if (rttMs > 0) await new Promise((resolve) => { setTimeout(resolve, rttMs); });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

function readCards() {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.c-directory-masonry__item, .c-directory-masonry__initial-item'),
    (element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return {
        key: element.style.viewTransitionName || element.className,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        width: Math.round(width * 10) / 10,
        height: Math.round(height * 10) / 10,
      };
    },
  );
}

/** Samples frames, long tasks, DOM mutations and running animations after a click. */
export function beginSample(label: string): void {
  const frames: SampleFrame[] = [];
  const longTasks: SampleReport['longTasks'][number][] = [];
  let mutations = 0;
  const start = performance.now();

  const mutationObserver = new MutationObserver((records) => { mutations += records.length; });
  mutationObserver.observe(document.body, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  const longTaskObserver = typeof PerformanceObserver === 'undefined'
    ? null
    : new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.push({ start: entry.startTime - start, duration: entry.duration });
      }
    });
  longTaskObserver?.observe({ entryTypes: ['longtask'] });

  window.__directorySample = null;
  window.__directorySampleDone = false;
  window.__directoryCommits = [];
  const sample = () => {
    const time = performance.now() - start;
    const animations = document.getAnimations();
    frames.push({
      time,
      scrollY: window.scrollY,
      animations: animations.length,
      itemAnimations: animations.filter((animation) => {
        const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
        return target instanceof Element && target.classList.contains('c-directory-masonry__item');
      }).length,
      cards: readCards(),
    });
    if (time < SAMPLE_DURATION_MS) {
      requestAnimationFrame(sample);
      return;
    }
    mutationObserver.disconnect();
    longTaskObserver?.disconnect();
    window.__directorySample = {
      label,
      frames,
      longTasks,
      mutations,
      commits: window.__directoryCommits,
      commitTotal: Math.round(
        window.__directoryCommits.reduce((sum, commit) => sum + commit.actualDuration, 0) * 10,
      ) / 10,
      commitMax: Math.round(
        window.__directoryCommits.reduce((value, commit) => Math.max(value, commit.actualDuration), 0) * 10,
      ) / 10,
    };
    window.__directorySampleDone = true;
  };
  requestAnimationFrame(sample);
}
