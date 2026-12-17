# Data modeling

Trace a value from its producer to its consumers. At each step ask what changes,
which guarantee the step establishes and who relies on it.

- Reuse the owning model across internal calls. A new processing stage alone
  does not justify a new type, schema or object. Remove pass-through conversions
  and field renames that serve no consumer or boundary.
- Derive types from existing schemas. Use `z.input` and `z.output` when defaults
  or transforms change the value. Prefer inference, a small structural type or
  composition for local needs. Keep operation context separate from content.
- Give recurring projections and comparison rules one owner per business
  meaning. Distinguish identity, authored content, write preconditions and
  installation readback. Share behavior only when the rules evolve together.
- Follow [schema evolution](./schema-evolution.md). Preserve input validation,
  redaction, ordering, transaction checks and original signed bytes. A type
  such as `Pick` cannot filter runtime data. Keep independent contracts where
  sharing would couple deployments or create dependency cycles.

Verify each simplification with a concrete example of a change that now needs
fewer edits. Test observable behavior, including a mismatch that must still
fail, and run the relevant [checks by change](../../README.md#checks-by-change).
