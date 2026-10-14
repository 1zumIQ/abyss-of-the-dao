import type { Metadata } from 'next';

import styles from './local-preview-workspace.module.css';
import { LocalPreviewWorkspace } from './LocalPreviewWorkspace';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export const metadata: Metadata = {
  title: "Configuration · DaoYuan Workshop",
  description: "Select a character card to view installed content, dependencies, and adjustment results.",
  robots: { index: false, follow: false, noarchive: true },
};

/**
 * This Server Component is deliberately independent from a Registry generation.
 * The consumer layout owns the anonymous browser session and its verified Index.
 * Cache the shared shell with the other public consumer pages; personal preview
 * state and artifact authorization are loaded only in the browser.
 */
export default function WorkshopConfigurationsPage() {
  return (
    <div className={`l-container l-stack ${styles.page}`}>
      <LocalPreviewWorkspace />
    </div>
  );
}
