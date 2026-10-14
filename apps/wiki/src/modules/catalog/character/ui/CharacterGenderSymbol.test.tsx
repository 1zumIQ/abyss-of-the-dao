import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { CharacterGenderSymbol, characterGenderSymbolFor } from './index';

function SelectChinese() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>Chinese</button>;
}

afterEach(() => {
  act(() => setClientLocale('en'));
});

describe('CharacterGenderSymbol', () => {
  it.each([
    ['男', 'Male', '♂'],
    ['女', 'Female', '♀'],
    ['未知', 'Unknown', '?'],
    ['双性', 'Intersex', '⚥'],
  ])('renders %s as %s', (gender, label, symbol) => {
    render(<CharacterGenderSymbol gender={gender} />);

    expect(screen.getByLabelText(`Gender: ${label}`)).toHaveTextContent(symbol);
    expect(characterGenderSymbolFor(gender)).toBe(symbol);
  });

  it('marks male characters that support female portraits without changing the symbol', () => {
    render(<CharacterGenderSymbol gender="男" supportsFemalePortrait />);

    const symbol = screen.getByLabelText('Gender: male, female portrait available');
    expect(symbol).toHaveTextContent('♂');
    expect(symbol).toHaveTextContent('♀');
  });

  it('updates accessible copy when the locale changes and preserves the catalog gender', () => {
    render(
      <LocaleProvider>
        <SelectChinese />
        <CharacterGenderSymbol gender="女" />
      </LocaleProvider>,
    );

    expect(screen.getByLabelText('Gender: Female')).toHaveTextContent('♀');
    fireEvent.click(screen.getByRole('button', { name: 'Chinese' }));
    expect(screen.getByLabelText('性别：女')).toHaveTextContent('♀');
    expect(characterGenderSymbolFor('女')).toBe('♀');
  });
});
