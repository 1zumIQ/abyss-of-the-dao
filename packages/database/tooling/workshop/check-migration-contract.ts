import { readWorkshopMigrationPlan } from './migration-contract';

const plan = readWorkshopMigrationPlan();
process.stdout.write(`Workshop migration contract verified (${plan.length} migrations).\n`);
