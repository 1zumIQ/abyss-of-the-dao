import {
  cloneElement,
  createElement,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';

export type RenderWithProvidersOptions = Readonly<{
  /**
   * Provider elements ordered outermost first; each receives the wrapped tree
   * as its `children`.
   */
  providers?: readonly ReactElement[];
}>;

/**
 * Builds a provider element without children; `renderWithProviders` injects
 * the wrapped tree. Example:
 * `provider(ToastProvider)`, `provider(UserPreferencesProvider, { initialVersion: 'v51' })`.
 */
export function provider<P extends Readonly<Record<string, unknown>>>(
  Component: ComponentType<P>,
  props: Omit<P, 'children'> = {} as Omit<P, 'children'>,
): ReactElement {
  return createElement(
    Component as ComponentType<Omit<P, 'children'>>,
    props as Omit<P, 'children'>,
  );
}

/**
 * Renders with the shared wiki provider stack. `NuqsAdapter` is always the
 * outer provider; pass the rest via `provider(...)`, e.g.
 * `renderWithProviders(<Page />, { providers: [
 *   provider(ToastProvider),
 *   provider(UserPreferencesProvider, { initialVersion: 'v51' }),
 *   provider(ModalInteractionProvider),
 * ] })`.
 */
export function renderWithProviders(
  node: ReactNode,
  options: RenderWithProvidersOptions = {},
): RenderResult {
  const wrapped = (options.providers ?? []).reduceRight<ReactNode>(
    (tree, element) => cloneElement(element, undefined, tree),
    node,
  );
  return render(<NuqsAdapter>{wrapped}</NuqsAdapter>);
}
