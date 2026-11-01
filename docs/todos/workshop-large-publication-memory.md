# Large publication memory acceptance

Owner: [#407](https://github.com/1zumIQ/abyss-of-the-dao/issues/407).
Status: partial local mitigation; deployed acceptance remains open.

## Local coverage

`packages/registry/src/server/publication/publication-memory.test.ts` bundles the
real publication builder, hostile archive reader, ReleaseDocument projector and
immutable object publisher. Four signed fixtures exercise artifacts/documents
above 16,000,000 bytes: a reference-dense MOD, a six-entry low-density DLC,
unsplittable resource-free prose, and a DLC containing an inert script above
1 MiB. The object publisher uploads to disk-backed test storage and verifies its
streamed readback; projection is repeated afterwards. These are not draft-save,
validation, authorization, database-lock, Workflow, Queue or installation tests.
Existing service and persistence suites retain those separate fencing checks.

The child processes use a 128 MiB **Node old-space** cap. Reports keep heap and
ArrayBuffer samples separate. This is neither a total-memory cap nor a Worker
measurement: samples miss transient peaks and include uncollected garbage;
provider/runtime memory, concurrency and the deployed application baseline differ.
With the same fixtures/harness and the original production implementations from
`5ea8d65c4` substituted at bundle time, both dense and low-density probes aborted
with Node heap exhaustion. The mitigated four-shape suite passes locally. Neither
result identifies the remote allocation that failed.

## Allocations addressed

- Canonical equality validates both strict JSON trees and compares their values
  without two document-sized serialized strings. RFC 8785 still owns encoding.
- Publication hash/length results no longer pin the serialized submission.
- Locally projected Registry wires are schema-validated, frozen, encoded and
  hashed without an immediate whole-document byte decode/parse. Received bytes
  still pass duplicate-key, fatal UTF-8, canonical, size and hash checks.
- Registry identities retain owned bytes, not both bytes and a UTF-16 string.
  Upload bodies share the identity getter's copy, never its immutable storage.
- Exact canonical text equality proves duplicate-key absence: parsing a duplicate
  key loses a member that JCS cannot reproduce. The duplicate-key visitor runs on
  rejected representations to retain its diagnostic, rather than decoding all
  escaped entry bodies a second time on successful readback. The full-suite probe
  exposed this additional allocation after initial isolated runs passed; its
  removal does not raise the heap cap or shrink the fixtures.
- Seal projections retain related package IDs instead of full finalization
  sources. The first document is released after upload/readback, before the
  independent locked projection and eligibility/fence checks.
- Resource-free Markdown bypasses AST construction only when syntax cannot
  contain CommonMark resources/HTML or GFM autolinks. Other text still uses the
  frozen parser/serializer; this introduces no new content rejection.

Shipped wire versions, signatures, readers, canonical encoding, archive expansion
limits and separate MOD/DLC/snapshot/artifact limits remain unchanged. Large DLC
fixtures do not establish or authorize bypassing normal MOD account quotas.

## Still required

- Profile the deployed Worker across build, upload, Registry opening-directory
  composition, object readback, final locked sealing and post-CAS materialization,
  including ArrayBuffers and concurrent invocation headroom.
- Bound additional supported unsplittable Markdown with resource syntax,
  cross-document definitions, HTML, containers or long inline constructs. Those
  paths can still require a whole AST. Resource-free prose coverage is not a
  general solution for them.
- After explicit Preview deployment/write authorization, retest both original
  failure shapes through save, validation, approval, build, Registry publication,
  download, verification and installation. Record candidate, submission/snapshot/
  artifact bytes and final persisted state. Include the >1 MiB script journey for
  #313. Respect Preview-only isolation and the existing exhausted-head recovery
  work in #410; do not delete data or bypass the FIFO head.

Keep #407 open until those measurements and end-to-end outcomes are established.
