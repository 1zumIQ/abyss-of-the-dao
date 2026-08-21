// Wiki jsdom tests render next/link, which needs an IntersectionObserver that
// never reports visibility so links stop flipping visibility via idle-callback
// state updates outside act. The shared config setup cannot install this
// globally because the Scripts applause widget element relies on
// IntersectionObserver being undefined (falling back to immediate prewarm) or
// firing (prewarm on intersect).
import { installNeverFiringIntersectionObserver } from '@daoyuan/config/testing/intersection-observer';
import { configure } from '@testing-library/react';

installNeverFiringIntersectionObserver();

// The 1s testing-library default assumes an idle machine; under the parallel
// turbo gate jsdom forks are CPU-starved and legitimate async chains (search
// index loads, sheet transitions) exceed it. Match the suite's 30s test
// budget with a 10s async-util budget; satisfied waits still return on the
// first poll, so only genuinely stuck assertions pay the timeout.
configure({ asyncUtilTimeout: 10_000 });
