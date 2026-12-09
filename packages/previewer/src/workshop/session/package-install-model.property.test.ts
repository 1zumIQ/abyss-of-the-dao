import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

import {
  presentDirectoryPackageInstall,
  presentReleasePackageInstall,
  type ConsumerPackageSelection,
} from './package-install-model';
import type { WorkshopPreviewPackageIntent } from './WorkshopPreviewSession';

/** Ordered oldest to newest, so the index is an independent version order. */
const VERSIONS = ['1.0.0', '2.0.0', '3.0.0'] as const;
const newer = (left: string, right: string) => VERSIONS.indexOf(left as never) > VERSIONS.indexOf(right as never);

type Intent = ConsumerPackageSelection['intent'];
const INTENTS: Intent[] = [
  null,
  { operation: 'add-unlocked', version: null },
  { operation: 'remove', version: null },
  ...VERSIONS.map((version): Intent => ({ operation: 'pin', version })),
];

/**
 * Every selection the Projection V3 wire contract admits over the fixed
 * versions: versions only with membership, a hard pin only with an exact
 * proposal, and each intent matching the proposal it produced.
 */
function admittedSelections(): ConsumerPackageSelection[] {
  const selections: ConsumerPackageSelection[] = [];
  for (const actual of [false, true]) {
    for (const proposed of [false, true]) {
      for (const hardPinned of [false, true]) {
        for (const actualVersion of actual ? [null, ...VERSIONS] : [null]) {
          for (const proposedVersion of proposed ? [null, ...VERSIONS] : [null]) {
            for (const intent of INTENTS) {
              if (hardPinned && (!proposed || proposedVersion === null)) continue;
              if (!actual && !proposed && intent === null) continue;
              if (intent?.operation === 'pin' && (!proposed || !hardPinned || proposedVersion !== intent.version)) continue;
              if (intent?.operation === 'add-unlocked' && (!proposed || hardPinned)) continue;
              if (intent?.operation === 'remove' && (proposed || hardPinned)) continue;
              selections.push({ actual, proposed, hardPinned, actualVersion, proposedVersion, intent });
            }
          }
        }
      }
    }
  }
  return selections;
}

type Action = Readonly<{ label: string; intent: WorkshopPreviewPackageIntent | null; disabled?: boolean }>;

function actions(model: Readonly<{ primary: Action | null; secondary: readonly Action[] }>): Action[] {
  return [...(model.primary === null ? [] : [model.primary]), ...model.secondary];
}

function intentKey(intent: WorkshopPreviewPackageIntent): string {
  return intent.operation === 'pin' ? `pin:${intent.version}` : intent.operation;
}

function expectCoherent(model: Readonly<{ statusText: string; primary: Action | null; secondary: readonly Action[] }>): void {
  expect(model.statusText.trim()).not.toBe('');
  const offered = actions(model).filter((action) => action.intent !== null);
  for (const action of actions(model)) {
    expect(action.label.trim()).not.toBe('');
    // A display-only primary is disabled; every enabled action carries an intent.
    expect(action.disabled === true).toBe(action.intent === null);
  }
  // No two buttons request the same change.
  const keys = offered.map((action) => intentKey(action.intent!));
  expect(new Set(keys).size).toBe(keys.length);
}

const SELECTIONS = admittedSelections();

describe('package install actions', () => {
  it('for every admitted selection, release and locale, offers coherent actions and keeps removal recoverable', () => {
    for (const selection of SELECTIONS) {
      for (const version of VERSIONS) {
        for (const availability of ['available', 'yanked'] as const) {
          for (const locale of SUPPORTED_LOCALES) {
            const model = presentReleasePackageInstall(selection, { version, availability }, locale);
            expectCoherent(model);
            const offered = actions(model).flatMap(({ intent }) => (intent === null ? [] : [intent]));

            // A yanked release can never be newly installed or pinned.
            if (availability === 'yanked') {
              expect(offered.some((intent) => intent.operation === 'pin' || intent.operation === 'add-unlocked')).toBe(false);
            }
            // Uninstalling the installed release stays undoable, yanked or not.
            if (selection.intent?.operation === 'remove' && selection.actual && selection.actualVersion === version) {
              expect(offered.some((intent) => intent.operation === 'clear')).toBe(true);
            }
          }
        }
      }
    }
  });

  it('for every admitted selection, latest release and locale, offers an update only to a newer release the plan retains', () => {
    for (const selection of SELECTIONS) {
      for (const latest of [null, ...VERSIONS]) {
        for (const locale of SUPPORTED_LOCALES) {
          const model = presentDirectoryPackageInstall(selection, latest, locale);
          expectCoherent(model);
          const updates = actions(model).filter((action) => action.intent?.operation === 'pin');
          const updateExpected = latest !== null
            && selection.actualVersion !== null
            && selection.proposedVersion === selection.actualVersion
            && newer(latest, selection.actualVersion);

          expect(updates.map(({ intent }) => intent)).toEqual(updateExpected ? [{ operation: 'pin', version: latest }] : []);
          // An uninstall in the plan is always undoable from the directory card.
          if (selection.actual && !selection.proposed) {
            expect(actions(model).some(({ intent }) => intent?.operation === 'clear')).toBe(true);
          }
        }
      }
    }
  });
});
