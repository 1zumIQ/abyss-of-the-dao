import { findTavernPageWindow } from '@daoyuan/embed/host/parent-window';
import { connectTavernFrame } from '../host-operations/tavern-frame';
import { tavernText } from '../messages';
import { readHostFailureReason } from '../host-operations/report';
import type { WorkshopRuntimeAdmissionReason } from '../runtime/contracts';
import {
  copyWorkshopTavernFailureReport,
  formatWorkshopTavernFailureReport,
  presentWorkshopTavernFailure,
} from '../runtime/console-diagnostics';
import type { WorkshopBootstrapFailureReason } from './bootstrap-error';

export type WorkshopBootstrapFailureReference = Readonly<{
  /** The trace the bootstrap's Console line printed and its consented event carries. */
  failureId: string;
  releaseId: string;
}>;

/**
 * JS-Slash-Runner exposes the host's Toastr in its script iframe; a missing
 * one shows nothing. Unexpected failures name the failure ID and copy the report
 * when clicked. Toastr hides it after that click, so a denied clipboard
 * leaves a persistent warning that repeats the ID.
 */
export function showWorkshopBootstrapFailure(
  source: Window,
  failure: unknown,
  reference: WorkshopBootstrapFailureReference,
): void {
  try {
    const reason = readHostFailureReason(failure);
    const { title, message } = describeWorkshopBootstrapFailure(reason);
    const frame = connectTavernFrame(source);
    if (reason === 'legacy' || reason === 'disposing' || reason === 'different-release') {
      frame.toast('warning', message, title, { escapeHtml: true, preventDuplicates: true });
      return;
    }
    const copy = (): void => {
      // The click lands on the Tavern page, which holds the gesture's activation.
      const page = findTavernPageWindow(source) ?? source;
      void copyWorkshopTavernFailureReport(page, bootstrapFailureReport(failure, reference))
        .then((copied) => {
          if (copied) {
            frame.toast('success', tavernText("Details copied."), title, { escapeHtml: true });
            return;
          }
          // Toastr hides a notice after its click handler runs, so the warning
          // carries the ID and stays until closed; clicks only select its text.
          frame.toast('warning', tavernText(
            "Copying is unavailable. Select failure ID {failureId} in this notice to copy it.",
            { failureId: reference.failureId },
          ), title, {
            timeOut: 0,
            extendedTimeOut: 0,
            closeButton: true,
            escapeHtml: true,
            tapToDismiss: false,
          });
        })
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The click only presents the copy result; the failure itself was already reported under this ID before the notice showed.
        .catch(() => undefined);
    };
    const copyHint = reason === 'helper-api-missing' || reason === 'host-api-missing' || reason === 'browser-capabilities-missing'
      ? tavernText("Copy diagnostics")
      : tavernText(
          "If Workshop still does not open, report failure ID {failureId}. Click this notice to copy its details.",
          { failureId: reference.failureId },
        );
    frame.toast('error', `${message} ${copyHint}`, title, {
      timeOut: 0,
      extendedTimeOut: 0,
      closeButton: true,
      escapeHtml: true,
      preventDuplicates: true,
      onclick: copy,
    });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The bootstrap reported this failure before showing the notice; Toastr is a host plugin that may be absent or broken, and a throw here would escape the bootstrap's failure handler.
  } catch {
    // Host presentation is best effort; the entrypoint reports the original error.
  }
}

function bootstrapFailureReport(failure: unknown, reference: WorkshopBootstrapFailureReference): string {
  const capability = readMissingCapability(failure);
  return formatWorkshopTavernFailureReport(
    presentWorkshopTavernFailure('bootstrap', failure, reference.failureId),
    reference.releaseId,
    capability === undefined ? {} : { Capability: capability },
  );
}

/** The missing interface or browser feature a bootstrap failure names. */
function readMissingCapability(failure: unknown): string | undefined {
  const capability = typeof failure === 'object' && failure !== null
    ? (failure as { capability?: unknown }).capability
    : undefined;
  return typeof capability === 'string' && capability !== '' ? capability : undefined;
}

type FailureNotice = Readonly<{ title: string; message: string }>;
type ScriptMessageKey = Parameters<typeof tavernText>[0];

// Keys are translated when a failure is shown, so the notice follows the current locale.
const notices: Record<
  WorkshopRuntimeAdmissionReason | WorkshopBootstrapFailureReason | 'unknown',
  Readonly<{ title: ScriptMessageKey; message: ScriptMessageKey }>
> = {
  legacy: {
    title: "Workshop needs a page refresh",
    message: "This page is running an older Workshop version. Save your edits and refresh the Tavern page. If this notice returns, check for enabled older scripts.",
  },
  'different-release': {
    title: "Workshop version conflict",
    message: "The startup script and loaded Workshop have different versions. Check global and character scripts, keep the intended version and channel, save your work, and refresh the Tavern page.",
  },
  foreign: {
    title: "Workshop API is occupied",
    message: "Another object owns the Workshop API on this page. Check for duplicate or older Workshop scripts, save your work, and refresh the Tavern page.",
  },
  incompatible: {
    title: "Incompatible Workshop runtime",
    message: "The Workshop runtime on this page does not meet this version’s requirements. Check the script version, save your work, and refresh the Tavern page.",
  },
  disposing: {
    title: "Workshop is closing",
    message: "Workshop has not finished cleaning up. Save your edits, refresh the Tavern page, and reopen Workshop.",
  },
  disposed: {
    title: "Workshop stopped",
    message: "Workshop has stopped or was removed from this page. Confirm the script is enabled, save your work, and refresh the Tavern page.",
  },
  incomplete: {
    title: "Workshop initialization is incomplete",
    message: "This page has an incomplete startup state. Save your work and refresh the Tavern page. If startup fails again, use the error details to investigate.",
  },
  'browser-capabilities-missing': {
    title: "Browser not supported",
    message: "This browser or WebView lacks features required by Workshop: {capability}. Update it or open Tavern in another browser.",
  },
  'helper-api-missing': {
    title: "Tavern Helper API unavailable",
    message: "Tavern Helper does not provide the shared API required by Workshop. Confirm it is enabled and supports this Workshop version, then run this script through Tavern Helper.",
  },
  'host-api-missing': {
    title: "Incomplete Tavern API",
    message: "Tavern is missing the “{capability}” API required by Workshop. Update Tavern Helper to a supported version. If this continues, check Tavern compatibility. Save your work and refresh the Tavern page to retry.",
  },
  'host-unavailable': {
    title: "Cannot connect to Tavern",
    message: "Workshop cannot access its Tavern page. Run the script in Tavern Helper and confirm the main Tavern page has finished loading.",
  },
  'context-unavailable': {
    title: "Cannot read the Tavern environment",
    message: "Tavern did not provide a usable runtime context. Confirm Tavern and Tavern Helper have finished loading and check version compatibility.",
  },
  'character-refresh-unavailable': {
    title: "Tavern character refresh unavailable",
    message: "Workshop cannot access character refresh. Check Tavern version compatibility and whether its scripts loaded successfully.",
  },
  'character-refresh-load-failed': {
    title: "Tavern character refresh unavailable",
    message: "Tavern’s own script could not be loaded. Check your connection, save your work, and refresh the Tavern page.",
  },
  'character-refresh-timeout': {
    title: "Tavern connection timed out",
    message: "Character refresh did not become available within 20 seconds. Check Tavern script loading, save your work, and refresh the Tavern page to retry.",
  },
  'controller-load-failed': {
    title: "Workshop failed to load",
    message: "The Workshop controller script could not be downloaded or run. Check your network and script loading, save your work, and refresh the Tavern page to retry.",
  },
  'controller-timeout': {
    title: "Workshop startup timed out",
    message: "The Workshop controller did not become ready within 20 seconds. Check your network and script loading, save your work, and refresh the Tavern page to retry.",
  },
  'public-api-conflict': {
    title: "Workshop shared API conflict",
    message: "Another object owns the Workshop shared API. Check for duplicate or older scripts, save your work, and refresh the Tavern page.",
  },
  'public-api-publication-failed': {
    title: "Workshop API registration failed",
    message: "Tavern Helper could not register the Workshop shared API. Check Tavern Helper status and version compatibility.",
  },
  'button-api-missing': {
    title: "Workshop button unavailable",
    message: "Tavern Helper does not provide the button event API. Check its status and version compatibility. If the command registered successfully, try /dymod.",
  },
  'slash-command-unavailable': {
    title: "Workshop command API unavailable",
    message: "Tavern does not provide the API required to register /dymod. Check version compatibility. If the button registered successfully, try the Workshop button.",
  },
  'slash-command-registration-failed': {
    title: "Workshop command registration failed",
    message: "The /dymod command could not register. Check whether another script registered that name. If the button registered successfully, try the Workshop button.",
  },
  unknown: {
    title: "Workshop startup error",
    message: "An unexpected error occurred while starting or opening Workshop. Save your work and try refreshing the Tavern page. If it continues, provide the error details.",
  },
};

const noticesByReason = new Map(Object.entries(notices));

function describeWorkshopBootstrapFailure(reason: string): FailureNotice {
  // The reason the event and the copied report carry; one this release has no notice for escalates.
  const notice = noticesByReason.get(reason) ?? notices.unknown;
  return {
    title: tavernText(notice.title),
    message: tavernText(notice.message),
  };
}
