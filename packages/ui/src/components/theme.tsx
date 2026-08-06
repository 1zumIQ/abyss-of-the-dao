'use client';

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

/**
 * 站点主题 Provider。暗色为默认主题(与历史行为完全一致,无 JS 时也呈现暗色);
 * 亮色为可选增强。通过 <html data-theme="dark|light"> 驱动,
 * CSS 侧以 `:root[data-theme='light']` 覆盖亮色设计令牌。
 */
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
  /** 当前生效主题;服务端渲染与挂载前一律回退为 'dark'。 */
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

/**
 * 明暗主题切换按钮。图标由 `data-theme` 经 CSS 直接驱动,
 * 无需等待客户端挂载,避免水合不一致与图标闪烁。
 */
export function ThemeToggle({
  className,
  variant = 'ghost',
  size = 'icon-sm',
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'aria-label' | 'children' | 'onClick' | 'title'>) {
  const { toggleMode } = useThemeMode();

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn('c-theme-toggle', className)}
      aria-label="切换亮色与暗色主题"
      title="切换主题"
      onClick={toggleMode}
      {...props}
    >
      <Sun aria-hidden className="[html[data-theme='light']_&]:hidden" />
      <Moon aria-hidden className="hidden [html[data-theme='light']_&]:block" />
    </Button>
  );
}
