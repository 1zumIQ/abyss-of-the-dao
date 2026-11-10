import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGeneratedAtForSourceFiles, getSourceCommitForSourceFiles } from '@daoyuan/data/catalog-sources';

let directory: string;
let repository: string;

function git(...args: string[]): string {
  return execFileSync('git', ['-C', repository, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commit(timestamp: string) {
  git('add', '.');
  execFileSync('git', ['-C', repository, '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Fixture input'], {
    env: { ...process.env, GIT_AUTHOR_DATE: timestamp, GIT_COMMITTER_DATE: timestamp },
    stdio: 'pipe',
  });
}

function write(relativePath: string, contents: string) {
  const pathname = path.join(repository, relativePath);
  fs.mkdirSync(path.dirname(pathname), { recursive: true });
  fs.writeFileSync(pathname, contents);
  return pathname;
}

beforeEach(() => {
  vi.stubEnv('SOURCE_DATE_EPOCH', '');
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-timestamps-'));
  repository = path.join(directory, 'repository');
  fs.mkdirSync(repository);
  git('init', '-q', '-b', 'trunk');
  git('config', 'user.name', 'Catalog test');
  git('config', 'user.email', 'catalog@example.invalid');
  git('config', 'commit.gpgsign', 'false');
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe('catalog generation timestamps', () => {
  it('retains source time across package moves, but dates content edits', () => {
    const original = write('packages/catalog-data/data/catalog/input.json', '{"value":1}\n');
    commit('2026-09-17T09:57:38Z');
    const moved = path.join(repository, 'packages/data/data/catalog/input.json');
    fs.mkdirSync(path.dirname(moved), { recursive: true });
    fs.renameSync(original, moved);
    commit('2026-10-25T13:03:50Z');
    vi.stubEnv('SOURCE_DATE_EPOCH', '0');

    expect(getGeneratedAtForSourceFiles([moved], repository).toISOString())
      .toBe('2026-09-17T09:57:38.000Z');

    write('packages/data/data/catalog/input.json', '{"value":2}\n');
    commit('2026-10-26T00:00:00Z');
    expect(getGeneratedAtForSourceFiles([moved], repository).toISOString())
      .toBe('2026-10-26T00:00:00.000Z');
  });

  it('counts a content edit made during a rename', () => {
    // Keep enough unchanged content for Git's default heuristic to consider
    // this an edited rename, rather than an unrelated delete/add pair.
    const content = `${JSON.stringify({
      values: Array.from({ length: 100 }, (_, index) => `Fixture value ${index}`),
    }, null, 2)}\n`;
    const original = write('old/input.json', content);
    commit('2026-09-17T09:57:38Z');
    fs.unlinkSync(original);
    const moved = write('new/input.json', content.replace('Fixture value 50', 'Edited value 50'));
    commit('2026-10-25T13:03:50Z');
    expect(getGeneratedAtForSourceFiles([moved], repository).toISOString())
      .toBe('2026-10-25T13:03:50.000Z');
  });

  it('uses the newest content timestamp across all inputs rather than the latest move', () => {
    const first = write('first.json', 'first');
    commit('2026-09-17T09:57:38Z');
    const second = write('second.json', 'second');
    const third = write('third.json', 'third');
    commit('2026-09-17T12:00:00Z');
    write('second.json', 'updated second');
    commit('2026-09-18T00:00:00Z');
    const moved = path.join(repository, 'moved.json');
    fs.renameSync(first, moved);
    commit('2026-10-25T13:03:50Z');
    expect(getGeneratedAtForSourceFiles([moved, second, third], repository).toISOString())
      .toBe('2026-09-18T00:00:00.000Z');
  });

  it('names the newest content commit across inputs, unchanged by later moves and other files', () => {
    const first = write('first.json', 'first');
    const second = write('second.json', 'second');
    commit('2026-09-17T00:00:00Z');
    write('second.json', 'updated second');
    commit('2026-09-18T00:00:00Z');
    const edited = git('rev-parse', 'HEAD');
    const moved = path.join(repository, 'moved.json');
    fs.renameSync(first, moved);
    write('unrelated.json', 'unrelated');
    commit('2026-09-19T00:00:00Z');

    expect(getSourceCommitForSourceFiles([moved, second], repository)).toBe(edited);
    vi.stubEnv('SOURCE_DATE_EPOCH', '0');
    expect(() => getSourceCommitForSourceFiles([write('uncommitted.json', 'new')], repository))
      .toThrow('source commit');
  });

  it('dates content introduced when resolving a merge conflict', () => {
    const source = write('input.json', '{"value":0}\n');
    commit('2026-09-17T00:00:00Z');
    git('switch', '-qc', 'feature');
    write('input.json', '{"value":1}\n');
    commit('2026-09-18T00:00:00Z');
    git('switch', '-q', 'trunk');
    write('input.json', '{"value":2}\n');
    commit('2026-09-19T00:00:00Z');
    expect(() => git('merge', '--no-commit', 'feature')).toThrow();
    write('input.json', '{"value":3}\n');
    commit('2026-09-20T00:00:00Z');

    expect(getGeneratedAtForSourceFiles([source], repository).toISOString())
      .toBe('2026-09-20T00:00:00.000Z');

    const moved = path.join(repository, 'moved.json');
    fs.renameSync(source, moved);
    commit('2026-09-21T00:00:00Z');
    expect(getGeneratedAtForSourceFiles([moved], repository).toISOString())
      .toBe('2026-09-20T00:00:00.000Z');
  });

  it.each(['content', 'rename'] as const)('retains the input timestamp when merging an unchanged %s from a branch', (kind) => {
    let source = write('input.json', '{"value":0}\n');
    commit('2026-09-17T00:00:00Z');
    git('switch', '-qc', 'feature');
    if (kind === 'rename') {
      const moved = path.join(repository, 'moved.json');
      fs.renameSync(source, moved);
      source = moved;
    } else {
      write('input.json', '{"value":1}\n');
    }
    commit('2026-09-18T00:00:00Z');
    git('switch', '-q', 'trunk');
    write('notes.txt', 'Unrelated change.\n');
    commit('2026-09-19T00:00:00Z');
    git('merge', '--no-commit', 'feature');
    commit('2026-09-20T00:00:00Z');

    expect(getGeneratedAtForSourceFiles([source], repository).toISOString())
      .toBe(kind === 'rename' ? '2026-09-17T00:00:00.000Z' : '2026-09-18T00:00:00.000Z');
  });

  it.each(['trunk', 'feature'] as const)('follows an edit through a rename on the other merge parent: %s', (target) => {
    const original = write('input.json', '{"value":0}\n');
    commit('2026-09-01T00:00:00Z');
    git('switch', '-qc', 'feature');
    const moved = path.join(repository, 'moved.json');
    fs.renameSync(original, moved);
    commit('2026-09-02T00:00:00Z');
    git('switch', '-q', 'trunk');
    write('input.json', '{"value":1}\n');
    commit('2026-09-03T00:00:00Z');
    git('switch', '-q', target);
    git('merge', '--no-commit', target === 'trunk' ? 'feature' : 'trunk');
    commit('2026-09-04T00:00:00Z');

    expect(fs.readFileSync(moved, 'utf8')).toBe('{"value":1}\n');
    expect(getGeneratedAtForSourceFiles([moved], repository).toISOString())
      .toBe('2026-09-03T00:00:00.000Z');
  });

  it.each(['untracked', 'no-git', 'shallow'] as const)(
    'requires an epoch when source history is incomplete: %s', (kind) => {
      const sources = [write('input.json', '{"value":1}\n')];
      if (kind === 'untracked') {
        commit('2026-09-17T09:57:38Z');
        sources.push(write('new-input.json', '{"value":2}\n'));
      } else if (kind === 'shallow') {
        commit('2026-09-17T09:57:38Z');
        write('unrelated.txt', 'not a data change');
        commit('2026-10-25T13:03:50Z');
        const clone = path.join(directory, 'shallow');
        git('clone', '-q', '--depth=1', pathToFileURL(repository).href, clone);
        repository = clone;
        sources[0] = path.join(repository, 'input.json');
        expect(git('rev-parse', '--is-shallow-repository')).toBe('true');
      } else if (kind === 'no-git') {
        repository = path.join(directory, 'export');
        fs.mkdirSync(repository);
        sources[0] = write('input.json', '{"value":1}\n');
      }

      expect(() => getGeneratedAtForSourceFiles(sources, repository))
        .toThrow('full source history or set SOURCE_DATE_EPOCH');
      vi.stubEnv('SOURCE_DATE_EPOCH', '1789639058');
      expect(getGeneratedAtForSourceFiles(sources, repository).toISOString())
        .toBe('2026-09-17T09:57:38.000Z');
      vi.stubEnv('SOURCE_DATE_EPOCH', '0');
      expect(getGeneratedAtForSourceFiles(sources, repository).toISOString())
        .toBe('1970-01-01T00:00:00.000Z');
      if (kind === 'shallow') {
        git('fetch', '-q', '--unshallow');
        expect(getGeneratedAtForSourceFiles(sources, repository).toISOString())
          .toBe('2026-09-17T09:57:38.000Z');
      }
    },
  );

  it.each(['-1', 'abc', '1.5', '999999999999999999999999'])('rejects invalid fallback epochs: %s', (epoch) => {
    const source = write('input.json', '{}\n');
    vi.stubEnv('SOURCE_DATE_EPOCH', epoch);
    expect(() => getGeneratedAtForSourceFiles([source], repository)).toThrow('SOURCE_DATE_EPOCH');
  });
});
