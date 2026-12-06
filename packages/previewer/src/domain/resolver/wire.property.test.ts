import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';

import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';

import { createJsonLocalPreviewSolverKernelV1 } from './kernel';
import {
  decodeLocalPreviewSolverOutputV1,
  localPreviewSolverInputSchemaV1,
  type LocalPreviewSolverInputV1,
  type LocalPreviewSolverOutputV1,
} from './wire';

const NODE_IDS = [
  'dlc:daoyuan.a',
  'dlc:daoyuan.b',
  'dlc:daoyuan.c',
  'dlc:daoyuan.d',
] as const;

let wasmMemory: WebAssembly.Memory;

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../../generated/resolver/workshop_resolver_bg.wasm',
    import.meta.url,
  )));
  wasmMemory = initSync({ module: wasmBytes }).memory;
});

function kernel() {
  return createJsonLocalPreviewSolverKernelV1({
    solveJson,
    memoryByteLength: () => wasmMemory.buffer.byteLength,
  });
}

type GeneratedCase = Readonly<{
  nodeCount: number;
  bytes: Uint8Array;
}>;

const graphCaseArbitrary = fc.record({
  nodeCount: fc.integer({ min: 1, max: NODE_IDS.length }),
  bytes: fc.uint8Array({ minLength: 192, maxLength: 192 }),
});

function buildInput(generated: GeneratedCase): LocalPreviewSolverInputV1 {
  let cursor = 0;
  const next = (): number => generated.bytes[cursor++ % generated.bytes.length] ?? 0;
  const versionCounts = Array.from(
    { length: generated.nodeCount },
    () => 1 + next() % 3,
  );
  const allowedIds = (targetIndex: number): number[] => {
    const versionCount = versionCounts[targetIndex] ?? 1;
    const mask = next() % (1 << versionCount);
    return Array.from({ length: versionCount }, (_, index) => index + 1)
      .filter((versionId) => (mask & (1 << (versionId - 1))) !== 0);
  };
  const nodes = Array.from({ length: generated.nodeCount }, (_, nodeIndex) => {
    const versionCount = versionCounts[nodeIndex] ?? 1;
    return {
      nodeId: NODE_IDS[nodeIndex],
      versions: Array.from({ length: versionCount }, (_, versionIndex) => {
        const dependencies: { nodeId: string; allowedVersionIds: number[] }[] = [];
        const conflicts: { nodeId: string; allowedVersionIds: number[] }[] = [];
        for (let targetIndex = 0; targetIndex < generated.nodeCount; targetIndex += 1) {
          if (targetIndex === nodeIndex) continue;
          if (next() % 4 === 0) {
            dependencies.push({
              nodeId: NODE_IDS[targetIndex],
              allowedVersionIds: allowedIds(targetIndex),
            });
          }
          if (next() % 5 === 0) {
            conflicts.push({
              nodeId: NODE_IDS[targetIndex],
              allowedVersionIds: allowedIds(targetIndex),
            });
          }
        }
        return { versionId: versionIndex + 1, dependencies, conflicts };
      }),
      preferredVersionIds: Array.from(
        { length: versionCount },
        (_, index) => versionCount - index,
      ),
    };
  });
  const rootRequirements = nodes.flatMap((node, nodeIndex) => {
    const mode = next() % 4;
    if (mode === 0) return [];
    const versionCount = versionCounts[nodeIndex] ?? 1;
    return [{
      nodeId: node.nodeId,
      allowedVersionIds: mode === 1
        ? Array.from({ length: versionCount }, (_, index) => index + 1)
        : mode === 2 ? [1 + next() % versionCount] : [],
    }];
  });
  return localPreviewSolverInputSchemaV1.parse({
    schemaVersion: 1,
    rootRequirements,
    nodes,
    limits: {
      maxSolverIterations: 1_000_000,
      maxDurationMs: 5_000,
      cancelRequested: false,
    },
  });
}

function assignmentIsValid(
  input: LocalPreviewSolverInputV1,
  assignment: readonly number[],
): boolean {
  const nodeIndex = new Map(input.nodes.map((node, index) => [node.nodeId, index] as const));
  for (const requirement of input.rootRequirements) {
    const selected = assignment[nodeIndex.get(requirement.nodeId) ?? -1] ?? 0;
    if (selected === 0 || !requirement.allowedVersionIds.includes(selected)) return false;
  }
  for (const [index, selected] of assignment.entries()) {
    if (selected === 0) continue;
    const candidate = input.nodes[index]?.versions.find(({ versionId }) => (
      versionId === selected
    ));
    if (!candidate) return false;
    for (const dependency of candidate.dependencies) {
      const dependencyVersion = assignment[nodeIndex.get(dependency.nodeId) ?? -1] ?? 0;
      if (
        dependencyVersion === 0
        || !dependency.allowedVersionIds.includes(dependencyVersion)
      ) {
        return false;
      }
    }
    for (const conflict of candidate.conflicts) {
      const conflictingVersion = assignment[nodeIndex.get(conflict.nodeId) ?? -1] ?? 0;
      if (
        conflictingVersion !== 0
        && conflict.allowedVersionIds.includes(conflictingVersion)
      ) {
        return false;
      }
    }
  }
  return true;
}

function bruteForceSolution(input: LocalPreviewSolverInputV1): readonly number[] | null {
  const assignment = Array.from({ length: input.nodes.length }, () => 0);
  const visit = (index: number): readonly number[] | null => {
    if (index === input.nodes.length) {
      return assignmentIsValid(input, assignment) ? [...assignment] : null;
    }
    const versionIds = input.nodes[index]?.preferredVersionIds ?? [];
    for (const versionId of [0, ...versionIds]) {
      assignment[index] = versionId;
      const result = visit(index + 1);
      if (result !== null) return result;
    }
    return null;
  };
  return visit(0);
}

function assignmentFromOutput(
  input: LocalPreviewSolverInputV1,
  output: Extract<LocalPreviewSolverOutputV1, { status: 'resolved' }>,
): readonly number[] {
  const selections = new Map(output.selections.map(({ nodeId, versionId }) => (
    [nodeId, versionId] as const
  )));
  return input.nodes.map(({ nodeId }) => selections.get(nodeId) ?? 0);
}

function permuteInput(input: LocalPreviewSolverInputV1): LocalPreviewSolverInputV1 {
  const reverseConstraint = <Constraint extends Readonly<{
    nodeId: string;
    allowedVersionIds: readonly number[];
  }>>(constraint: Constraint) => ({
    ...constraint,
    allowedVersionIds: [...constraint.allowedVersionIds].reverse(),
  });
  return localPreviewSolverInputSchemaV1.parse({
    ...input,
    rootRequirements: [...input.rootRequirements].reverse().map(reverseConstraint),
    nodes: [...input.nodes].reverse().map((node) => ({
      ...node,
      versions: [...node.versions].reverse().map((version) => ({
        ...version,
        dependencies: [...version.dependencies].reverse().map(reverseConstraint),
        conflicts: [...version.conflicts].reverse().map(reverseConstraint),
      })),
    })),
  });
}

function stableOutcome(output: LocalPreviewSolverOutputV1): unknown {
  if (output.status === 'resolved') {
    return {
      status: output.status,
      selections: [...output.selections].sort((left, right) => (
        left.nodeId.localeCompare(right.nodeId) || left.versionId - right.versionId
      )),
      counters: {
        solverIterations: output.metrics.solverIterations,
        decisions: output.metrics.decisions,
        dependencyLookups: output.metrics.dependencyLookups,
        prioritizations: output.metrics.prioritizations,
        maxConflictCount: output.metrics.maxConflictCount,
      },
    };
  }
  if (output.status === 'unsatisfiable') {
    return {
      status: output.status,
      reasons: output.reasons,
      counters: {
        solverIterations: output.metrics.solverIterations,
        decisions: output.metrics.decisions,
        dependencyLookups: output.metrics.dependencyLookups,
        prioritizations: output.metrics.prioritizations,
        maxConflictCount: output.metrics.maxConflictCount,
      },
    };
  }
  return { status: output.status, reason: output.reason };
}

describe('PubGrub WASM differential properties', () => {
  it('rejects duplicate root allowed versions at both wire boundaries', () => {
    const input = buildInput({ nodeCount: 1, bytes: new Uint8Array(192) });
    input.rootRequirements = [{ nodeId: NODE_IDS[0], allowedVersionIds: [1, 1] }];
    expect(localPreviewSolverInputSchemaV1.safeParse(input).error?.issues).toMatchObject([
      { code: 'custom', path: ['rootRequirements', 0, 'allowedVersionIds'] },
    ]);
    expect(decodeLocalPreviewSolverOutputV1(JSON.parse(solveJson(JSON.stringify(input)))))
      .toMatchObject({ status: 'rejected', reason: 'invalid-input' });
  });

  it('agrees with bounded exhaustive search for random dependency and conflict graphs', async () => {
    const subject = kernel();
    await fc.assert(fc.asyncProperty(graphCaseArbitrary, async (generated) => {
      const input = buildInput(generated);
      const oracle = bruteForceSolution(input);
      const output = decodeLocalPreviewSolverOutputV1(await subject.solve(input));

      if (oracle === null) {
        expect(output.status).toBe('unsatisfiable');
        if (output.status === 'unsatisfiable') {
          expect(JSON.stringify(output.reasons)).not.toContain('@daoyuan/');
        }
        return;
      }
      expect(output.status).toBe('resolved');
      if (output.status === 'resolved') {
        expect(assignmentIsValid(input, assignmentFromOutput(input, output))).toBe(true);
      }
    }), { numRuns: 500, seed: 2_026_072_1 });
  });

  it('keeps selections, reasons, and counters stable across input permutations', async () => {
    const subject = kernel();
    await fc.assert(fc.asyncProperty(graphCaseArbitrary, async (generated) => {
      const input = buildInput(generated);
      const canonical = decodeLocalPreviewSolverOutputV1(await subject.solve(input));
      const permuted = decodeLocalPreviewSolverOutputV1(
        await subject.solve(permuteInput(input)),
      );
      expect(stableOutcome(permuted)).toEqual(stableOutcome(canonical));
    }), { numRuns: 200, seed: 2_026_072_1 });
  });
});
