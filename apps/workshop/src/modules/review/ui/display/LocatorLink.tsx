import type { ValidationLocatorV1 } from '@/modules/content/domain';

import { reviewLocatorLabel, reviewLocatorTargetId } from './locator';
import styles from './display.module.css';

export interface LocatorLinkProps {
  locator: ValidationLocatorV1;
  prefix?: string;
}

export function LocatorLink({ locator, prefix }: LocatorLinkProps) {
  return (
    <a className={styles.locatorLink} href={`#${reviewLocatorTargetId(locator)}`}>
      {prefix ? `${prefix}：` : ''}{reviewLocatorLabel(locator)}
    </a>
  );
}
