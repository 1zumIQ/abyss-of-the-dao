import { createTestOperationContext } from '@daoyuan/cli/operation-testing';

/** {@link createTestOperationContext} plus the subject a capability's placement hands it. */
export async function createTestCapabilityContext<Subject>(
  subject: Subject,
  options: Parameters<typeof createTestOperationContext>[0] = {},
) {
  const test = await createTestOperationContext(options);
  return { ...test, context: { ...test.context, subject } };
}
