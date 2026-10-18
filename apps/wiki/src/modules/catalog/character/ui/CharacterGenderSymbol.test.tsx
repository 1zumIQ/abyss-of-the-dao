import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CharacterGenderSymbol, characterGenderSymbolFor } from './index';

describe('CharacterGenderSymbol', () => {
  it.each([
    ['男', '♂'],
    ['女', '♀'],
    ['未知', '?'],
    ['双性', '⚥'],
  ])('renders %s as %s', (gender, symbol) => {
    render(<CharacterGenderSymbol gender={gender} />);

    expect(screen.getByLabelText(`性别：${gender}`)).toHaveTextContent(symbol);
    expect(characterGenderSymbolFor(gender)).toBe(symbol);
  });

  it('marks male characters that support female portraits without changing the symbol', () => {
    render(<CharacterGenderSymbol gender="男" supportsFemalePortrait />);

    const symbol = screen.getByLabelText('性别：男，可切换女性画像');
    expect(symbol).toHaveTextContent('♂');
    expect(symbol).toHaveTextContent('♀');
    expect(symbol).toHaveClass('c-character-gender-symbol--portrait-variant');
  });
});
