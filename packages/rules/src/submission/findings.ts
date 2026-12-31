import 'server-only';

import type { WorkshopResourceReferenceTextRange } from '@daoyuan/domain/dymod/resource-inspector';
import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import type { FindingMeasurement, ValidationLocatorV1, ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

function atTextRange(locator: ValidationLocatorV1, textRange: WorkshopResourceReferenceTextRange): ValidationLocatorV1 {
  switch (locator.area) {
    case 'entries':
    case 'styles':
    case 'readme':
      return { ...locator, textRange };
    default:
      throw new TypeError(`A ${locator.area} locator has no text range`);
  }
}

/** The ruleset runner validates what every rule returns. */
export function ruleFinding(
  code: string,
  message: string,
  locator: ValidationLocatorV1,
  options: Readonly<{
    relatedLocators?: readonly ValidationLocatorV1[];
    textRange?: WorkshopResourceReferenceTextRange;
    measurement?: FindingMeasurement;
  }> = {},
): ValidationRuleFindingV1 {
  return {
    code,
    message,
    locator: options.textRange === undefined ? locator : atTextRange(locator, options.textRange),
    relatedLocators: [...options.relatedLocators ?? []],
    ...(options.measurement === undefined ? {} : { measurement: options.measurement }),
  };
}

export function packageLocator(pointer = ''): ValidationLocatorV1 {
  return {
    area: 'package',
    target: { kind: 'package' },
    pointer,
  };
}

export function versionLocator(): ValidationLocatorV1 {
  return {
    area: 'version',
    target: { kind: 'package' },
    pointer: '/version',
  };
}

export function relationLocator(
  relation: WorkshopRelationKind,
  targetId: string,
): ValidationLocatorV1 {
  return {
    area: 'relations',
    target: { kind: 'relation', relation, targetId },
  };
}

export function entryLocator(entryId: string, pointer = ''): ValidationLocatorV1 {
  return {
    area: 'entries',
    target: { kind: 'entry', entryId },
    pointer,
  };
}

export function assetLocator(assetId: string, pointer = ''): ValidationLocatorV1 {
  return {
    area: 'assets',
    target: { kind: 'asset', assetId },
    pointer,
  };
}

export function readmeLocator(): ValidationLocatorV1 {
  return { area: 'readme', target: { kind: 'file', path: 'README.md' } };
}

export function styleLocator(path: string): ValidationLocatorV1 {
  return { area: 'styles', target: { kind: 'file', path } };
}
