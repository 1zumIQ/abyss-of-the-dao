import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ModalRouteLoading from './@modal/(.)[version]/characters/[name]/loading';
import VersionLoading from './[version]/loading';

describe('route loading states', () => {
  it('keeps route skeleton implementations out of the client-shared state view module', () => {
    const stateViewsSource = readFileSync(resolve(process.cwd(), 'src/components/StateViews.tsx'), 'utf8');
    const versionLoadingSource = readFileSync(resolve(process.cwd(), 'src/app/[version]/loading.tsx'), 'utf8');
    const modalLoadingSource = readFileSync(resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx'), 'utf8');

    expect(stateViewsSource).not.toContain('CharacterModalLoadingState');
    expect(stateViewsSource).not.toContain('GalleryLoadingState');
    expect(versionLoadingSource).toContain('../../components/LoadingViews');
    expect(modalLoadingSource).toContain('../../../../../components/LoadingViews');
  });

  it('keeps the intercepted modal loading shell aligned with the real modal layout', () => {
    const { container } = render(<ModalRouteLoading />);
    const dialog = screen.getByRole('dialog', { name: '人物详情' });

    expect(dialog).toHaveClass('c-character-modal');
    expect(dialog).toHaveClass('c-character-modal--route');
    expect(dialog).toHaveClass('c-character-modal--loading');
    expect(dialog).toHaveClass('is-idle');
    expect(dialog).not.toHaveClass('c-character-modal--state');
    expect(container.querySelector('.c-character-modal__media')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__content')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__summary')).not.toBeNull();
    expect(container.querySelector('.c-info-grid')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__absolute-controls')).not.toBeNull();
  });

  it('renders the gallery loading state with the same page shell as the home gallery', () => {
    const { container } = render(<VersionLoading />);

    expect(container.querySelector('.l-app-shell')).not.toBeNull();
    expect(container.querySelector('.c-page-header')).not.toBeNull();
    expect(container.querySelector('.c-filter-panel')).not.toBeNull();
    expect(container.querySelector('.l-character-grid')).not.toBeNull();
    expect(container.querySelectorAll('.c-character-card--loading')).toHaveLength(8);
    expect(container.querySelector('.c-state-view')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('正在读取人物数据');
  });
});
