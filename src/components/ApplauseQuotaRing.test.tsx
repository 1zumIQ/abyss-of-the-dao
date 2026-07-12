import { render } from '@testing-library/react';
import { ApplauseQuotaRing } from './ApplauseQuotaRing';

describe('ApplauseQuotaRing', () => {
  it.each([
    ['unknown', 200],
    ['provisional', 173],
    ['authoritative', 10],
    ['stale', 1],
    ['exhausted', 0],
  ] as const)('renders the %s state with an exact remaining count', (state, remaining) => {
    const { container } = render(<ApplauseQuotaRing quota={{
      state,
      limit: 200,
      remaining,
      pending: 0,
      inFlight: 0,
      hasLocalAuthority: state === 'authoritative' || state === 'stale' || state === 'exhausted',
    }} />);
    const ring = container.querySelector('.c-applause-quota-ring');
    expect(ring).toHaveAttribute('data-state', state);
    expect(ring).toHaveAttribute('data-remaining', String(remaining));
    expect(ring?.querySelector('.c-applause-quota-ring__number')).toHaveTextContent(String(remaining));
    expect(ring?.querySelectorAll('circle')).toHaveLength(2);
  });

  it('projects the visible remainder into the SVG arc without changing semantics', () => {
    const { container } = render(<ApplauseQuotaRing quota={{
      state: 'authoritative',
      limit: 200,
      remaining: 50,
      pending: 4,
      inFlight: 6,
      hasLocalAuthority: true,
    }} />);
    expect(container.querySelector('.c-applause-quota-ring')).toHaveStyle({
      '--applause-quota-offset': '75',
    });
  });
});
