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
  it('only counts terms owned by the requested instance', () => {
    const root = rootWithTerm('dao-widget-1');
    expect(hasWidgetTerms(root, 'dao-widget-1')).toBe(true);
    expect(hasWidgetTerms(root, 'dao-widget-2')).toBe(false);
  });

  it('counts a root that is itself the widget term', () => {
    const term = rootWithTerm('dao-widget-1').querySelector(TERM_TAG)!;

    expect(hasWidgetTerms(term, 'dao-widget-1')).toBe(true);
  });
});
