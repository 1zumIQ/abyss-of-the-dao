import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { configureTermWidgetRuntime } from '@daoyuan/terms-widget/widget';

configureTermWidgetRuntime({ defaultVersion: DEFAULT_VERSION_KEY });

export * from '@daoyuan/terms-widget/widget';
