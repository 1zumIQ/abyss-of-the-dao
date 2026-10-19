'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import { Moon, Sun } from 'lucide-react';
import {
  ThemeProvider as NextThemesProvider,
  useTheme,
} from 'next-themes';
import * as React from 'react';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'daoyuan-theme';
export const THEME_MODES = ['dark', 'light'] as const satisfies readonly ThemeMode[];

/** Site theme provider. Dark remains the default, including without JavaScript; light is optional. Drives <html data-theme="dark|light">, with :root[data-theme='light'] overriding CSS design tokens. */
export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      defaultTheme="dark"
      themes={[...THEME_MODES]}
      enableSystem={false}
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}

export function useThemeMode(): {
  /** Effective theme; server rendering and pre-mount state fall back to dark. */
  mode: ThemeMode;
  mounted: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
} {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const mode: ThemeMode = resolvedTheme === 'light' ? 'light' : 'dark';

  return {
    mode,
    mounted,
    setMode: setTheme,
    toggleMode: React.useCallback(
      () => setTheme(mode === 'dark' ? 'light' : 'dark'),
      [mode, setTheme],
    ),
  };
}

/** Light/dark theme toggle. CSS drives the icon directly from data-theme without waiting for client mount, avoiding hydration mismatch and icon flicker. */
export function ThemeToggle({
  className,
  variant = 'ghost',
  size = 'icon-sm',
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'aria-label' | 'children' | 'onClick' | 'title'>) {
  const t = useTranslations(uiMessages);
  const { toggleMode } = useThemeMode();

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn('c-theme-toggle', className)}
      aria-label={t('themeToggle')}
      title={t('themeTitle')}
      onClick={toggleMode}
      {...props}
    >
      <Sun aria-hidden className="[html[data-theme='light']_&]:hidden" />
      <Moon aria-hidden className="hidden [html[data-theme='light']_&]:block" />
    </Button>
  );
}
