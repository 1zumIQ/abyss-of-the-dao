import { z } from 'zod';

export const workshopMaintenanceExecutionEnvironmentSchema = z.enum([
  'development',
  'preview',
  'production',
]);

export type WorkshopMaintenanceExecutionEnvironment = z.infer<
  typeof workshopMaintenanceExecutionEnvironmentSchema
>;
