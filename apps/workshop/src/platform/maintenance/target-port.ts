export type WorkshopMaintenanceTargetExecution<Execution> = Readonly<{
  local: Execution;
  relayedPreview: Execution | null;
}>;
