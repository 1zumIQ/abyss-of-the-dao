import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeSchemaBoundaryProgram,
  createSchemaBoundaryProgram,
} from '../src/schema-boundary';

const root = resolve(import.meta.dirname, '../../..');
const SCHEMA_ANALYSIS_TIMEOUT_MS = 120_000;

function gitSourceFiles(paths: string[]): string[] {
  return execFileSync('git', [
    '-C',
    root,
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...paths,
  ], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .filter((file) => !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file))
    .filter((file) => !file.includes('/generated/'))
    .filter((file) => existsSync(join(root, file)));
}

function productionWorkspaceRoots(): string[] {
  return ['apps', 'packages'].flatMap((family) => {
    const familyRoot = join(root, family);
    if (!existsSync(familyRoot)) return [];
    return readdirSync(familyRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${family}/${entry.name}`)
      .filter((workspace) => existsSync(join(root, workspace, 'src')));
  });
}

function workspaceProductionFiles(workspace: string): string[] {
  const paths = [`${workspace}/src`];
  if (existsSync(join(root, workspace, 'tooling'))) paths.push(`${workspace}/tooling`);
  return gitSourceFiles(paths);
}

function formatViolations(violations: ReturnType<typeof analyzeSchemaBoundaryProgram>): string[] {
  return violations.map(({ file, line, rule }) => `${file}:${line} ${rule}`);
}

describe('versioned schema boundary', () => {
  const workspaces = productionWorkspaceRoots();
  const files = workspaces.flatMap(workspaceProductionFiles);

  it('tracks untrusted JSON and storage values until a real Zod or versioned codec boundary', () => {
    const violations = workspaces.flatMap((workspace) => {
      const workspaceFiles = workspaceProductionFiles(workspace);
      if (workspaceFiles.length === 0) return [];
      const absoluteFiles = workspaceFiles.map((file) => join(root, file));
      const program = createSchemaBoundaryProgram(join(root, workspace), absoluteFiles);
      const sourceFiles = absoluteFiles.flatMap((pathname) => {
        const sourceFile = program.getSourceFile(pathname);
        return sourceFile ? [sourceFile] : [];
      });
      return analyzeSchemaBoundaryProgram(
        program,
        sourceFiles,
        (sourceFile) => relative(root, sourceFile.fileName),
      );
    });

    expect(formatViolations(violations)).toEqual([]);
  }, SCHEMA_ANALYSIS_TIMEOUT_MS);

  it('rejects fake parsers, aliases, typed JSON writers, and scalar storage coercion', () => {
    const temporaryRoot = mkdtempSync(join(root, 'apps/wiki/.schema-boundary-fixture-'));
    try {
      const badPath = join(temporaryRoot, 'bad.ts');
      const assignmentPath = join(temporaryRoot, 'assignment.ts');
      const functionSummaryPath = join(temporaryRoot, 'function-summary.ts');
      const writerPath = join(temporaryRoot, 'writer.ts');
      const goodPath = join(temporaryRoot, 'good.ts');
      writeFileSync(badPath, `
        const fake = { parse<T>(value: unknown): T { return value as T; } };
        type Payload = { name: string };
        async function badReader(response: Response) {
          const raw: unknown = await response.json();
          let alias: unknown;
          alias = raw;
          return fake.parse<Payload>(alias).name;
        }
        function unsafeConsumer(value: unknown): string {
          return (value as Payload).name;
        }
        async function badParameterFlow(response: Response) {
          const raw: unknown = await response.json();
          return unsafeConsumer(raw);
        }
        function badWriter(body: Payload) {
          return Response.json(body);
        }
        function badStorage() {
          const raw = window.localStorage.getItem('marker');
          return Boolean(raw) || raw === '1';
        }
      `, 'utf8');
      writeFileSync(assignmentPath, `
        type Payload = { name: string };
        async function badPropertyAssignment(response: Response) {
          const holder: { value: unknown } = { value: null };
          holder.value = await response.json();
          return (holder.value as Payload).name;
        }
        async function badElementAssignment(response: Response) {
          const holder: unknown[] = [];
          holder[0] = await response.json();
          return (holder[0] as Payload).name;
        }
        async function badDestructuringAssignment(response: Response) {
          let alias: unknown;
          ({ value: alias } = { value: await response.json() });
          return (alias as Payload).name;
        }
      `, 'utf8');
      writeFileSync(functionSummaryPath, `
        import { z } from 'zod';
        type Payload = { name: string };
        const payloadSchema = z.object({ name: z.string() });
        const readJson = async (response: Response) => response.json();
        function unrelatedValidation(value: Payload): Payload {
          payloadSchema.parse({ name: 'constant' });
          return value;
        }
        async function badArrowReturn(response: Response) {
          const raw = await readJson(response);
          return (raw as Payload).name;
        }
        async function badUnrelatedSanitizer(response: Response) {
          const raw = await response.json();
          return unrelatedValidation(raw).name;
        }
      `, 'utf8');
      writeFileSync(writerPath, `
        import { NextResponse } from 'next/server';
        type Payload = { name: string };
        const NativeResponse = Response;
        const nextJson = NextResponse.json;
        const stringify = JSON.stringify;
        function serialize(body: Payload): string {
          return stringify(body);
        }
        function badResponseAliases(body: Payload): void {
          NativeResponse.json(body);
          nextJson(body);
        }
        function badResponseSerialization(body: Payload): void {
          new Response(stringify(body));
          new Response(serialize(body));
        }
      `, 'utf8');
      writeFileSync(goodPath, `
        import { z } from 'zod';
        const payloadSchema = z.object({ name: z.string() });
        const jsonValueSchema = z.json();
        const jsonContainerSchema = z.strictObject({ value: jsonValueSchema });
        const NativeResponse = Response;
        const nativeJson = Response.json;
        const stringify = JSON.stringify;
        const decodePayload = (value: unknown) => payloadSchema.parse(value);
        function serializePayload(value: unknown): string {
          return stringify(payloadSchema.parse(value));
        }
        async function goodReader(response: Response) {
          const raw: unknown = await response.json();
          return payloadSchema.parse(raw).name;
        }
        function goodWriter(body: unknown) {
          return Response.json(payloadSchema.parse(body));
        }
        function goodJsonSchema(body: unknown) {
          return jsonContainerSchema.parse(body).value;
        }
        function goodStorage() {
          const raw = window.localStorage.getItem('marker');
          if (raw === null) return undefined;
          return z.literal('1').parse(raw);
        }
        async function goodAssignments(response: Response) {
          const holder: { value: unknown } = { value: null };
          holder.value = payloadSchema.parse(await response.json());
          return holder.value.name;
        }
        async function goodArrowDecoder(response: Response) {
          return decodePayload(await response.json()).name;
        }
        function goodAliasWriters(body: unknown): Response {
          NativeResponse.json(payloadSchema.parse(body));
          nativeJson(payloadSchema.parse(body));
          return new Response(serializePayload(body));
        }
      `, 'utf8');

      const program = createSchemaBoundaryProgram(join(root, 'apps/wiki'), [
        badPath,
        assignmentPath,
        functionSummaryPath,
        writerPath,
        goodPath,
      ]);
      const badSource = program.getSourceFile(badPath);
      const assignmentSource = program.getSourceFile(assignmentPath);
      const functionSummarySource = program.getSourceFile(functionSummaryPath);
      const writerSource = program.getSourceFile(writerPath);
      const goodSource = program.getSourceFile(goodPath);
      expect(badSource).toBeDefined();
      expect(assignmentSource).toBeDefined();
      expect(functionSummarySource).toBeDefined();
      expect(writerSource).toBeDefined();
      expect(goodSource).toBeDefined();
      if (!badSource || !assignmentSource || !functionSummarySource || !writerSource || !goodSource) {
        throw new Error('Synthetic boundary fixtures were not loaded');
      }

      const badRules = analyzeSchemaBoundaryProgram(program, [badSource]).map(({ rule }) => rule);
      expect(badRules).toEqual(expect.arrayContaining([
        'reads unvalidated boundary property',
        'passes unvalidated boundary value to non-decoder',
        'unvalidated JSON response body',
        'coerces unvalidated storage or JSON value',
        'compares unvalidated boundary value',
      ]));
      const assignmentRules = analyzeSchemaBoundaryProgram(
        program,
        [assignmentSource],
      ).map(({ rule }) => rule);
      expect(assignmentRules.filter((rule) => rule === 'concrete boundary type assertion')).toHaveLength(3);

      const functionSummaryRules = analyzeSchemaBoundaryProgram(
        program,
        [functionSummarySource],
      ).map(({ rule }) => rule);
      expect(functionSummaryRules).toEqual(expect.arrayContaining([
        'concrete boundary type assertion',
        'passes unvalidated boundary value to non-decoder',
      ]));

      const writerRules = analyzeSchemaBoundaryProgram(
        program,
        [writerSource],
      ).map(({ rule }) => rule);
      expect(writerRules.filter((rule) => rule === 'unvalidated JSON response body')).toHaveLength(4);
      expect(analyzeSchemaBoundaryProgram(program, [goodSource])).toEqual([]);
    } finally {
      rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }, SCHEMA_ANALYSIS_TIMEOUT_MS);

  it('keeps extensible object decoding away from exact-key compatibility checks', () => {
    const violations = files
      .filter((file) => readFileSync(join(root, file), 'utf8').includes('hasExactKeys'));
    expect(violations).toEqual([]);
  });

  it('consumes the shared schema package only through its public subpath', () => {
    const publicSchemaSubpaths = new Set([
      '@daoyuan/schema/canonical-json',
      '@daoyuan/schema/text',
      '@daoyuan/schema/versioned-envelope',
    ]);
    const violations: string[] = [];
    for (const file of gitSourceFiles(['apps', 'packages', 'tooling'])) {
      const source = readFileSync(join(root, file), 'utf8');
      for (const match of source.matchAll(/from\s+['"](@daoyuan\/schema[^'"]*)['"]/g)) {
        if (!publicSchemaSubpaths.has(match[1])) {
          violations.push(`${file}: ${match[1]}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the architecture facts source and shared package in place', () => {
    expect(existsSync(join(root, 'docs/architecture/schema-evolution.md'))).toBe(true);
    expect(existsSync(join(root, 'docs/decisions/2026-07-16-versioned-schema-envelopes.md'))).toBe(true);
    expect(existsSync(join(root, 'packages/schema/src/text.ts'))).toBe(true);
    expect(existsSync(join(root, 'packages/schema/src/canonical-json.ts'))).toBe(true);
    expect(existsSync(join(root, 'packages/schema/src/versioned-envelope.ts'))).toBe(true);
    expect(existsSync(join(root, 'packages/catalog-data/src/source/source-json.ts'))).toBe(true);
    expect(readFileSync(
      join(root, 'apps/wiki/src/modules/auth/discord-oauth/server/callback-response.ts'),
      'utf8',
    )).not.toContain('JSON.parse');
  });
});
