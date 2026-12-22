import { describe, expect, it } from 'vitest';

import {
  isLoopbackHostname,
  parseHttpOrigin,
  parseHttpsOrigin,
  parseHttpsOrLoopbackOrigin,
} from '@daoyuan/schema/origin';

describe('exact origins', () => {
  it.each([
    // value, any HTTP(S), HTTPS, HTTPS or loopback
    ['https://daoyuan.example', true, true, true],
    ['https://daoyuan.example:8443', true, true, true],
    ['http://daoyuan.example', true, false, false],
    ['http://localhost:3000', true, false, true],
    ['http://127.0.0.1:3000', true, false, true],
    ['http://[::1]:3000', true, false, true],
    ['http://127.0.0.2:3000', true, false, false],
    ['http://localhost.example', true, false, false],
  ])('classifies %s by scheme and host', (value, http, https, loopback) => {
    expect(parseHttpOrigin(value)?.origin).toBe(http ? value : undefined);
    expect(parseHttpsOrigin(value)?.origin).toBe(https ? value : undefined);
    expect(parseHttpsOrLoopbackOrigin(value)?.origin).toBe(loopback ? value : undefined);
  });

  it.each([
    undefined,
    '',
    'null',
    'daoyuan.example',
    ' https://daoyuan.example',
    'https://daoyuan.example ',
    'https://daoyuan.example/',
    'https://daoyuan.example/path',
    'https://daoyuan.example?query',
    'https://daoyuan.example#fragment',
    'https://user:secret@daoyuan.example',
    'https://daoyuan.example:443',
    'HTTPS://DAOYUAN.EXAMPLE',
    'https://道渊.example',
    'ftp://daoyuan.example',
    'ws://localhost:3000',
    'blob:https://daoyuan.example/id',
    'javascript:alert(1)',
  ])('refuses %j in every form', (value) => {
    expect(parseHttpOrigin(value)).toBeNull();
    expect(parseHttpsOrigin(value)).toBeNull();
    expect(parseHttpsOrLoopbackOrigin(value)).toBeNull();
  });

  it('recognizes only the loopback names a URL prints', () => {
    expect(['localhost', '127.0.0.1', '[::1]'].every(isLoopbackHostname)).toBe(true);
    expect(['', '::1', '0.0.0.0', '127.0.0.2', 'localhost.example'].some(isLoopbackHostname)).toBe(false);
  });
});
