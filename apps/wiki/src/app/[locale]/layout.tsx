import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { parseLocale, SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { WikiAgentKnowledgeWebMcp } from '@daoyuan/publishing/agent-knowledge/ui';
import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { RuntimeChrome } from '@/features/preferences/RuntimeChrome';
import { servesAgentKnowledge } from '@/platform/publishing/server/agent-output';
import { WIKI_DOCUMENT_VIEWPORT, WikiDocument, wikiDocumentMetadata } from '../composition/WikiDocument';
import { WikiLocaleAddress } from '../composition/WikiLocaleAddress';
import { WikiMobileShell } from '../composition/WikiMobileShell';
import { WikiNotificationProvider } from '../composition/WikiNotificationProvider';
import '../site.css';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// Preserve background scroll for both directions of modal navigation.
const MODAL_ROUTE_PREFIXES = ['/modal/'] as const;
// Every route modal, including loading shells, renders an aria-modal dialog.
const MODAL_DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]';

export const viewport = WIKI_DOCUMENT_VIEWPORT;

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return wikiDocumentMetadata(params);
}

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

/** The root layout of every Wiki page but the embeds, whose own is `(embed)/[locale]/embed/layout.tsx`. */
export default function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();

    const agentKnowledgeEnabled = servesAgentKnowledge();

    return (
      <WikiDocument locale={locale}>
        <WikiNotificationProvider>
          <NuqsAdapter>
            <ModalInteractionProvider>
              <RouteModalCoordinatorStateProvider>
                <WikiMobileShell>
                  {children}
                </WikiMobileShell>
                <RuntimeChrome />
                <WikiLocaleAddress locale={locale} />
              </RouteModalCoordinatorStateProvider>
            </ModalInteractionProvider>
          </NuqsAdapter>
        </WikiNotificationProvider>
        <WikiAgentKnowledgeWebMcp enabled={agentKnowledgeEnabled} />
        {/* Modal navigation changes history while retaining background scroll. */}
        <ScrollToTopOnNavigation
          skipPathnamePrefixes={MODAL_ROUTE_PREFIXES}
          skipWhenSelector={MODAL_DIALOG_SELECTOR}
        />
      </WikiDocument>
    );
  }));
}
