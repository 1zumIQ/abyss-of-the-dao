import '@testing-library/jest-dom';
import { Blob, File } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { ReadableStream, TransformStream } from 'node:stream/web';
import { TextDecoder, TextEncoder as NodeTextEncoder } from 'node:util';
import { MessagePort } from 'node:worker_threads';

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

const { fetch, Headers, Request, Response } = require('undici');

Object.assign(globalThis, {
  fetch,
  Headers,
  Request,
  Response,
});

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
