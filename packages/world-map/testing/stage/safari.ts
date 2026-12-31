import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, served } from '../../tooling/kit/browser';

/**
 * Opens a page of this workspace in Safari's own engine, which only a Mac has, runs a script in it once it is titled `ready`,
 * and gives what that returns. What a frame costs differs widely between the engines.
 */
export const inSafari = <Result>(page: string, script: string, { width, height }: Readonly<{ width: number; height: number }>) => served(page, async (url): Promise<Result> => {
  const program = path.join(MADE, 'safari');
  const [asked, answer] = [`${program}-asked.js`, `${program}-answer.json`];
  mkdirSync(MADE, { recursive: true });
  spawnSync('xcrun', ['swiftc', '-O', '-o', program, path.join(import.meta.dirname, 'safari.swift')], { stdio: 'inherit' });
  writeFileSync(asked, script);
  const [status] = await once(spawn(program, [url, String(width), String(height), asked, answer], { stdio: 'inherit' }), 'close') as [number | null];
  if (status !== 0) throw new Error('Safari could not run the page');
  return JSON.parse(readFileSync(answer, 'utf8')) as Result;
});
