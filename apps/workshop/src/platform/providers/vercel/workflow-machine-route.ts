import 'server-only';

const WORKFLOW_ROOT_PATH = '/.well-known/workflow';

export function isWorkshopProviderWorkflowMachineRoute(
  pathname: string,
): boolean {
  return pathname === WORKFLOW_ROOT_PATH
    || pathname.startsWith(`${WORKFLOW_ROOT_PATH}/`);
}
