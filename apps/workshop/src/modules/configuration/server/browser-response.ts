import 'server-only';

import {
  WorkshopConfigurationProtocolSchemaVersion,
  WorkshopConfigurationError,
} from '@/modules/configuration/domain';
import {
  assertWorkshopBrowserJsonSize,
  WorkshopBrowserJsonResponseTooLargeError,
} from '@/platform/browser-json';

export function assertWorkshopConfigurationBrowserResponseSize<Value>(
  value: Value,
): Value {
  const envelope = {
    schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
    data: value,
  };
  try {
    assertWorkshopBrowserJsonSize(envelope);
  } catch (error) {
    if (!(error instanceof WorkshopBrowserJsonResponseTooLargeError)) throw error;
    throw new WorkshopConfigurationError(
      'CONFIGURATION_RESPONSE_TOO_LARGE',
      'The Workshop configuration browser projection exceeds its response limit',
    );
  }
  return value;
}
