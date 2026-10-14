import { scriptText } from '@/modules/catalog/embed/locale';
import {
  readWorkshopTavernFailureReason,
  type WorkshopRuntimeAdmissionReason,
} from '../runtime/contracts';
import type { WorkshopBootstrapFailureReason } from './bootstrap-error';

/** JS-Slash-Runner exposes the host's Toastr in its script iframe. */
export function showWorkshopBootstrapFailure(source: Window, failure: unknown): void {
  try {
    const toastr: unknown = Reflect.get(source, 'toastr');
    if (typeof toastr !== 'object' || toastr === null) return;
    const error: unknown = Reflect.get(toastr, 'error');
    if (typeof error !== 'function') return;
    const { title, message } = describeWorkshopBootstrapFailure(failure);
    error.call(toastr, `${message} ${scriptText("If Workshop still does not open, report this notice and the [DaoYuan Workshop] error details from the console.")}`, title, {
      timeOut: 0,
      extendedTimeOut: 0,
      closeButton: true,
      escapeHtml: true,
      preventDuplicates: true,
    });
  } catch {
    // Host presentation is best effort; the entrypoint reports the original error.
  }
}

type FailureNotice = Readonly<{ title: string; message: string }>;

const notices: Record<WorkshopRuntimeAdmissionReason | WorkshopBootstrapFailureReason | 'unknown', FailureNotice> = {
  legacy: {
    title: scriptText("Workshop needs a page refresh"),
    message: scriptText("This page is running an older Workshop version. Save your edits and refresh the Tavern page. If this notice returns, check for enabled older scripts."),
  },
  'different-release': {
    title: scriptText("Workshop version conflict"),
    message: scriptText("The startup script and loaded Workshop have different versions. Check global and character scripts, keep the intended version and channel, save your work, and refresh the Tavern page."),
  },
  foreign: {
    title: scriptText("Workshop API is occupied"),
    message: scriptText("Another object owns the Workshop API on this page. Check for duplicate or older Workshop scripts, save your work, and refresh the Tavern page."),
  },
  incompatible: {
    title: scriptText("Incompatible Workshop runtime"),
    message: scriptText("The Workshop runtime on this page does not meet this version’s requirements. Check the script version, save your work, and refresh the Tavern page."),
  },
  disposing: {
    title: scriptText("Workshop is closing"),
    message: scriptText("Workshop has not finished cleaning up. Save your edits, refresh the Tavern page, and reopen Workshop."),
  },
  disposed: {
    title: scriptText("Workshop stopped"),
    message: scriptText("Workshop has stopped or was removed from this page. Confirm the script is enabled, save your work, and refresh the Tavern page."),
  },
  incomplete: {
    title: scriptText("Workshop initialization is incomplete"),
    message: scriptText("This page has an incomplete startup state. Save your work and refresh the Tavern page. If startup fails again, use the error details to investigate."),
  },
  'helper-api-missing': {
    title: scriptText("Tavern Helper API unavailable"),
    message: scriptText("Tavern Helper does not provide the shared API required by Workshop. Confirm it is enabled and supports this Workshop version, then run this script through Tavern Helper."),
  },
  'host-api-missing': {
    title: scriptText("Incomplete Tavern API"),
    message: scriptText("Tavern is missing the “{capability}” API required by Workshop. Update Tavern Helper to a supported version. If this continues, check Tavern compatibility. Save your work and refresh the Tavern page to retry."),
  },
  'host-unavailable': {
    title: scriptText("Cannot connect to Tavern"),
    message: scriptText("Workshop cannot access its Tavern page. Run the script in Tavern Helper and confirm the main Tavern page has finished loading."),
  },
  'context-unavailable': {
    title: scriptText("Cannot read the Tavern environment"),
    message: scriptText("Tavern did not provide a usable runtime context. Confirm Tavern and Tavern Helper have finished loading and check version compatibility."),
  },
  'character-refresh-unavailable': {
    title: scriptText("Tavern character refresh unavailable"),
    message: scriptText("Workshop cannot access character refresh. Check Tavern version compatibility and whether its scripts loaded successfully."),
  },
  'character-refresh-timeout': {
    title: scriptText("Tavern connection timed out"),
    message: scriptText("Character refresh did not become available within 20 seconds. Check Tavern script loading, save your work, and refresh the Tavern page to retry."),
  },
  'controller-timeout': {
    title: scriptText("Workshop startup timed out"),
    message: scriptText("The Workshop controller did not become ready within 20 seconds. Check your network and script loading, save your work, and refresh the Tavern page to retry."),
  },
  'public-api-conflict': {
    title: scriptText("Workshop shared API conflict"),
    message: scriptText("Another object owns the Workshop shared API. Check for duplicate or older scripts, save your work, and refresh the Tavern page."),
  },
  'public-api-publication-failed': {
    title: scriptText("Workshop API registration failed"),
    message: scriptText("Tavern Helper could not register the Workshop shared API. Check Tavern Helper status and version compatibility."),
  },
  'button-api-missing': {
    title: scriptText("Workshop button unavailable"),
    message: scriptText("Tavern Helper does not provide the button event API. Check its status and version compatibility. If the command registered successfully, try /dymod."),
  },
  'slash-command-unavailable': {
    title: scriptText("Workshop command API unavailable"),
    message: scriptText("Tavern does not provide the API required to register /dymod. Check version compatibility. If the button registered successfully, try the Workshop button."),
  },
  'slash-command-registration-failed': {
    title: scriptText("Workshop command registration failed"),
    message: scriptText("The /dymod command could not register. Check whether another script registered that name. If the button registered successfully, try the Workshop button."),
  },
  unknown: {
    title: scriptText("Workshop startup error"),
    message: scriptText("An unexpected error occurred while starting or opening Workshop. Save your work and try refreshing the Tavern page. If it continues, provide the error details."),
  },
};

const CAPABILITY_PLACEHOLDER = '{capability}';
const noticesByReason = new Map(Object.entries(notices));

function describeWorkshopBootstrapFailure(failure: unknown): FailureNotice {
  const reason = readWorkshopTavernFailureReason(failure);
  const notice = (typeof reason === 'string' ? noticesByReason.get(reason) : undefined)
    ?? notices.unknown;
  if (!notice.message.includes(CAPABILITY_PLACEHOLDER)) return notice;
  const capability = typeof failure === 'object' && failure !== null
    ? (failure as { capability?: unknown }).capability
    : undefined;
  const name = typeof capability === 'string' && capability !== '' ? capability : scriptText("Unknown");
  return { ...notice, message: notice.message.replace(CAPABILITY_PLACEHOLDER, () => name) };
}
