import { describe, expect, it } from 'vitest';
import { TERM_TAG, WIDGET_ID_ATTRIBUTE } from './dom-attributes';
import { hasWidgetTerms } from './dom-state';

function rootWithTerm(widgetId: string): HTMLElement {
  const root = document.createElement('div');
  const term = document.createElement(TERM_TAG);
  term.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  term.textContent = '林雪';
  root.append('见', term);
  return root;
}

describe('widget term presence', () => {
  it.each([
    'widget-1',
    'quote"and\\backslash',
    'line\nbreak',
    'nul\0char',
    'emoji\u{1F600}id',
  ])('finds a term of widget %j and none of another widget', (widgetId) => {
    const root = rootWithTerm(widgetId);

    expect(hasWidgetTerms(root, widgetId)).toBe(true);
    expect(hasWidgetTerms(root, `${widgetId}-other`)).toBe(false);
  });

  it('counts a root that is itself the widget term', () => {
    const term = rootWithTerm('widget-1').querySelector(TERM_TAG)!;

    expect(hasWidgetTerms(term, 'widget-1')).toBe(true);
  });

  it('counts any term when no widget is named', () => {
    expect(hasWidgetTerms(rootWithTerm('widget-1'), '')).toBe(true);
    expect(hasWidgetTerms(document.createElement('div'), '')).toBe(false);
  });
});
