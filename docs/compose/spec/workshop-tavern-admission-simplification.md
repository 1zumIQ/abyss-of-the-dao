# Workshop Tavern admission

- Admit the host only through its existing executable bridge capabilities and decoded operation data,
  without optional helper installation/type or runtime-version probes, preview diagnostics built on
  them, inferred versions, installation aliases, a capability registry or another admission framework.
  Actual Regex execution observations remain. Optional preset read
  capability is checked when reading it; its absence yields partial inspection scope rather than
  preventing bridge creation. Required mutation capabilities remain checked before use.
- Snapshot/host codecs and their historical readers remain unchanged. Scripts emits the existing
  unknown metadata values (`runtime: null`, `extensions: []`, corresponding coverage flags false).
  Workshop ignores historical runtime/extension metadata for admission and coverage presentation.
  Content and Regex execution coverage still describe the real inspection scope. Old Scripts snapshots
  remain readable by new Workshop; deploy Workshop first, then Scripts.
- A builtin locator ambiguity is a warning about that component, not a global admission failure.
  Keep UID/name/content identity rules; do not guess ownership or strip third-party metadata.
  Preserve selected/required unavailable-component blockers and per-target identity checks. Scope
  selected-component diagnostics to the proposed selection so removing an optional unavailable
  component can recover. Unselected unavailable Regex implementation groups do not prevent unrelated
  package plans; selecting an unavailable group still fails before writing.
- Retain signature/artifact validation, controlled-resource ownership, resource bounds, supported wire
  version decoding, exact target checks, stale-source/CAS checks, and durable write confirmation.
  Their evidence protects a real operation or trust boundary and is not replaced by optimistic reads.
- Use regression tests at the existing adapter, actual-state, verdict, and plan owners. Prove that
  metadata mismatch and unrelated unavailable components no longer block valid operations, while
  actual missing host capabilities and unsafe selected/write targets remain rejected.
