import { afterEach, expect, test } from 'vitest';
import { connectCharacterCreatorTheme } from './theme';

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.body.replaceChildren();
});

test('an embedded creator follows explicit host changes until it is disposed', async () => {
  document.documentElement.dataset.theme = 'light';
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const doc = frame.contentDocument!;
  const dispose = connectCharacterCreatorTheme(doc);
  expect(doc.documentElement.dataset.theme).toBe('light');
  document.documentElement.dataset.theme = 'dark';
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(doc.documentElement.dataset.theme).toBe('dark');
  dispose();
  document.documentElement.dataset.theme = 'light';
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(doc.documentElement.dataset.theme).toBe('dark');
});

test('standalone theme cleanup preserves an explicit theme and removes an inferred one', () => {
  document.documentElement.dataset.theme = 'light';
  connectCharacterCreatorTheme(document)();
  expect(document.documentElement.dataset.theme).toBe('light');
  document.documentElement.removeAttribute('data-theme');
  const dispose = connectCharacterCreatorTheme(document);
  expect(['light', 'dark']).toContain(document.documentElement.dataset.theme);
  dispose();
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});
