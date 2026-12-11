import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { Blob, Buffer, File } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { ReadableStream, TransformStream } from 'node:stream/web';
import { TextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import { MessagePort } from 'node:worker_threads';
import { afterAll, afterEach } from 'vitest';

class TestTextEncoder extends NodeTextEncoder {
  // Node's encoder returns a Uint8Array of Node's realm, which fails the
  // `instanceof Uint8Array` checks of code running under jsdom. Encode straight
  // into an array of this realm, sized exactly, rather than copying Node's
  // result: capacity tests encode payloads of more than 100 MiB.
  override encode(input = ''): ReturnType<InstanceType<typeof NodeTextEncoder>['encode']> {
    const text = String(input);
    const output = new Uint8Array(Buffer.byteLength(text, 'utf8'));
    this.encodeInto(text, output);
    return output as ReturnType<InstanceType<typeof NodeTextEncoder>['encode']>;
  }
}

Object.assign(globalThis, {
  Blob,
  File,
  MessagePort,
  ReadableStream,
  TextDecoder,
  TextEncoder: TestTextEncoder,
  TransformStream,
});

Object.defineProperty(globalThis, 'crypto', {
  configurable: true,
  value: webcrypto,
});

const { fetch, Headers, Request, Response } = await import('undici');

Object.assign(globalThis, {
  fetch,
  Headers,
  Request,
  Response,
});

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};
const previousReactActEnvironment =
  reactActEnvironment.IS_REACT_ACT_ENVIRONMENT;

reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;

const resourceTimingPerformance = performance as Performance & {
  markResourceTiming?: () => void;
};

if (typeof resourceTimingPerformance.markResourceTiming !== 'function') {
  Object.defineProperty(resourceTimingPerformance, 'markResourceTiming', {
    configurable: true,
    value: () => undefined,
  });
}

if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
}

if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => undefined;
}

if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.releasePointerCapture) {
  HTMLElement.prototype.releasePointerCapture = () => undefined;
}

if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => undefined;
}

if (typeof Element !== 'undefined' && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => undefined;
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });

  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => {
        const maxRem = /^\(max-width:\s*(\d+(?:\.\d+)?)rem\)$/u.exec(query);
        return {
          get matches() {
            return maxRem ? window.innerWidth <= Number(maxRem[1]) * 16 : false;
          },
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
            if (type === 'change') window.addEventListener('resize', listener);
          },
          removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
            if (type === 'change') window.removeEventListener('resize', listener);
          },
          dispatchEvent: () => false,
        };
      },
    });
  }
}

// Vaul injects keyframe rules into document.head on import; jsdom never emits
// animationend, which would leave Radix Presence waiting forever on close.
if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = '[data-vaul-drawer], [data-vaul-overlay] { animation-name: none !important; transition: none !important; }';
  document.head.append(style);
}

// findBy*/waitFor default to 1s, which a render or lazy chunk can exceed when
// several worktrees' test pools share the machine. Stay under Vitest's 5s
// default test timeout so a missing element still reports the DOM.
configure({ asyncUtilTimeout: 4_000 });

afterEach(() => {
  cleanup();
});

// CodeMirror measures cursor/marker positions through Range geometry APIs that
// jsdom never implemented. Without a stub, any deferred layout measure (rAF)
// that lands while an editor is still mounted logs a TypeError, which the
// strict console guards turn into a flaky failure. jsdom renders no layout, so
// an empty rect set is the faithful answer.
if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => [] as DOMRect[],
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      toJSON() {
        return {};
      },
    }),
  });
}

afterAll(() => {
  if (previousReactActEnvironment === undefined) {
    Reflect.deleteProperty(reactActEnvironment, 'IS_REACT_ACT_ENVIRONMENT');
    return;
  }
  reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = previousReactActEnvironment;
});
