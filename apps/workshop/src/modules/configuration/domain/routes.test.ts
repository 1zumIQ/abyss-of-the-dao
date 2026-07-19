import { describe, expect, it } from '@jest/globals';

import {
  workshopConfigurationApiPath,
  workshopConfigurationBootstrapApiPath,
  workshopConfigurationPagePath,
  workshopConfigurationUpgradePlansApiPath,
  workshopConfigurationUpgradesApiPath,
  workshopConfigurationsApiPath,
  workshopConfigurationsPagePath,
} from './routes';

const CONFIGURATION_ID = '01890d57-02d8-7cc1-98a1-123456789abc';

describe('Workshop configuration routes', () => {
  it('builds the canonical page and API paths', () => {
    expect(workshopConfigurationsPagePath()).toBe('/workshop/configurations');
    expect(workshopConfigurationPagePath(CONFIGURATION_ID)).toBe(
      `/workshop/configurations/${CONFIGURATION_ID}`,
    );
    expect(workshopConfigurationsApiPath()).toBe('/workshop/api/configurations');
    expect(workshopConfigurationBootstrapApiPath()).toBe(
      '/workshop/api/configurations/bootstrap',
    );
    expect(workshopConfigurationApiPath(CONFIGURATION_ID)).toBe(
      `/workshop/api/configurations/${CONFIGURATION_ID}`,
    );
    expect(workshopConfigurationUpgradePlansApiPath(CONFIGURATION_ID)).toBe(
      `/workshop/api/configurations/${CONFIGURATION_ID}/upgrade-plans`,
    );
    expect(workshopConfigurationUpgradesApiPath(CONFIGURATION_ID)).toBe(
      `/workshop/api/configurations/${CONFIGURATION_ID}/upgrades`,
    );
  });

  it('fails closed for malformed configuration IDs', () => {
    expect(() => workshopConfigurationApiPath('not-a-uuid')).toThrow();
    expect(() => workshopConfigurationPagePath(
      '01890d57-02d8-6cc1-98a1-123456789abc',
    )).toThrow();
  });

  it('builds an encoded opaque configuration list cursor link', () => {
    expect(workshopConfigurationsPagePath('abc_DEF-123')).toBe(
      '/workshop/configurations?cursor=abc_DEF-123',
    );
    expect(() => workshopConfigurationsPagePath('not valid')).toThrow();
  });
});
