import type {
  WorkshopDymodVerifiedReleaseEntry,
  WorkshopDymodVerifiedReleaseMaterial,
} from '@daoyuan/rules/transport/verifier';

/** A signed entry that adds a physical entry: the signed body the host installs. */
export type VerifiedAddedEntry = WorkshopDymodVerifiedReleaseEntry;

/**
 * One verified release as installation reads it: the physical additions in
 * `entries` and the replacement declarations apart in `replacements`.
 */
export type VerifiedRelease = WorkshopDymodVerifiedReleaseMaterial;
