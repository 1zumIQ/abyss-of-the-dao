# Documentation guide

Start with [project structure](./architecture/project-structure.md) for current
workspace, runtime, deployment and verification ownership, and
[schema evolution](./architecture/schema-evolution.md) for shipped contracts and
historical readers.

## Find the current owner

| Location | Purpose |
| --- | --- |
| [Architecture](./architecture/) | Current system specifications and contracts |
| [Integration guides](./guides/) | Public API and Widget usage |
| [Operations](./operations/) | Release, monitoring and maintenance procedures; recorded remote state must be rechecked before acting |
| [Development](./development/) | Repeatable local and Preview testing workflows |
| [Feature specifications](./compose/spec/) | Retained feature contracts and acceptance boundaries, including completed features |
| [Decisions](./decisions/) | Design rationale, alternatives and amendments; read each status and successor link before applying an older decision |
| [Open acceptance work](./todos/) | Outstanding verification that local tests have not established |
| [Retained historical evidence](./archive/) | Evidence with explicit limitations, rather than current implementation instructions |

A completed implementation does not make its contract obsolete. Older filenames
may still own current behavior or shipped compatibility. Superseded ADRs retain
useful rationale in place and point to their current owner. In particular,
[post-launch compatibility](./decisions/2026-08-30-workshop-post-launch-compatibility.md)
supersedes earlier pre-launch reset and reader-removal allowances.

Remove obsolete task checklists and execution records once their useful
requirements, rationale and verification evidence live with the current owner.
Repair inbound links when removing or moving a document. Preserve unresolved
acceptance gaps; a local test or build does not establish deployment or device
acceptance.

## Language and source data

Documentation and retained historical explanations use English. Chinese remains
where it is the actual data being documented: character/lore content, MVU field
keys and literal values, exact lookup names, shipped protocol fixtures, remote
business labels and the `zh` translation of interface copy. Explain these values
in English without renaming them.

The public [authoring guide](../apps/workshop/public/workshop/authoring-guide.md)
and [MVU field reference](../apps/workshop/public/workshop/mvu-fields.md) follow
that distinction. Their public URLs remain stable.
