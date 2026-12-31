type SampleFrame = Readonly<{
  /** Milliseconds since the sample started. */
  time: number;
  scrollY: number;
  /** WAAPI animations on masonry wrappers: reorder FLIP and entry fade-in. */
  itemAnimations: number;
  /** Position of every mounted card, keyed by its view-transition name. */
  cards: readonly Readonly<{ key: string; x: number; y: number; width: number; height: number }>[];
}>;

export type SampleReport = Readonly<{
  label: string;
  frames: readonly SampleFrame[];
  longTasks: readonly Readonly<{ start: number; duration: number }>[];
  /** Profiler commit time separates React rendering from layout/paint in the capture window. */
  commitTotal: number;
  commitMax: number;
}>;

declare global {
  interface Window {
    __directorySample: SampleReport | null;
    releaseDownloadCounts: () => void;
    restoreDownloadCounts: () => void;
  }
}

let directoryCommitTotal = 0;
let directoryCommitMax = 0;

/** Called by the fixture Profiler and reset when capture begins. */
export function recordDirectoryCommit(actualDuration: number): void {
  directoryCommitTotal += actualDuration;
  directoryCommitMax = Math.max(directoryCommitMax, actualDuration);
}

function indexOfPackage(packageId: string): number {
  return Number(packageId.split('_').at(-1) ?? 0);
}

/**
 * Keep the response pending until the test has inspected the real loading
 * state. The hook still runs its ordinary fetch, decode and SWR path.
 */
export function installDownloadCountsStub(pending?: Promise<void>): void {
  let failing = new URLSearchParams(location.search).get('counts') === 'fail';
  window.restoreDownloadCounts = () => { failing = false; };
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
    await pending;
    // `?counts=fail` refuses every read until a test clears it.
    if (failing) return new Response(null, { status: 404 });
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

/** Samples frames, long tasks, card animations and React commit cost after a click. */
export function beginSample(label: string): void {
  const frames: SampleFrame[] = [];
  const longTasks: SampleReport['longTasks'][number][] = [];
  const start = performance.now();
  directoryCommitTotal = 0;
  directoryCommitMax = 0;

  const benchmark = new URLSearchParams(location.search).has('benchmark');
  const recordTasks = (entries: PerformanceEntry[]) => {
    for (const entry of entries) longTasks.push({ start: entry.startTime - start, duration: entry.duration });
  };
  const longTaskObserver = benchmark ? new PerformanceObserver((list) => recordTasks(list.getEntries())) : null;
  longTaskObserver?.observe({ entryTypes: ['longtask'] });

  window.__directorySample = null;
  let animated = false;
  const sample = () => {
    const time = performance.now() - start;
    const itemAnimations = document.getAnimations().filter((animation) => (
      animation.effect instanceof KeyframeEffect && animation.effect.target instanceof Element
      && animation.effect.target.classList.contains('c-directory-masonry__item')
    )).length;
    if (itemAnimations) animated = true;
    // Keep the original observation window for comparable timing samples.
    // Ordinary checks wait only for the reorder to finish.
    const done = animated && !itemAnimations && (!benchmark || time >= 1_500);
    frames.push({
      time,
      scrollY: window.scrollY,
      itemAnimations,
      // Avoid forcing layout on each measured frame.
      cards: !benchmark || done ? readCards() : [],
    });
    if (!done) {
      requestAnimationFrame(sample);
      return;
    }
    if (longTaskObserver) {
      recordTasks(longTaskObserver.takeRecords());
      longTaskObserver.disconnect();
    }
    window.__directorySample = {
      label,
      frames,
      longTasks,
      commitTotal: Math.round(directoryCommitTotal * 10) / 10,
      commitMax: Math.round(directoryCommitMax * 10) / 10,
    };
  };
  requestAnimationFrame(sample);
}
