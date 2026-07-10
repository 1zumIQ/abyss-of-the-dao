import { render } from '@testing-library/react';
import { StrictMode, useLayoutEffect } from 'react';
import type { ApplauseStorePort } from '../applause/client-store-contract';
import { InertApplauseStore } from '../applause/inert-client-store';
import {
  ApplauseProvider,
  useActivateApplauseStore,
  useApplauseStore,
} from './ApplauseProvider';

function StoreProbe({ onStore }: { onStore: (store: ApplauseStorePort) => void }) {
  onStore(useApplauseStore());
  return null;
}

function ActivationProbe({ factory }: { factory: () => ApplauseStorePort }) {
  const activate = useActivateApplauseStore();
  useLayoutEffect(() => {
    activate(factory);
  }, [activate, factory]);
  return null;
}

describe('ApplauseProvider core boundary', () => {
  it('keeps the document provider inert until an applause consumer installs the core', () => {
    let currentStore: ApplauseStorePort | undefined;
    render(
      <ApplauseProvider enableLifecycle={false}>
        <StoreProbe onStore={(store) => { currentStore = store; }} />
      </ApplauseProvider>,
    );

    expect(currentStore).toBeInstanceOf(InertApplauseStore);
    expect(currentStore?.getGlobalSnapshot()).toEqual({
      writeDisabled: false,
      writeDisabledUntilMono: 0,
      readDisabled: false,
      readDisabledUntilMono: 0,
    });
  });

  it('installs one document-wide store across concurrent boundaries and Strict Mode replay', () => {
    const activeStore = new InertApplauseStore();
    const factory = jest.fn(() => activeStore);
    let currentStore: ApplauseStorePort | undefined;
    render(
      <StrictMode>
        <ApplauseProvider enableLifecycle={false}>
          <ActivationProbe factory={factory} />
          <ActivationProbe factory={factory} />
          <StoreProbe onStore={(store) => { currentStore = store; }} />
        </ApplauseProvider>
      </StrictMode>,
    );

    expect(factory).toHaveBeenCalledTimes(1);
    expect(currentStore).toBe(activeStore);
  });

  it('retains an explicitly provided test store when a consumer boundary mounts', () => {
    const providedStore = new InertApplauseStore();
    const factory = jest.fn(() => new InertApplauseStore());
    let currentStore: ApplauseStorePort | undefined;
    render(
      <ApplauseProvider store={providedStore} enableLifecycle={false}>
        <ActivationProbe factory={factory} />
        <StoreProbe onStore={(store) => { currentStore = store; }} />
      </ApplauseProvider>,
    );

    expect(factory).not.toHaveBeenCalled();
    expect(currentStore).toBe(providedStore);
  });
});
