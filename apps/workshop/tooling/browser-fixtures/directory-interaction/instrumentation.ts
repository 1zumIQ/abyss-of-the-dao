export type SampleFrame = Readonly<{
  /** Milliseconds since the sample started. */
  time: number;
  scrollY: number;
  /** WAAPI animations on masonry wrappers: reorder FLIP and entry fade-in. */
  itemAnimations: number;
  /** CSS reveal animations on card roots. */
  cardAnimations: number;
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
  }
}

let directoryCommitTotal = 0;
let directoryCommitMax = 0;

/** Called by the fixture Profiler and reset when capture begins. */
export function recordDirectoryCommit(actualDuration: number): void {
  directoryCommitTotal += actualDuration;
  directoryCommitMax = Math.max(directoryCommitMax, actualDuration);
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

/** Samples frames, long tasks, card animations and React commit cost after a click. */
export function beginSample(label: string): void {
  const frames: SampleFrame[] = [];
  const longTasks: SampleReport['longTasks'][number][] = [];
  const start = performance.now();
  directoryCommitTotal = 0;
  directoryCommitMax = 0;

  const longTaskObserver = typeof PerformanceObserver === 'undefined'
    ? null
    : new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.push({ start: entry.startTime - start, duration: entry.duration });
      }
    });
  longTaskObserver?.observe({ entryTypes: ['longtask'] });

  window.__directorySample = null;
  const sample = () => {
    const time = performance.now() - start;
    const animations = document.getAnimations();
    const targetOf = (animation: Animation) => (
      animation.effect instanceof KeyframeEffect ? animation.effect.target : null
    );
    frames.push({
      time,
      scrollY: window.scrollY,
      itemAnimations: animations.filter((animation) => {
        const target = targetOf(animation);
        return target instanceof Element && target.classList.contains('c-directory-masonry__item');
      }).length,
      cardAnimations: animations.filter((animation) => (
        targetOf(animation) instanceof HTMLElement
        && (targetOf(animation) as HTMLElement).tagName === 'ARTICLE'
        && 'animationName' in animation
      )).length,
      cards: readCards(),
    });
    if (time < SAMPLE_DURATION_MS) {
      requestAnimationFrame(sample);
      return;
    }
    longTaskObserver?.disconnect();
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
