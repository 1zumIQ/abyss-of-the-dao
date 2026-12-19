# ADR: Supply Workshop Injection from Card Data

> Status: Accepted. Implementation and migration pending.
>
> Date: 2026-12-19
>
> Amends [single core and entry replacement](./2026-12-15-workshop-single-core-and-entry-replacement.md)
> and [preinstalled DLCs and text patches](./2026-12-16-workshop-preinstalled-dlcs-and-text-patches.md).
> Supersedes independent publication of Workshop Injection and unconditional
> rejection of historical component conflicts. Other decisions stand.

## Context

Preview Registry generation 93 contained the signed official 5.7.0 DLC.
Rechecking its 39 eligible releases against 17 cards still failed for ten
releases across five Mods. Three required injection at 5.5.5. Seven allowed
the newer injection version but pinned core 5.5.4, which the 5.7.0 DLC
cannot use. Supplying both missing candidates in a local dependency check
cleared those failures. A missing operator publication could therefore
block Manifest reconciliation and the subsequent cache refresh even when
Card Data already contained the implementation.

A second failure arises when a replacement creator conflicts with the
card's original creator. Rejecting that release on every card also breaks
Mods that require it, even on cards where the original creator can be
removed. The solver needs the ownership of the candidate card to decide.

## Decision

Run the [compatibility gate](../compose/spec/workshop-single-core-and-entry-replacement.md#workshop-deployment-gate)
before deploying a new Workshop build. A failed check leaves the current
deployment in service. The gate checks a snapshot. Registry publication
can continue during activation, so keep the existing commit checks and
post-deploy reconciliation.

Keep one identity, `dlc:daoyuan.workshop_character_pool`. Card Data generates
the replacements for each supported card. Workshop offers it
on demand through the ordinary DLC solver and Entry Replacement pipeline.
It requires no separate submission, approval, Registry publication or
artifact download. A preinstalled DLC owns originals. Injection contributes
edits and owns none of their targets. Both share selection, dependency,
conflict and ordering rules.

Interpret historical relations against each verified card before deciding
eligibility. Preserve the signed constraints. A conflict with a removable
owner can be satisfied by excluding it. A required core cannot be removed.
Keep the same interpretation in Registry maintenance and actual installs.

The [single-core specification](../compose/spec/workshop-single-core-and-entry-replacement.md#historical-releases)
owns the mapping and [injection contract](../compose/spec/workshop-single-core-and-entry-replacement.md#official-character-pool-dlc).
The [cutover specification](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#migrating-published-workshop-injection)
covers previous releases and installed copies.

## Consequences

New cards can support injection without waiting for an operator release.
A missing historical DLC publication no longer blocks reconciliation.
Actual dependency conflicts still do. Existing signed releases and frozen
plans retain their original meaning. Switching an installed copy to the
built-in DLC requires confirmation even when its ID and version match.
