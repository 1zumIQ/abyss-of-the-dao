# Readable installed entry names

## Display and identity

Installed Worldbook and Character entry names use `[MOD|DLC][package name][version][entry display name]`. Display names come from verified release entities or the same field in a verified installation record; preserve legal brackets. Names are display-only and never grant identity.

`extra.daoyuanWorkshopEntry` has an independent Envelope v1 containing `packageId`, `version`, full `artifactSha256`, `entryId` and `kind: worldbook | character`. Decode from `unknown` with its owning codec. Unknown/invalid/conflicting metadata cannot fall back to name recognition. Recognition also requires the managed worldbook, installation record and unique logical identity. Preserve the shipped five-part name reader only when identity extra is absent; ordinary four-part names are not installation proof. Regex naming/ownership/recovery retains its existing contract.

Tavern Runtime owns host extra reads/writes and their lifecycle tests; Scripts binds configured delivery. Previewer consumes snapshot `managed` identity; raw character-card JSON and unmanaged historical entries retain their existing name checks. Display metadata never substitutes for signed ReleaseDocument or inventory integrity.

## Apply and lazy migration

Capture is read-only. The next normal configuration apply updates retained Worldbook/Character names and extra in the existing transaction using verified installation metadata, even without redownloading release material. Preserve UID, current content and behavior; only explicit signed-content restoration rewrites content. New installs/upgrades/downgrades emit current names and metadata; repeated applies preserve names, identity and physical counts.

Retain prepare, fresh-capture CAS, complete source inventory, managed-worldbook writes, ledger commit and exact final readback. Metadata drift after prepare rejects writes; missing/changed metadata after writing cannot report success. Duplicate identity or bad ownership must not trigger deletion.

Installation Envelope v2 keeps exact inventory data and declares extra-based recognition; preserve shipped v1 readers. Old Scripts rejects migrated v2 installations before writes, including names whose brackets resemble an old marker. Component selection v1 and apply plan v1 remain unchanged.

## Shipped protocol lifecycle

This rollout introduced host/snapshot Envelope v3 with the existing data shapes, preserving host v1/v2 and raw snapshot v1/Envelope v2 readers. Frame writer remains v1. Later versions follow [schema evolution](../../architecture/schema-evolution.md); do not remove reachable five-part names or historical host/snapshot readers.

Deploy Workshop readers before Scripts writers. Old Workshop fails closed on unsupported host offers. Load supporting Scripts to manage migrated ledger v2; rollback never clears entries or rewrites them with an old writer. Retire historical readers only with documented inventory/cache/deployment reachability evidence.
