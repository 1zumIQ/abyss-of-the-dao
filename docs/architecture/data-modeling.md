# Data modeling

Trace each value from its producer to every consumer. Before adding a definition,
find its owner and identify what each step changes, what guarantee it establishes
and who relies on it.

- **Define once.** Each type, schema, data structure, state and business rule has
  one owner. Never redeclare or independently maintain it in another package or
  module. Give each recurring projection or comparison one implementation per
  business meaning. Identity, authored content, write preconditions and
  installation readback can require different comparisons.
- **Derive variants in TypeScript.** Compose or derive from the owning definition
  and specify only the differences. Use `Pick`, `Omit`, `Extract` or intersections
  for type variants. Compose runtime schemas from existing schemas and infer
  their types. Use `z.input` and `z.output` when defaults or transforms change
  the value. For rule variants, parameterize or compose the shared judgments
  in the owning module. Consumers select the variant.
- **Reuse validated data.** A processing stage or package boundary alone never
  justifies a new model, pass-through conversion, field rename, local limit or
  fallback check. Keep operation context separate from content. At each genuine
  trust boundary, validate untrusted input using the shared rules. Make scenario
  differences explicit and test them.
- **Preserve contracts.** Follow [schema evolution](./schema-evolution.md).
  Keep independent contracts where sharing would couple deployments or create
  dependency cycles. Preserve redaction, ordering, transaction checks and
  original signed bytes. A type such as `Pick` cannot filter runtime data.

Verify that changing a shared field or judgment requires editing its definition
only once. Test observable behavior, including a mismatch that must still fail,
and run the relevant [checks by change](../development/verification.md#checks-by-change).
