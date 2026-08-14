import { z } from 'zod';

export const workshopMaintenanceSecretSchema = z.base64url()
  .min(16)
  .max(256);

export const workshopMaintenanceProtectionBypassSecretSchema = z.string()
  .min(16)
  .max(1_024)
  .regex(/^[\x21-\x7e]+$/u);

export const workshopMaintenanceExecutionEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
]);

export type WorkshopMaintenanceExecutionEnvironment = z.infer<
  typeof workshopMaintenanceExecutionEnvironmentSchema
>;

export type {
  WorkshopMaintenanceTargetExecution,
} from './target-port';
export * from './workflow-dispatch-policy';
