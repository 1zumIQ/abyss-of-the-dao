'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ArrowUpCircle, Boxes, CircleCheck, List, Star, type LucideIcon } from 'lucide-react';

import { resolveRovingFocusIndex } from '@/modules/shell/ui/roving-focus';

export type DirectoryScope = 'all' | 'installed';
export type DirectoryInstalledScope = 'all' | 'updatable';

/** The consumer's verdict on whether an installed package has a newer release. */
export type IsPackageUpdatable = (
  packageId: string,
  latestAvailableVersion: string | null,
) => boolean;

export interface DirectoryScopeControls {
  scope: DirectoryScope;
  onScopeChange(scope: DirectoryScope): void;
  installedScope?: DirectoryInstalledScope;
  onInstalledScopeChange?(scope: DirectoryInstalledScope): void;
}

type ScopeItem = Readonly<{ packageId: string; latestRelease: { version: string } }>;

const EMPTY_INSTALLED_PACKAGES: ReadonlySet<string> = new Set();

/**
 * 目录范围是会话内的展示筛选:只作用于已加载的条目集合,不写 URL、不影响
 * Registry 查询,所以切换范围只是换一个过滤视图。
 */
export function useDirectoryScope<Item extends ScopeItem>(
  items: readonly Item[],
  installedPackageIds: ReadonlySet<string> = EMPTY_INSTALLED_PACKAGES,
  isPackageUpdatable?: IsPackageUpdatable,
): {
  scope: DirectoryScope;
  installedScope: DirectoryInstalledScope;
  onScopeChange: (scope: DirectoryScope) => void;
  onInstalledScopeChange: (scope: DirectoryInstalledScope) => void;
  visibleItems: readonly Item[];
} {
  const [scope, setScope] = useState<DirectoryScope>('all');
  const [installedScope, setInstalledScope] = useState<DirectoryInstalledScope>('all');
  const visibleItems = useMemo(() => {
    if (scope !== 'installed') return items;
    return items.filter((item) => (
      installedPackageIds.has(item.packageId)
      && (installedScope !== 'updatable'
        || isPackageUpdatable?.(item.packageId, item.latestRelease.version) === true)
    ));
  }, [installedPackageIds, installedScope, isPackageUpdatable, items, scope]);
  return {
    scope,
    installedScope,
    onScopeChange: setScope,
    onInstalledScopeChange: setInstalledScope,
    visibleItems,
  };
}

/**
 * Empty-state copy for the active scope, so every directory surface describes
 * the same scope identically. `null` while the default scope is active.
 */
export function directoryScopeEmptyState(
  scope: DirectoryScope,
  installedScope: DirectoryInstalledScope,
): Readonly<{ title: string; description: string }> | null {
  if (scope !== 'installed') return null;
  return installedScope === 'updatable'
    ? { title: '当前筛选下没有可更新的内容', description: '已安装的扩展发布了新版本时才会出现在这里。' }
    : { title: '当前筛选下没有已安装的内容', description: '待安装的内容在应用到角色卡后才会出现在这里。' };
}

const SCOPE_OPTIONS = [
  { value: 'all', label: '全部类型', icon: Boxes },
  { value: 'installed', label: '已安装', icon: CircleCheck },
] as const;

const FAVORITES_OPTION = { label: '已收藏', icon: Star, title: '收藏功能暂未开放' } as const;

/** Compact layouts render these as icons only, so each keeps a label too; the
 * icons stay legible next to the level-1 set at 0.75rem, and "全部" must not
 * reuse the level-1 Boxes glyph. */
const INSTALLED_SCOPE_OPTIONS = [
  { value: 'all', label: '全部', icon: List },
  { value: 'updatable', label: '可更新', icon: ArrowUpCircle },
] as const;

/**
 * One option of a scope radiogroup. Both groups carry the same ARIA contract,
 * so it lives here instead of at every call site; the caller decides which
 * option holds the group's tab stop. Compact layouts replace the label with
 * the icon and keep the accessible name.
 */
function ScopeOption({ label, icon: Icon, checked, tabbable, className, disabled, title, compact = false, onSelect, onKeyDown, optionRef }: Readonly<{
  label: string;
  icon: LucideIcon;
  checked: boolean;
  tabbable: boolean;
  className: string;
  disabled?: boolean;
  title?: string;
  compact?: boolean;
  onSelect?: () => void;
  onKeyDown?(event: ReactKeyboardEvent<HTMLButtonElement>): void;
  optionRef?(node: HTMLButtonElement | null): void;
}>) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      className={className}
      disabled={disabled}
      title={title}
      tabIndex={tabbable ? 0 : -1}
      ref={optionRef}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <Icon aria-hidden="true" />
      {compact ? null : <span>{label}</span>}
    </button>
  );
}

/**
 * 目录范围 segment control：一级范围 + 嵌在“已安装”段内的二级范围。折叠时该段
 * 显示一级标签与灰显的二级预览,展开后两个二级选项平铺在指示器胶囊上;展开、
 * 预览高亮与指示器滑动全部由 CSS 过渡驱动。
 *
 * 手写 radiogroup 而非 ToggleGroup:二级选项必须嵌在父单元内部,按钮无法嵌套。
 * 折叠态的二级预览本身不是控件,只是一层 aria-hidden 的命中区:标签居中排布,
 * 无法同时充当左右两半的点击目标,所以命中区单独铺一层。三层都由同一份
 * INSTALLED_SCOPE_OPTIONS 和同一个 selectInstalledScope 生成,不会各自漂移。
 */
export function DirectoryScopeFilters({
  scope,
  onScopeChange,
  installedScope = 'all',
  onInstalledScopeChange,
  compact = false,
}: DirectoryScopeControls & { compact?: boolean }) {
  const [previewScope, setPreviewScope] = useState<DirectoryInstalledScope | null>(null);
  const scopeButtons = useRef(new Map<DirectoryScope, HTMLButtonElement>());
  const subScopeButtons = useRef(new Map<DirectoryInstalledScope, HTMLButtonElement>());

  // Activating the installed scope fades its level-1 label out; move a caret
  // that sat there into the active sub option so keyboard and touch users
  // never rest on an invisible control.
  useEffect(() => {
    if (scope !== 'installed') return;
    if (document.activeElement !== scopeButtons.current.get('installed')) return;
    subScopeButtons.current.get(installedScope)?.focus({ preventScroll: true });
  }, [installedScope, scope]);

  const selectInstalledScope = useCallback((next: DirectoryInstalledScope) => {
    setPreviewScope(null);
    if (scope !== 'installed') onScopeChange('installed');
    if (installedScope !== next) onInstalledScopeChange?.(next);
  }, [installedScope, onInstalledScopeChange, onScopeChange, scope]);

  /**
   * The expanded installed cell fades its level-1 radio out, so the caret goes
   * to the sub option that carries the same selection; while the cell is still
   * collapsed the level-1 radio is the visible one, and the effect above moves
   * the caret on once the cell expands.
   */
  const focusScopeOption = (value: DirectoryScope): void => {
    const expanded = value === 'installed' && scope === 'installed';
    const target = expanded
      ? subScopeButtons.current.get(installedScope)
      : scopeButtons.current.get(value);
    target?.focus({ preventScroll: true });
  };

  const moveScopeFocus = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: DirectoryScope,
  ): void => {
    const currentIndex = SCOPE_OPTIONS.findIndex((option) => option.value === current);
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      SCOPE_OPTIONS.length,
      'horizontal',
    );
    const next = nextIndex === null ? undefined : SCOPE_OPTIONS[nextIndex];
    if (!next) return;
    event.preventDefault();
    // Selection follows focus, so the scope moves to wherever the caret lands.
    if (scope !== next.value) onScopeChange(next.value);
    focusScopeOption(next.value);
  };

  const moveInstalledScopeFocus = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void => {
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      INSTALLED_SCOPE_OPTIONS.length,
      'horizontal',
    );
    const next = nextIndex === null ? undefined : INSTALLED_SCOPE_OPTIONS[nextIndex];
    if (!next) return;
    event.preventDefault();
    selectInstalledScope(next.value);
    subScopeButtons.current.get(next.value)?.focus({ preventScroll: true });
  };

  return (
    <div
      className={`c-directory-scope${compact ? ' c-directory-scope--compact' : ''}`}
      role="radiogroup"
      aria-label="目录范围"
      data-scope={scope}
      style={{
        /* The two selectable scopes plus the disabled favorites placeholder. */
        '--scope-control-count': SCOPE_OPTIONS.length + 1,
      } as CSSProperties}
    >
      {SCOPE_OPTIONS.map((option, optionIndex) => {
        const active = scope === option.value;
        const installed = option.value === 'installed';
        // Roving tabindex, one stop per group: the level-1 group always stops
        // at its first option, because the checked installed radio fades out
        // while the sub options are expanded. The checked sub option carries
        // the second stop.
        const tabbable = optionIndex === 0;
        return (
          <div
            key={option.value}
            className={`c-directory-scope__cell${installed ? ' c-directory-scope__cell--installed' : ''}`}
            data-active={active}
          >
            <ScopeOption
              label={option.label}
              icon={option.icon}
              checked={active}
              tabbable={tabbable}
              className="c-directory-scope__option"
              compact={compact}
              optionRef={(node) => {
                if (node) scopeButtons.current.set(option.value, node);
                else scopeButtons.current.delete(option.value);
              }}
              onSelect={() => { if (!active) onScopeChange(option.value); }}
              onKeyDown={(event) => moveScopeFocus(event, option.value)}
            />
            {installed ? (
              <>
                <p className="c-directory-scope__hint" aria-hidden="true">
                  {INSTALLED_SCOPE_OPTIONS.map((sub) => (
                    <span
                      key={sub.value}
                      data-preview={previewScope === sub.value ? 'true' : undefined}
                    >
                      {compact ? <sub.icon aria-hidden="true" /> : (
                        <>
                          <sub.icon aria-hidden="true" />
                          {sub.label}
                        </>
                      )}
                    </span>
                  ))}
                </p>
                {active ? null : (
                  <div className="c-directory-scope__halves">
                    {INSTALLED_SCOPE_OPTIONS.map((sub) => (
                      <button
                        key={sub.value}
                        type="button"
                        aria-hidden="true"
                        tabIndex={-1}
                        className="c-directory-scope__half"
                        onClick={() => selectInstalledScope(sub.value)}
                        onMouseEnter={() => setPreviewScope(sub.value)}
                        onMouseLeave={() => setPreviewScope((current) => (
                          current === sub.value ? null : current
                        ))}
                      />
                    ))}
                  </div>
                )}
                <div
                  className="c-directory-scope__sub"
                  role="radiogroup"
                  aria-label="已安装范围"
                  data-checked={installedScope}
                >
                  {INSTALLED_SCOPE_OPTIONS.map((sub, subIndex) => (
                    <ScopeOption
                      key={sub.value}
                      label={sub.label}
                      icon={sub.icon}
                      checked={installedScope === sub.value}
                      tabbable={installedScope === sub.value}
                      className="c-directory-scope__sub-option"
                      compact={compact}
                      optionRef={(node) => {
                        if (node) subScopeButtons.current.set(sub.value, node);
                        else subScopeButtons.current.delete(sub.value);
                      }}
                      onSelect={() => selectInstalledScope(sub.value)}
                      onKeyDown={(event) => moveInstalledScopeFocus(event, subIndex)}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        );
      })}
      <div className="c-directory-scope__cell">
        <ScopeOption
          label={FAVORITES_OPTION.label}
          icon={FAVORITES_OPTION.icon}
          title={FAVORITES_OPTION.title}
          disabled
          checked={false}
          tabbable={false}
          className="c-directory-scope__option"
          compact={compact}
        />
      </div>
    </div>
  );
}
