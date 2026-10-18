import 'server-only';

import {
  validationRulesetManifestDataSchemaV1,
  validationSeveritySchema,
  validationRulesetVersionSchema,
  validationRulesetDescriptorSchemaV1,
  type ValidationRuleDescriptorV1,
  type ValidationRulesetDescriptorV1,
} from '@/modules/validation/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { createValidationRulesetDescriptor } from './canonical';
import type { ValidationRuleDefinition } from './types';

export type RegisteredValidationRule = Readonly<{
  descriptor: ValidationRuleDescriptorV1;
  definition: ValidationRuleDefinition;
}>;

export type ValidationRulesetRegistry = Readonly<{
  descriptor: ValidationRulesetDescriptorV1;
  rules: readonly RegisteredValidationRule[];
}>;

export class ValidationRulesetIntegrityError extends Error {
  constructor() {
    super('Validation ruleset does not match its code-owned definition');
    this.name = 'ValidationRulesetIntegrityError';
  }
}

const processRuleImplementations = new Map<
  string,
  ValidationRuleDefinition['evaluate']
>();

function ruleImplementationKey(definition: ValidationRuleDefinition): string {
  return [
    definition.ruleId,
    definition.ruleVersion,
    definition.definitionHash,
  ].join('\0');
}

function bindProcessRuleImplementations(
  definitions: readonly ValidationRuleDefinition[],
): void {
  for (const definition of definitions) {
    const existing = processRuleImplementations.get(ruleImplementationKey(definition));
    if (existing !== undefined && existing !== definition.evaluate) {
      throw new ValidationRulesetIntegrityError();
    }
  }
  for (const definition of definitions) {
    processRuleImplementations.set(
      ruleImplementationKey(definition),
      definition.evaluate,
    );
  }
}

export function createValidationRulesetRegistry(input: Readonly<{
  rulesetVersion: string;
  rules: readonly Readonly<{
    definition: ValidationRuleDefinition;
    severity: 'error' | 'warning' | 'info';
  }>[];
}>): ValidationRulesetRegistry {
  const rulesetVersion = validationRulesetVersionSchema.parse(input.rulesetVersion);
  const rules = input.rules.map(({ definition, severity }, ordinal) => Object.freeze({
    descriptor: Object.freeze({
      ordinal,
      ruleId: definition.ruleId,
      ruleVersion: definition.ruleVersion,
      definitionHash: definition.definitionHash,
      severity: validationSeveritySchema.parse(severity),
      target: definition.target,
    }),
    definition,
  }));
  const manifest = validationRulesetManifestDataSchemaV1.parse({
    rulesetVersion,
    rules: rules.map(({ descriptor }) => descriptor),
  });
  bindProcessRuleImplementations(rules.map(({ definition }) => definition));
  return Object.freeze({
    descriptor: Object.freeze(createValidationRulesetDescriptor(manifest)),
    rules: Object.freeze(rules),
  });
}

/**
 * Rebuilds the descriptor from the executable definitions before a run.
 * This catches accidental descriptor drift and structural forgeries even when
 * every individual field still satisfies its Zod schema.
 */
export function assertValidationRulesetRegistryIntegrity(
  registry: ValidationRulesetRegistry,
): ValidationRulesetDescriptorV1 {
  const reconstructed = createValidationRulesetRegistry({
    rulesetVersion: registry.descriptor.rulesetVersion,
    rules: registry.rules.map(({ definition, descriptor }) => ({
      definition,
      severity: descriptor.severity,
    })),
  });
  if (
    requireCanonicalJson(reconstructed.descriptor)
    !== requireCanonicalJson(registry.descriptor)
    || requireCanonicalJson(reconstructed.rules.map(({ descriptor }) => descriptor))
      !== requireCanonicalJson(registry.rules.map(({ descriptor }) => descriptor))
  ) {
    throw new ValidationRulesetIntegrityError();
  }
  return registry.descriptor;
}

export function assertValidationRulesetDescriptor(
  registry: ValidationRulesetRegistry,
  persisted: unknown,
): ValidationRulesetDescriptorV1 {
  assertValidationRulesetRegistryIntegrity(registry);
  const descriptor = validationRulesetDescriptorSchemaV1.parse(persisted);
  if (requireCanonicalJson(descriptor) !== requireCanonicalJson(registry.descriptor)) {
    throw new ValidationRulesetIntegrityError();
  }
  return descriptor;
}
