'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import type { Route } from 'next';
import { usePageRouter } from '@daoyuan/ui/page-link';

import { Button } from '@daoyuan/ui/button';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import { MobileShellDock, MobileShellDockAction } from '@daoyuan/ui/mobile-shell';

import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

import { createCharacterPath, createDlcPath, createModPath } from '../routes';
import { PlusIcon } from './Icons';

type CreatePermission = Readonly<{
  canCreateMod: boolean;
  canCreateDlc: boolean;
  disabled?: boolean;
}>;

type CreateOption = Readonly<{
  key: 'character' | WorkshopPackageType;
  label: string;
  href: Route;
}>;

function getCreateOptions(locale: Locale = DEFAULT_LOCALE): readonly CreateOption[] {
  return [
  { key: 'character', label: translate(messages, locale, "createOptions.quickCharacterUpload"), href: createCharacterPath },
  { key: 'mod', label: translate(messages, locale, "createOptions.createMod"), href: createModPath },
  { key: 'dlc', label: translate(messages, locale, "createOptions.createOfficialDlc"), href: createDlcPath },
];
}



function createOptions({
  canCreateDlc,
  canCreateMod,
}: CreatePermission, locale: Locale = DEFAULT_LOCALE): readonly CreateOption[] {
  return getCreateOptions(locale).filter((option) => (
    option.key === 'dlc' ? canCreateDlc : canCreateMod
  ));
}

/** Creation entry points share MOD/DLC options and permission filtering between the desktop header and mobile top bar. */
export function CreateAction(permissions: CreatePermission) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const options = createOptions(permissions, locale);
  const router = usePageRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <Button asChild>
        <NavigationLink href={options[0].href} aria-disabled={permissions.disabled} onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}>
          {options[0].label}
          <PlusIcon data-icon="inline-end" />
        </NavigationLink>
      </Button>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <Button type="button" disabled={permissions.disabled}>
          {translateCopy("dashboardcreateaction.newWork")}<ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          className="c-dashboard-menu__panel"
          collisionPadding={12}
          sideOffset={6}
        >
          {options.map((option) => (
            <DropdownMenuPrimitive.Item
              key={option.key}
              disabled={permissions.disabled}
              className="c-menu__item"
              onSelect={() => { if (!permissions.disabled) router.push(option.href); }}
            >
              {option.label}
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

/** The create entry as the primary action of the mobile shell's dock, with desktop's choices. */
export function CreateDockAction(permissions: CreatePermission) {
  const options = createOptions(permissions, useLocale().locale);
  // Without a permitted option there is no task, so the dock stays closed.
  return options.length === 0 ? null : (
    <MobileShellDock><CreateDockActionControl {...permissions} /></MobileShellDock>
  );
}

function CreateDockActionControl(permissions: CreatePermission) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const options = createOptions(permissions, locale);
  const router = usePageRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <MobileShellDockAction asChild variant="primary">
        <NavigationLink
          href={options[0].href}
          aria-disabled={permissions.disabled}
          onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}
        >
          <PlusIcon aria-hidden="true" />
          <span className="c-mobile-dock__label">{options[0].label}</span>
        </NavigationLink>
      </MobileShellDockAction>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <MobileShellDockAction
          disabled={permissions.disabled}
          icon={<PlusIcon aria-hidden="true" />}
          variant="primary"
        >
          {translateCopy("dashboardcreateaction.newWork")}
        </MobileShellDockAction>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          loop
          align="center"
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="c-mobile-menu"
          aria-label={translateCopy("dashboardcreateaction.newWork")}
        >
          {options.map((option) => (
            <DropdownMenuItem
              key={option.key}
              disabled={permissions.disabled}
              className="c-mobile-menu__item"
              onSelect={() => { if (!permissions.disabled) router.push(option.href); }}
            >
              <span className="c-mobile-menu__item-label">{option.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
