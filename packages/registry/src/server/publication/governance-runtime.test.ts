import { describe, expect, it } from 'vitest';

import { WorkshopDatabaseConfigurationError } from '@daoyuan/database/workshop/contract';

import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from './governance-runtime';

describe('Registry availability governance runtime', () => {
  it('defers database configuration until the first producer operation', () => {
    const producer = createWorkshopRegistryAvailabilityGovernanceProducer({
      DAOYUAN_ENVIRONMENT: 'staging',
    });

    expect(() => Reflect.apply(
      producer.prepareCurrentPublisherProfile,
      producer,
      [undefined, `pub_v1_${'a'.repeat(32)}`],
    )).toThrow(WorkshopDatabaseConfigurationError);
  });
});
