import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { Blob, File } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { ReadableStream, TransformStream } from 'node:stream/web';
import { TextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import { MessagePort } from 'node:worker_threads';
import { afterAll, afterEach } from 'vitest';

class TestTextEncoder extends NodeTextEncoder {
  override encode(input?: string): ReturnType<InstanceType<typeof NodeTextEncoder>['encode']> {
    return new Uint8Array(super.encode(input)) as ReturnType<InstanceType<typeof NodeTextEncoder>['encode']>;
  }
}

function testStructuredClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

Object.assign(globalThis, {
  Blob,
  File,
  MessagePort,
  ReadableStream,
  TextDecoder,
  TextEncoder: TestTextEncoder,
  TransformStream,
  structuredClone: globalThis.structuredClone ?? testStructuredClone,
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
}

afterEach(() => {
  cleanup();
});

afterAll(() => {
  if (previousReactActEnvironment === undefined) {
    Reflect.deleteProperty(reactActEnvironment, 'IS_REACT_ACT_ENVIRONMENT');
    return;
  }
  reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = previousReactActEnvironment;
});
