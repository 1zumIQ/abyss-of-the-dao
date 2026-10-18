/**
 * Compatibility surface for existing Review consumers.
 *
 * The deterministic diff contract is owned by content-diff; Review adds
 * reviewer transport and workflow semantics around that shared model.
 */
export * from '@/modules/content-diff/domain';
