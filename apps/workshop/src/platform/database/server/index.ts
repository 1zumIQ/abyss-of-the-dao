import 'server-only';

export {
  createWorkshopDatabaseExecutor,
  getWorkshopDb,
  withWorkshopDb,
  type WorkshopDatabase,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseSession,
  type WorkshopDatabaseSessionFactory,
  type WorkshopDatabaseTransaction,
} from './client';
export {
  resolveWorkshopRuntimeDatabaseConfig,
  WorkshopDatabaseConfigurationError,
  type WorkshopDatabaseEnvironment,
  type WorkshopRuntimeDatabaseConfig,
} from './runtime-config';
export {
  findPostgresError,
  type PostgresErrorDetails,
  type PostgresErrorMatch,
} from './postgres-errors';
