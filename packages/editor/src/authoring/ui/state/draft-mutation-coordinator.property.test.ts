import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DraftMutationCoordinator,
  DraftMutationRequestError,
  type DraftSectionAdapter,
} from './draft-mutation-coordinator';

type Field = string | number | readonly string[] | Readonly<Record<string, string>>;
type SectionValue = Readonly<Record<string, Field>>;

const KEYS = ['title', 'notes', 'tags', 'recursion'] as const;
const SUB_KEYS = ['delay', 'prevent', 'group'] as const;

const fieldArb: fc.Arbitrary<Field> = fc.oneof(
  fc.constantFrom('', 'a', 'b', '道'),
  fc.integer({ min: 0, max: 3 }),
  fc.array(fc.constantFrom('x', 'y'), { maxLength: 2 }),
  fc.dictionary(fc.constantFrom(...SUB_KEYS), fc.constantFrom('0', '1', 'on')),
);
const valueArb = fc.dictionary(fc.constantFrom(...KEYS), fieldArb);

type Edit = 'keep' | 'copy' | 'change' | 'delete' | 'subfield';
const editsArb = fc.tuple(
  fc.array(fc.constantFrom<Edit>('keep', 'keep', 'copy', 'change', 'delete', 'subfield'), { minLength: 4, maxLength: 4 }),
  fc.array(fieldArb, { minLength: 4, maxLength: 4 }),
  fc.constantFrom(...SUB_KEYS),
  fc.constantFrom('0', '1', 'on', 'off'),
);

function isRecord(value: unknown): value is Readonly<Record<string, string>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** An edited copy of `base`: a field kept as is, deep-copied, replaced, removed or changed in one member. */
function edited(
  base: SectionValue,
  [edits, replacements, subKey, subValue]: readonly [readonly Edit[], readonly Field[], string, string],
): SectionValue {
  const result: Record<string, Field> = {};
  KEYS.forEach((key, index) => {
    const current = base[key];
    switch (edits[index]) {
      case 'keep': if (current !== undefined) result[key] = current; break;
      case 'copy': if (current !== undefined) result[key] = structuredClone(current); break;
      case 'change': result[key] = replacements[index]!; break;
      case 'delete': break;
      case 'subfield':
        result[key] = isRecord(current) ? { ...current, [subKey]: subValue } : replacements[index]!;
        break;
    }
  });
  return result;
}

/**
 * The contract every rebase must keep, stated per field: a field the author
 * left alone takes the fresh read, a field only the author changed keeps the
 * edit, and a field both changed keeps the edit, merged member by member when
 * all three are records.
 */
function expectRebased(result: SectionValue, acknowledged: SectionValue, local: SectionValue, fresh: SectionValue) {
  for (const key of KEYS) {
    const [a, l, f, r] = [acknowledged[key], local[key], fresh[key], result[key]];
    if (deepEqual(l, a)) expect(r).toEqual(f);
    else if (deepEqual(f, a) || !(isRecord(a) && isRecord(l) && isRecord(f))) expect(r).toEqual(l);
    else {
      expect(isRecord(r)).toBe(true);
      for (const subKey of SUB_KEYS) {
        expect((r as Record<string, string>)[subKey]).toEqual(l[subKey] === a[subKey] ? f[subKey] : l[subKey]);
      }
    }
    expect(Object.hasOwn(result, key)).toBe(r !== undefined);
  }
}

function deepEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(sortKeys(right, left));
}

/** Orders `value`'s record members like `like`, so key order never decides equality. */
function sortKeys(value: unknown, like: unknown): unknown {
  if (!isRecord(value) || !isRecord(like)) return value;
  const keys = [...Object.keys(like).filter((key) => key in value), ...Object.keys(value).filter((key) => !(key in like))];
  return Object.fromEntries(keys.map((key) => [key, value[key]]));
}

function coordinatorFor(acknowledged: SectionValue, fresh: SectionValue) {
  const adapter: DraftSectionAdapter<SectionValue> = {
    load: async () => ({ revision: 4, value: fresh }),
    save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
  };
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
  coordinator.register<SectionValue>('entry', { revision: 3, value: acknowledged }, adapter);
  return coordinator;
}

describe('rebasing edits typed during a Draft mutation', () => {
  it('replays only the fields the author changed onto the reload after a structural mutation', async () => {
    await fc.assert(
      fc.asyncProperty(valueArb, editsArb, editsArb, async (acknowledged, localEdits, freshEdits) => {
        const local = edited(acknowledged, localEdits);
        const fresh = edited(acknowledged, freshEdits);
        const coordinator = coordinatorFor(acknowledged, fresh);

        await coordinator.structural('entry', 'disable_draft_entry_recursion', async () => {
          coordinator.update('entry', local);
          return { revision: 4 };
        });

        expectRebased(coordinator.read<SectionValue>('entry').value, acknowledged, local, fresh);
      }),
      { numRuns: 200, seed: 20261240 },
    );
  });

  it('replays the same way onto a committed outcome adopted after a lost response', async () => {
    await fc.assert(
      fc.asyncProperty(valueArb, editsArb, editsArb, async (acknowledged, localEdits, freshEdits) => {
        const local = edited(acknowledged, localEdits);
        const fresh = edited(acknowledged, freshEdits);
        const coordinator = coordinatorFor(acknowledged, fresh);

        await coordinator.structural<SectionValue>('entry', 'validate_draft', async () => {
          coordinator.update('entry', local);
          throw new DraftMutationRequestError('connection lost', true);
        }, undefined, (read) => ({ revision: read.revision }));

        expectRebased(coordinator.read<SectionValue>('entry').value, acknowledged, local, fresh);
      }),
      { numRuns: 200, seed: 20261241 },
    );
  });
});

type Step =
  | Readonly<{ kind: 'edit'; section: 0 | 1; value: string }>
  | Readonly<{ kind: 'flush'; section: 0 | 1; save: 'ok' | 'rejected' | 'uncertain-saved' }>
  | Readonly<{ kind: 'structural'; section: 0 | 1; reloadBoth: boolean; ok: boolean }>;

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant('edit' as const), section: fc.constantFrom(0 as const, 1 as const), value: fc.constantFrom('a', 'b', '道') }),
  fc.record({ kind: fc.constant('flush' as const), section: fc.constantFrom(0 as const, 1 as const), save: fc.constantFrom('ok' as const, 'rejected' as const, 'uncertain-saved' as const) }),
  fc.record({ kind: fc.constant('structural' as const), section: fc.constantFrom(0 as const, 1 as const), reloadBoth: fc.boolean(), ok: fc.boolean() }),
);

/** A server holding one Draft revision and each section's value. */
function fakeServer() {
  const server = { revision: 1, values: ['', ''] as string[], nextSave: 'ok' as 'ok' | 'rejected' | 'uncertain-saved' };
  const adapter = (index: 0 | 1): DraftSectionAdapter<string> => ({
    load: async () => ({ revision: server.revision, value: server.values[index]! }),
    save: async (value, expectedRevision) => {
      if (expectedRevision !== server.revision) throw new Error('unexpected revision');
      if (server.nextSave === 'rejected') {
        throw new DraftMutationRequestError('rejected', false, 'failure-1', 'DRAFT_INVALID', undefined, 422);
      }
      server.values[index] = value;
      server.revision += 1;
      if (server.nextSave === 'uncertain-saved') throw new DraftMutationRequestError('lost', true);
      return { revision: server.revision, changed: true };
    },
  });
  return { server, adapter };
}

/** Runs the steps and checks after each one that a clean section carries no failure diagnostics. */
async function expectCleanSectionsWithoutDiagnostics(steps: readonly Step[]): Promise<void> {
  const { server, adapter } = fakeServer();
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 1 });
  const ids = ['first', 'second'] as const;
  ids.forEach((id, index) => coordinator.register<string>(id, { revision: 1, value: '' }, adapter(index as 0 | 1)));

  for (const step of steps) {
    if (coordinator.getSnapshot().blocked) break;
    const id = ids[step.section];
    if (step.kind === 'edit') coordinator.update(id, step.value);
    else if (step.kind === 'flush') {
      server.nextSave = step.save;
      await coordinator.flush(id).catch(() => undefined);
    } else {
      server.nextSave = 'ok';
      await coordinator.structural(id, 'attach_image', async (expected) => {
        if (expected !== server.revision || !step.ok) {
          throw new DraftMutationRequestError('rejected', false, 'failure-2', 'ASSET_PATH_CONFLICT', undefined, 409);
        }
        server.revision += 1;
        return { revision: server.revision };
      }, step.reloadBoth ? [...ids] : [id]).catch(() => undefined);
    }

    for (const id of ids) {
      const section = coordinator.read<string>(id);
      if (section.state !== 'clean') continue;
      expect(section.generation).toBe(section.savedGeneration);
      expect({
        message: section.message,
        code: section.code ?? null,
        failureId: section.failureId ?? null,
        operation: section.operation ?? null,
        stage: section.stage ?? null,
        httpStatus: section.httpStatus ?? null,
      }).toEqual({ message: null, code: null, failureId: null, operation: null, stage: null, httpStatus: null });
    }
  }
}

describe('Draft section save states', () => {
  it('never shows a clean section with the diagnostics of an earlier failure when each mutation reloads its own section', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(stepArb.map((step) => (step.kind === 'structural' ? { ...step, reloadBoth: false } : step)), { maxLength: 12 }),
        expectCleanSectionsWithoutDiagnostics,
      ),
      { numRuns: 200, seed: 20261215 },
    );
  });

  // Open counterexample: a structural mutation on `first` fails (state `error`,
  // operation `attach_image`, code and failure ID recorded), then a successful
  // structural mutation on `second` that reloads both sections marks `first`
  // `clean` without clearing those diagnostics. Whether the reload should keep
  // `first` in `error` or clear its diagnostics is an owner decision.
  it.fails('never shows a clean section with the diagnostics of an earlier failure', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { maxLength: 12 }), expectCleanSectionsWithoutDiagnostics),
      { numRuns: 200, seed: 20261214 },
    );
  });
});
