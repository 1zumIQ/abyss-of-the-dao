import path from 'node:path';
import { builtinModules } from 'node:module';
import type {
  ModuleBoundaryConfig,
  ModuleRuntimeKind,
  RatchetRule,
} from './config';
import type { ImportEdge, ImportGraph, ImportGraphNode } from './graph';
import { projectRelativePath } from './graph';

export type BoundaryRuleId =
  | RatchetRule
  | 'stale-ratchet-exception'
  | 'file-cycle'
  | 'client-runtime-poisoning'
  | 'invalid-boundary-config'
  | 'unregistered-strict-source'
  | 'missing-public-entry'
  | 'deep-import'
  | 'disallowed-entry-edge'
  | 'strict-source-imports-legacy'
  | 'private-area-import'
  | 'runtime-boundary';

export type BoundaryIssue = {
  rule: BoundaryRuleId;
  message: string;
  from?: string;
  to?: string;
};

export type BoundaryReport = {
  issues: readonly BoundaryIssue[];
  ratchetedViolationCount: number;
  sourceFileCount: number;
};

type SourceArea = {
  id: string;
  sourceRoot: string;
  runtimeKind: ModuleRuntimeKind;
  publicEntry?: {
    entryFile: string;
    importPath: string;
  };
};

const serverSensitiveImports = new Set([
  'server-only',
  'next/server',
  'next/headers',
  'next/cache',
  'next/og',
]);
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
const routeConventionNames = new Set(['page', 'layout', 'route', 'loading']);

export function evaluateModuleBoundaries(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): BoundaryReport {
  const issues: BoundaryIssue[] = [];
  const configIssues = validateConfig(graph, config);
  issues.push(...configIssues);

  const rawRatchetedIssues = [
    ...findRouteInboundImports(graph),
    ...findClientServerTypeImports(graph),
  ];
  const ratchetResult = applyRatchet(rawRatchetedIssues, config);
  issues.push(...ratchetResult.issues);
  issues.push(...findFileCycles(graph));
  issues.push(...findClientRuntimePoisoning(graph));
  if (configIssues.length === 0) {
    issues.push(...findStrictArchitectureIssues(graph, config));
  }

  return {
    issues: sortIssues(deduplicateIssues(issues)),
    ratchetedViolationCount: ratchetResult.matchedCount,
    sourceFileCount: graph.nodes.size,
  };
}

function findRouteInboundImports(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  for (const node of graph.nodes.values()) {
    for (const edge of node.imports) {
      if (!edge.to || !isNextRouteConventionFile(graph, edge.to)) continue;
      issues.push({
        rule: 'route-inbound-import',
        from: projectRelativePath(graph, node.file),
        to: projectRelativePath(graph, edge.to),
        message: `Production source imports a Next.js route convention file at line ${edge.line}.`,
      });
    }
  }
  return issues;
}

function findClientServerTypeImports(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  for (const node of graph.nodes.values()) {
    if (!node.directives.has('use client')) continue;
    for (const edge of node.imports) {
      if (!edge.typeOnly || !edge.to || !isLegacyServerPath(graph, edge.to)) continue;
      issues.push({
        rule: 'client-server-type-import',
        from: projectRelativePath(graph, node.file),
        to: projectRelativePath(graph, edge.to),
        message: `Client entry imports a type from the legacy server tree at line ${edge.line}.`,
      });
    }
  }
  return issues;
}

function findClientRuntimePoisoning(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const clientRoots = [...graph.nodes.values()].filter((node) => node.directives.has('use client'));
  for (const root of clientRoots) {
    const queue: Array<{ node: ImportGraphNode; chain: string[] }> = [{
      node: root,
      chain: [projectRelativePath(graph, root.file)],
    }];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || visited.has(current.node.file)) continue;
      visited.add(current.node.file);
      if (current.node !== root && current.node.directives.has('use server')) continue;

      const poison = runtimePoison(graph, current.node);
      if (poison.length > 0) {
        issues.push({
          rule: 'client-runtime-poisoning',
          from: projectRelativePath(graph, root.file),
          to: projectRelativePath(graph, current.node.file),
          message: `${poison.join(', ')} reached through ${current.chain.join(' -> ')}.`,
        });
        continue;
      }

      for (const edge of current.node.imports) {
        if (edge.typeOnly || !edge.to) continue;
        const target = graph.nodes.get(edge.to);
        if (!target || visited.has(target.file)) continue;
        queue.push({
          node: target,
          chain: [...current.chain, projectRelativePath(graph, target.file)],
        });
      }
    }
  }
  return issues;
}

function runtimePoison(graph: ImportGraph, node: ImportGraphNode): string[] {
  const reasons: string[] = [];
  if (isLegacyServerPath(graph, node.file)) reasons.push('legacy server module');
  for (const edge of node.imports) {
    if (edge.typeOnly) continue;
    if (isServerSensitiveSpecifier(edge.specifier)) reasons.push(`server import ${edge.specifier}`);
  }
  for (const name of node.environmentVariables) {
    if (name !== 'NODE_ENV' && !name.startsWith('NEXT_PUBLIC_')) reasons.push(`private env ${name}`);
  }
  if (node.hasDynamicEnvironmentAccess) reasons.push('dynamic process.env access');
  return [...new Set(reasons)];
}

function findFileCycles(graph: ImportGraph): BoundaryIssue[] {
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes.values()) {
    adjacency.set(node.file, node.imports
      .map((edge) => edge.to)
      .filter((target): target is string => Boolean(target && graph.nodes.has(target))));
  }

  const components = stronglyConnectedComponents(adjacency);
  return components
    .filter((component) => component.length > 1 || adjacency.get(component[0])?.includes(component[0]))
    .map((component) => {
      const files = component.map((file) => projectRelativePath(graph, file)).sort();
      return {
        rule: 'file-cycle' as const,
        from: files[0],
        to: files.at(-1),
        message: `Circular file dependency: ${files.join(' -> ')}.`,
      };
    });
}

function findStrictArchitectureIssues(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const areas = createSourceAreas(config);
  const allowedEdges = new Set(config.allowedEntryEdges.map((edge) => `${edge.from}\0${edge.to}`));

  for (const entry of config.publicEntries) {
    if (!graph.nodes.has(path.resolve(graph.projectRoot, entry.entryFile))) {
      issues.push({
        rule: 'missing-public-entry',
        from: entry.entryFile,
        message: `Registered public entry ${entry.id} does not exist.`,
      });
    }
  }

  for (const node of graph.nodes.values()) {
    const sourcePath = projectRelativePath(graph, node.file);
    const sourceArea = findArea(sourcePath, areas);
    if (isStrictPath(sourcePath, config) && !sourceArea) {
      issues.push({
        rule: 'unregistered-strict-source',
        from: sourcePath,
        message: 'Source under a strict architecture root is not owned by a registered entry or private area.',
      });
      continue;
    }
    if (sourceArea) issues.push(...validateAreaRuntime(graph, node, sourceArea));

    for (const edge of node.imports) {
      if (!edge.to) continue;
      const targetPath = projectRelativePath(graph, edge.to);
      const targetArea = findArea(targetPath, areas);
      if (!targetArea && !isStrictPath(targetPath, config)) {
        if (sourceArea) {
          issues.push({
            rule: 'strict-source-imports-legacy',
            from: sourcePath,
            to: targetPath,
            message: 'Strict architecture source imports a legacy implementation path.',
          });
        }
        continue;
      }
      if (!targetArea) {
        issues.push({
          rule: 'unregistered-strict-source',
          from: sourcePath,
          to: targetPath,
          message: 'Import reaches a source under a strict architecture root without a registered owner.',
        });
        continue;
      }

      issues.push(...validateRuntimeEdge(node, sourceArea, targetArea, sourcePath, targetPath));

      if (!sourceArea) {
        issues.push(...validatePublicTargetImport(sourcePath, targetPath, edge, targetArea, false));
      } else if (sourceArea.id !== targetArea.id) {
        const edgeAllowed = allowedEdges.has(`${sourceArea.id}\0${targetArea.id}`);
        if (!edgeAllowed) {
          issues.push({
            rule: 'disallowed-entry-edge',
            from: sourcePath,
            to: targetPath,
            message: `Dependency ${sourceArea.id} -> ${targetArea.id} is not registered.`,
          });
        }
        issues.push(...validatePublicTargetImport(
          sourcePath,
          targetPath,
          edge,
          targetArea,
          edgeAllowed,
        ));
      }
    }
  }
  return issues;
}

function validateRuntimeEdge(
  sourceNode: ImportGraphNode,
  sourceArea: SourceArea | undefined,
  targetArea: SourceArea,
  sourcePath: string,
  targetPath: string,
): BoundaryIssue[] {
  const sourceKind = sourceArea?.runtimeKind
    ?? inferLegacyRuntimeKind(sourceNode, sourcePath);
  if (sourceKind && !isRuntimeEdgeCompatible(sourceKind, targetArea.runtimeKind)) {
    return [{
      rule: 'runtime-boundary',
      from: sourcePath,
      to: targetPath,
      message: `${sourceKind} source cannot import a ${targetArea.runtimeKind} entry, including through a type-only edge.`,
    }];
  }
  return [];
}

function inferLegacyRuntimeKind(
  sourceNode: ImportGraphNode,
  sourcePath: string,
): ModuleRuntimeKind | null {
  if (sourceNode.directives.has('use client')) return 'client';
  if (sourceNode.directives.has('use server')) return 'server';
  if (sourcePath.startsWith('src/widget/')) return 'widget';
  if (sourcePath.startsWith('scripts/')) return 'build';
  return null;
}

function isRuntimeEdgeCompatible(
  sourceKind: ModuleRuntimeKind,
  targetKind: ModuleRuntimeKind,
): boolean {
  switch (sourceKind) {
    case 'browser-safe':
      return targetKind === 'browser-safe';
    case 'client':
      return targetKind === 'browser-safe' || targetKind === 'client';
    case 'server':
      return targetKind === 'browser-safe'
        || targetKind === 'server'
        || targetKind === 'generated';
    case 'widget':
      return targetKind === 'browser-safe' || targetKind === 'widget';
    case 'build':
      return targetKind !== 'client';
    case 'generated':
      return targetKind === 'browser-safe' || targetKind === 'generated';
  }
}

function validatePublicTargetImport(
  sourcePath: string,
  targetPath: string,
  edge: ImportEdge,
  targetArea: SourceArea,
  allowPrivate: boolean,
): BoundaryIssue[] {
  if (!targetArea.publicEntry) {
    if (allowPrivate) return [];
    return [{
      rule: 'private-area-import',
      from: sourcePath,
      to: targetPath,
      message: `Cross-area import reaches private area ${targetArea.id}.`,
    }];
  }
  if (
    edge.specifier !== targetArea.publicEntry.importPath
    || targetPath !== targetArea.publicEntry.entryFile
  ) {
    return [{
      rule: 'deep-import',
      from: sourcePath,
      to: targetPath,
      message: `Use the exact public entry ${targetArea.publicEntry.importPath}.`,
    }];
  }
  return [];
}

function validateAreaRuntime(
  graph: ImportGraph,
  node: ImportGraphNode,
  area: SourceArea,
): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const file = projectRelativePath(graph, node.file);
  const imports = node.imports.filter((edge) => !edge.typeOnly).map((edge) => edge.specifier);
  const privateEnvironment = [...node.environmentVariables]
    .filter((name) => name !== 'NODE_ENV' && !name.startsWith('NEXT_PUBLIC_'));

  if (area.runtimeKind === 'server' && !imports.includes('server-only')) {
    issues.push({ rule: 'runtime-boundary', from: file, message: 'Server source must import server-only.' });
  }
  if (
    area.runtimeKind === 'client'
    && area.publicEntry?.entryFile === file
    && !node.directives.has('use client')
  ) {
    issues.push({ rule: 'runtime-boundary', from: file, message: 'Client public entry must declare use client.' });
  }
  if (area.runtimeKind === 'browser-safe') {
    const invalid = imports.filter((specifier) => isServerSensitiveSpecifier(specifier)
      || specifier === 'react'
      || specifier.startsWith('react/'));
    if (invalid.length > 0 || privateEnvironment.length > 0 || node.hasDynamicEnvironmentAccess) {
      issues.push({ rule: 'runtime-boundary', from: file, message: 'Browser-safe source imports a server/React capability or private environment.' });
    }
  }
  if (area.runtimeKind === 'widget') {
    const invalid = imports.filter((specifier) => isServerSensitiveSpecifier(specifier)
      || specifier === 'react'
      || specifier.startsWith('react/')
      || specifier === 'react-dom'
      || specifier.startsWith('react-dom/')
      || specifier === 'next'
      || specifier.startsWith('next/'));
    if (invalid.length > 0 || privateEnvironment.length > 0 || node.hasDynamicEnvironmentAccess) {
      issues.push({ rule: 'runtime-boundary', from: file, message: 'Widget source imports React, Next, Node, server-only, or private environment.' });
    }
  }
  return issues;
}

function validateConfig(graph: ImportGraph, config: ModuleBoundaryConfig): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const values = [
    ...duplicates([...config.publicEntries, ...config.privateAreas].map((area) => area.id))
      .map((id) => `duplicate area id ${id}`),
    ...duplicates(config.publicEntries.map((entry) => entry.importPath)).map((value) => `duplicate import path ${value}`),
    ...duplicates([...config.publicEntries, ...config.privateAreas].map((area) => area.sourceRoot))
      .map((value) => `duplicate source root ${value}`),
    ...duplicates(config.ratchetExceptions.map(ratchetKey)).map((value) => `duplicate ratchet ${value}`),
  ];
  for (const value of values) {
    issues.push({ rule: 'invalid-boundary-config', message: value });
  }
  const knownAreas = new Set([...config.publicEntries, ...config.privateAreas].map((area) => area.id));
  for (const edge of config.allowedEntryEdges) {
    if (!knownAreas.has(edge.from) || !knownAreas.has(edge.to)) {
      issues.push({ rule: 'invalid-boundary-config', message: `Unknown allowed edge ${edge.from} -> ${edge.to}.` });
    }
  }
  for (const exception of config.ratchetExceptions) {
    if (exception.removeByPhase < 1 || !exception.reason.trim()) {
      issues.push({ rule: 'invalid-boundary-config', from: exception.from, to: exception.to, message: 'Ratchet exceptions require a phase and reason.' });
    }
  }
  void graph;
  return issues;
}

function applyRatchet(
  rawIssues: readonly BoundaryIssue[],
  config: ModuleBoundaryConfig,
): { issues: BoundaryIssue[]; matchedCount: number } {
  const rawByKey = new Map(rawIssues.map((issue) => [issueKey(issue), issue]));
  const exceptions = new Map(config.ratchetExceptions.map((exception) => [ratchetKey(exception), exception]));
  const issues = rawIssues.filter((issue) => !exceptions.has(issueKey(issue)));
  let matchedCount = 0;
  for (const [key, exception] of exceptions) {
    if (rawByKey.has(key)) {
      matchedCount += 1;
    } else {
      issues.push({
        rule: 'stale-ratchet-exception',
        from: exception.from,
        to: exception.to,
        message: `Phase ${exception.removeByPhase} ratchet is stale and must be removed.`,
      });
    }
  }
  return { issues, matchedCount };
}

function createSourceAreas(config: ModuleBoundaryConfig): SourceArea[] {
  return [
    ...config.publicEntries.map((entry) => ({
      id: entry.id,
      sourceRoot: normalizeProjectPath(entry.sourceRoot),
      runtimeKind: entry.runtimeKind,
      publicEntry: {
        entryFile: normalizeProjectPath(entry.entryFile),
        importPath: entry.importPath,
      },
    })),
    ...config.privateAreas.map((area) => ({
      id: area.id,
      sourceRoot: normalizeProjectPath(area.sourceRoot),
      runtimeKind: area.runtimeKind,
    })),
  ].sort((left, right) => right.sourceRoot.length - left.sourceRoot.length);
}

function findArea(file: string, areas: readonly SourceArea[]): SourceArea | undefined {
  return areas.find((area) => file === area.sourceRoot || file.startsWith(`${area.sourceRoot}/`));
}

function isStrictPath(file: string, config: ModuleBoundaryConfig): boolean {
  return config.strictSourceRoots.some((root) => {
    const normalized = normalizeProjectPath(root);
    return file === normalized || file.startsWith(`${normalized}/`);
  });
}

function isNextRouteConventionFile(graph: ImportGraph, file: string): boolean {
  const relative = projectRelativePath(graph, file);
  const baseName = path.posix.basename(relative).replace(/\.[^.]+$/u, '');
  return relative.startsWith('src/app/') && routeConventionNames.has(baseName);
}

function isLegacyServerPath(graph: ImportGraph, file: string): boolean {
  return projectRelativePath(graph, file).startsWith('src/server/');
}

function isServerSensitiveSpecifier(specifier: string): boolean {
  return serverSensitiveImports.has(specifier) || nodeBuiltins.has(specifier);
}

function issueKey(issue: Pick<BoundaryIssue, 'rule' | 'from' | 'to'>): string {
  return `${issue.rule}\0${issue.from ?? ''}\0${issue.to ?? ''}`;
}

function ratchetKey(exception: { rule: RatchetRule; from: string; to: string }): string {
  return `${exception.rule}\0${exception.from}\0${exception.to}`;
}

function normalizeProjectPath(file: string): string {
  return file.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicate = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicate.add(value);
    seen.add(value);
  }
  return [...duplicate].sort();
}

function deduplicateIssues(issues: readonly BoundaryIssue[]): BoundaryIssue[] {
  return [...new Map(issues.map((issue) => [issueKey(issue), issue])).values()];
}

function sortIssues(issues: readonly BoundaryIssue[]): BoundaryIssue[] {
  return [...issues].sort((left, right) => issueKey(left).localeCompare(issueKey(right)));
}

function stronglyConnectedComponents(adjacency: ReadonlyMap<string, readonly string[]>): string[][] {
  let nextIndex = 0;
  const index = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const visit = (node: string): void => {
    index.set(node, nextIndex);
    lowLink.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const target of adjacency.get(node) ?? []) {
      if (!index.has(target)) {
        visit(target);
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, lowLink.get(target) ?? 0));
      } else if (onStack.has(target)) {
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, index.get(target) ?? 0));
      }
    }

    if (lowLink.get(node) !== index.get(node)) return;
    const component: string[] = [];
    let current: string;
    do {
      current = stack.pop() as string;
      onStack.delete(current);
      component.push(current);
    } while (current !== node);
    components.push(component);
  };

  for (const node of adjacency.keys()) {
    if (!index.has(node)) visit(node);
  }
  return components;
}
