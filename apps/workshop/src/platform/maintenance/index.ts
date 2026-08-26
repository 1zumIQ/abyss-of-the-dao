import { z } from 'zod';

export const workshopMaintenanceSecretSchema = z.base64url()
  .min(16)
  .max(256);

export const workshopMaintenanceExecutionEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
]);

export type WorkshopMaintenanceExecutionEnvironment = z.infer<
  typeof workshopMaintenanceExecutionEnvironmentSchema
>;
