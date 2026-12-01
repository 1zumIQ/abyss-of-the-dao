# Large publication memory acceptance

Owner: [#407](https://github.com/1zumIQ/abyss-of-the-dao/issues/407).
Status: workflow refactor verified locally; deployed acceptance remains open.

## Publication lifecycle

The publication path now carries verification forward through immutable byte
identities instead of repeatedly reconstructing the same content:

1. Build compiles the frozen source, signs it and runs the existing hostile
   archive reader. Artifact upload streams its readback against the admitted
   artifact's exact length and SHA-256, without a second archive/AST allocation.
2. Registry reads the verified artifact outside the database transaction. It
   verifies the frozen signature, exact artifact and embedded manifest identity,
   uses the existing stored-ZIP profile inspector and checks the signed file
   identities and canonical entry schemas. It reuses those compiled bodies;
   Registry no longer invokes the source compiler or constructs a private release
   and authoring snapshot to select public fields.
3. A local projector owns the canonical ReleaseDocument bytes. Its publisher
   checks the Index binding and streams provider readback against their exact
   identity. Received consumer bytes still use the unchanged public Registry
   reader, including duplicate-key and canonical-representation checks.
4. Preparation and final snapshot sealing relock the publication under the
   existing locks and reread the build and source identities and the object
   ledgers, without their frozen payloads. The persistence owner compares the
   locked build identity with the build the projection verified in the same
   invocation, and the source identity with the publication row. The workflow
   binds that relock to the projected immutable identities and rechecks
   mutable eligibility, package/publisher presentation and the execution fence,
   without recompiling or allocating another ReleaseDocument. The Registry
   pointer/atomic finalization order is unchanged.
5. Post-CAS authoring materialization directly rebinds the already validated
   submission's assets. It no longer rebuilds a Draft merely to project it back
   into SubmissionContent. The existing snapshot/release codecs remain in charge.

The earlier changes to shared canonical equality, Registry canonical schemas and
the public byte reader were removed. No schema version, signed byte format,
compiler profile, quota, archive-expansion limit, deployment boundary or SQL
migration changed. The artifact projection reader is only for a sealed,
hostile-reader-verified build: it is not an alternative admission reader for
arbitrary uploaded archives.

## Local verification

The Registry-owned regression fixtures exercise artifacts and ReleaseDocuments
above 16,000,000 bytes: a reference-dense MOD, a six-entry low-density DLC,
unsplittable resource-free prose, and a DLC with an inert script above 1 MiB.
Normal MOD account quotas remain unchanged.

- `publication-memory.test.ts` uses a 128 MiB Node old-space cap, real signed
  artifacts, disk-backed object publication/readback and private release
  projection, asserting its artifact/source identity and materialized inventory.
  ArrayBuffers are reported separately;
  this is not a total Worker memory measurement.
- `release-preparation-memory.test.ts` runs Registry preparation and its replay
  for a release whose frozen approval catalog exceeds 4.7 MB, in a child with a
  112 MiB Node old-space cap. The earlier steps run uncapped and hand over a
  PGlite dump, so the cap bounds preparation alone. It needed 113 MiB before
  #758 and 97 MiB after it. The cap is a general regression bound, not a
  #758 revert detector: it sits 1 MiB under the pre-#758 figure, and the
  passing minimum varies by several MiB between runs.
- `publication-runtime.workerd.test.ts` runs build/upload, public projection/
  upload/readback/recheck and private materialization as separate workerd
  invocations against local R2. It samples retained heap plus ArrayBuffer backing
  stores after heap snapshots, keeping each stage's inputs/results reachable.
  On local workerd `1.20261006.1`, retained stages were approximately **37–75 MiB**
  for the four shapes. Local workerd does not enforce the deployed memory cap;
  these samples do not establish transient peaks, deployed application baseline
  or concurrent invocation headroom.
- The orchestration suite rejects source identity drift during upload before
  snapshot-ready/current-pointer writes and retains the locked eligibility gate.
  Existing persistence integration covers fencing, atomic materialization, failure
  recovery and signed worldbook/Regex/script publication.
- Historical v1/v2 artifact extraction, signed inventory mismatch, corrupt bytes,
  untrusted signatures and exact public projection remain covered.

## Deployed acceptance still required

After explicit Preview deployment/write authorization, retest both original
failure shapes through save, validation, approval, build, Registry publication,
download, verification and installation. Record candidate, submission/snapshot/
artifact bytes and final persisted state; include the >1 MiB script journey for
#313. Measure the deployed Worker including its database adapter, upload buffers,
opening-directory composition, transient parsing peaks and concurrency.

The existing compiler still owns complex resource-bearing Markdown that cannot
be segmented; the workflow refactor does not claim a new general-purpose bounded
Markdown parser. Resource-free unsplittable prose coverage is not evidence for
every grammar shape. Preserve this limitation when reporting acceptance.

Respect Preview-only isolation and the exhausted-head recovery tracked by #410;
do not delete data or bypass the FIFO head. Keep #407 open until the outstanding
runtime and end-to-end acceptance is established.
