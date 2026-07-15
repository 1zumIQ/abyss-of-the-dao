import { DEFAULT_VERSION_KEY } from '@/modules/catalog/versioning';
import { configureTermWidgetRuntime } from '@/modules/catalog/terms/widget';

configureTermWidgetRuntime({ defaultVersion: DEFAULT_VERSION_KEY });

export * from '@/modules/catalog/terms/widget';
