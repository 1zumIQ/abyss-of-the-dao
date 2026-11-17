/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { messages } from './messages';
import { RegistryTargetCoreDependencyPath } from './RelationsEditor';

describe('RegistryTargetCoreDependencyPath', () => {
  it('renders the trusted Registry dependency path without deriving a replacement', () => {
    render(createElement(RegistryTargetCoreDependencyPath, { target: {
      kind: 'component',
      targetId: 'daoyuan.lorebook',
      displayName: '世界书',
      availableVersions: ['5.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [{
        declaredById: 'daoyuan.lorebook',
        targetId: 'daoyuan.core',
        range: '5.2.0',
      }],
    } }));

    const step = screen.getByRole('listitem');
    expect(within(step).getByText('daoyuan.lorebook')).toBeInTheDocument();
    expect(within(step).getByText('daoyuan.core')).toBeInTheDocument();
    expect(within(step).getByText('5.2.0')).toBeInTheDocument();
    expect(screen.queryByText(translate(
      messages,
      'en',
      'registrytargetcoredependencypath.thisIsAlreadyTheDaoyuanBaseComponentDaoyuanCore',
    ), { exact: false })).not.toBeInTheDocument();
  });
});
