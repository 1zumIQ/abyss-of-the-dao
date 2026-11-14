import 'server-only';

import type { ResourceReferenceTextRange } from '@daoyuan/domain/resource-references/contracts';
import {
  validationRuleFindingSchemaV1,
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';

export function ruleFinding(
  code: string,
  message: string,
  locator: ValidationLocatorV1,
  options: Readonly<{
    relatedLocators?: readonly ValidationLocatorV1[];
    textRange?: ResourceReferenceTextRange;
  }> = {},
): ValidationRuleFindingV1 {
  const located = options.textRange === undefined
    ? locator
    : { ...locator, textRange: options.textRange };
  return validationRuleFindingSchemaV1.parse({
    code,
    message,
    locator: located,
    relatedLocators: options.relatedLocators ?? [],
  });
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
  relation: 'dependency' | 'conflict',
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
