'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { defineMessages, parseLocale } from '@daoyuan/i18n/core';

import {
  CircleCheck,
  ExternalLink,
  LoaderCircle,
  LogIn,
  LogOut,
  Languages,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  type ComponentProps,
  useId,
  useState,
  type ReactNode,
} from 'react';

import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { cn } from '@daoyuan/ui/cn';
import { Dialog, DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  LegalConsent,
  LegalDocumentLink,
} from '@daoyuan/ui/legal-consent';

const accountSettingsMessages = defineMessages({
  en: {
    connectingDiscord: 'Connecting to Discord',
    signIn: 'Sign in with {provider}',
    settings: 'Settings',
    account: 'Account',
    connected: 'Connected',
    loading: 'Loading account information',
    logout: 'Sign out',
    sections: 'Settings sections',
    providerAccount: '{provider} account',
    providerConnected: '{provider} connected',
    loggingOut: 'Signing out',
    language: 'Language',
    english: 'English',
    chinese: 'Chinese',
    browserLanguageDefault: 'Uses your browser language until you make a choice. Your choice is saved in this browser.',
    interfacePreferences: 'Interface preferences',
  },
  zh: {
    connectingDiscord: '正在连接 Discord',
    signIn: '使用 {provider} 登录',
    settings: '设置',
    account: '账户',
    connected: '已连接',
    loading: '正在加载账户信息',
    logout: '退出登录',
    sections: '设置分区',
    providerAccount: '{provider} 账户',
    providerConnected: '{provider} 已连接',
    loggingOut: '正在退出',
    language: '语言',
    english: 'English',
    chinese: '中文',
    browserLanguageDefault: '默认使用浏览器语言，手动选择后会记住你在此浏览器中的设置。',
    interfacePreferences: '界面偏好',
  },
});

export type AccountSettingsIdentity = Readonly<{
  identityKey: string;
  avatarUrl: string | null;
  avatarAlt: string;
  displayName: string;
  secondaryLabel: string;
}>;

export type AccountSettingsSection = Readonly<{
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  content: ReactNode;
}>;

export type AccountSettingsDialogClassNames = Readonly<{
  closeButton?: string;
  content?: string;
  header?: string;
  overlay?: string;
  title?: string;
}>;

type AccountSettingsLoginAction =
  | Readonly<{ loginHref: string; onLogin?: never }>
  | Readonly<{ loginHref?: never; onLogin(): void }>;

type AccountSettingsDialogCommonProps = Readonly<{
  open: boolean;
  onOpenChange(open: boolean): void;
  providerLabel: string;
  loading: boolean;
  account?: AccountSettingsIdentity;
  connected?: boolean;
  accountSupplement?: ReactNode;
  disconnectedDescription: ReactNode;
  privacyDescription: ReactNode;
  legalDocument: LegalDocumentLink;
  legalVersion: string;
  error?: string;
  notice?: string;
  loginPending?: boolean;
  loginContinuation?: Readonly<{ label: ReactNode; onContinue(): void }>;
  errorAction?: ReactNode;
  logoutPending?: boolean;
  onLogout(): void;
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus'];
  sections?: readonly AccountSettingsSection[];
  title?: ReactNode;
  sectionLabel?: ReactNode;
  connectedLabel?: ReactNode;
  loadingLabel?: ReactNode;
  loginLabel?: ReactNode;
  logoutLabel?: ReactNode;
  classNames?: AccountSettingsDialogClassNames;
}>;

export type AccountSettingsDialogProps = AccountSettingsDialogCommonProps
  & AccountSettingsLoginAction;

function AccountSettingsAvatar({ account }: { account: AccountSettingsIdentity }) {
  const [imageFailed, setImageFailed] = useState(false);
  const fallbackLabel = Array.from(account.displayName.trim() || account.secondaryLabel.trim())[0]
    ?? '?';

  return (
    <span className="c-settings-account__avatar-frame">
      {account.avatarUrl && !imageFailed ? (
        <img
          src={account.avatarUrl}
          alt={account.avatarAlt}
          className="c-settings-account__avatar-image"
          decoding="async"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="c-settings-account__avatar-fallback" aria-hidden="true">
          {fallbackLabel}
        </span>
      )}
    </span>
  );
}

export function AccountPrivacyDisclosure({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div id={id} className="c-settings-account__disclosure">
      <ShieldCheck aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

type LoginActionProps = Readonly<{
  children: ReactNode;
  disabled: boolean;
  loginHref?: string;
  onLogin?: () => void;
}>;

function LoginAction({
  loginHref,
  onLogin,
  disabled,
  children,
}: LoginActionProps) {
  const className = 'c-settings-account__action c-settings-account__action--primary';
  const content = (
    <>
      <LogIn aria-hidden="true" />
      {children}
      <ExternalLink aria-hidden="true" />
    </>
  );

  return loginHref === undefined ? (
    <button type="button" className={className} disabled={disabled} onClick={onLogin}>
      {content}
    </button>
  ) : (
    <a
      aria-disabled={disabled}
      className={className}
      href={disabled ? undefined : loginHref}
      onClick={(event) => {
        if (disabled) event.preventDefault();
      }}
    >
      {content}
    </a>
  );
}

function DisconnectedAccount({
  disconnectedDescription,
  legalDocument,
  legalVersion,
  loginHref,
  loginLabel,
  loginPending,
  loginContinuation,
  onLogin,
  privacyDescription,
  providerLabel,
}: Readonly<{
  disconnectedDescription: ReactNode;
  legalDocument: LegalDocumentLink;
  legalVersion: string;
  loginHref?: string;
  loginLabel?: ReactNode;
  loginPending: boolean;
  loginContinuation?: AccountSettingsDialogCommonProps['loginContinuation'];
  onLogin?: () => void;
  privacyDescription: ReactNode;
  providerLabel: string;
}>) {
  const t = useTranslations(accountSettingsMessages);
  const [legalAccepted, setLegalAccepted] = useState(false);

  return (
    <div className="c-settings-account c-settings-account--disconnected">
      <p>{disconnectedDescription}</p>
      <AccountPrivacyDisclosure>{privacyDescription}</AccountPrivacyDisclosure>
      {!loginPending && !loginContinuation ? (
        <LegalConsent
          checked={legalAccepted}
          document={legalDocument}
          version={legalVersion}
          onCheckedChange={setLegalAccepted}
        />
      ) : null}
      {loginContinuation ? (
        <LoginAction disabled={false} onLogin={loginContinuation.onContinue}>
          {loginContinuation.label}
        </LoginAction>
      ) : (
        <LoginAction
          disabled={loginPending || !legalAccepted}
          loginHref={loginHref}
          onLogin={() => {
            if (loginPending || !legalAccepted) return;
            setLegalAccepted(false);
            onLogin?.();
          }}
        >
          {loginPending ? t('connectingDiscord') : loginLabel ?? t('signIn', { provider: providerLabel })}
        </LoginAction>
      )}
    </div>
  );
}

function LanguageSettingsSection() {
  const t = useTranslations(accountSettingsMessages);
  const { locale, setLocale } = useLocale();
  const titleId = useId();
  const selectId = useId();
  const descriptionId = useId();

  return (
    <div aria-labelledby={titleId}>
      <div className="c-settings-dialog__section-heading">
        <div className="c-settings-dialog__section-title">
          <p className="c-settings-dialog__eyebrow">{t('interfacePreferences')}</p>
          <div className="c-settings-dialog__section-title-row">
            <h2 id={titleId}>{t('language')}</h2>
          </div>
        </div>
      </div>
      <div className="c-settings-language">
        <div className="c-settings-language__text">
          <label className="c-settings-language__label" htmlFor={selectId}>{t('language')}</label>
          <p id={descriptionId} className="c-settings-language__description">{t('browserLanguageDefault')}</p>
        </div>
        <NativeSelect
          id={selectId}
          aria-describedby={descriptionId}
          value={locale}
          onChange={(event) => {
            const selected = parseLocale(event.currentTarget.value);
            if (selected) setLocale(selected);
          }}
        >
          <NativeSelectOption value="en">{t('english')}</NativeSelectOption>
          <NativeSelectOption value="zh">{t('chinese')}</NativeSelectOption>
        </NativeSelect>
      </div>
    </div>
  );
}

export function AccountSettingsDialog({
  open,
  onOpenChange,
  providerLabel,
  loading,
  account,
  connected = false,
  accountSupplement,
  disconnectedDescription,
  privacyDescription,
  legalDocument,
  legalVersion,
  error,
  notice,
  loginPending = false,
  loginContinuation,
  errorAction,
  logoutPending = false,
  onLogout,
  onCloseAutoFocus,
  sections,
  title,
  sectionLabel,
  connectedLabel,
  loadingLabel,
  loginLabel,
  logoutLabel,
  loginHref,
  onLogin,
  classNames,
}: AccountSettingsDialogProps) {
  const t = useTranslations(accountSettingsMessages);
  const accountTitleId = useId();
  const [activeSectionId, setActiveSectionId] = useState('account');
  const settingsSections: readonly AccountSettingsSection[] = [
    {
      id: 'language',
      label: t('language'),
      icon: <Languages aria-hidden="true" />,
      content: <LanguageSettingsSection />,
    },
    ...(sections ?? []),
  ];
  const activeSection = settingsSections.find((section) => section.id === activeSectionId);
  const isConnected = Boolean(account) || connected;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className={cn('c-account-settings-dialog__content', classNames?.content)}
        closeButtonClassName={classNames?.closeButton}
        onCloseAutoFocus={onCloseAutoFocus}
        overlayClassName={classNames?.overlay}
      >
        <div className={cn('c-settings-dialog__header', classNames?.header)}>
          <DialogTitle className={classNames?.title}>{title ?? t('settings')}</DialogTitle>
        </div>
        <div className="c-settings-dialog__layout">
          <nav className="c-settings-dialog__navigation" aria-label={t('sections')}>
            <button
              type="button"
              className={cn('c-settings-dialog__navigation-item', !activeSection && 'is-active')}
              aria-current={activeSection ? undefined : 'page'}
              onClick={() => setActiveSectionId('account')}
            >
              <UserRound aria-hidden="true" />
              {sectionLabel ?? t('account')}
            </button>
            {settingsSections.map((section) => (
              <button
                key={section.id}
                type="button"
                className={cn(
                  'c-settings-dialog__navigation-item',
                  activeSection?.id === section.id && 'is-active',
                )}
                aria-current={activeSection?.id === section.id ? 'page' : undefined}
                onClick={() => setActiveSectionId(section.id)}
              >
                {section.icon}
                {section.label}
              </button>
            ))}
          </nav>
          {activeSection ? (
            <section className="c-settings-dialog__section">
              {activeSection.content}
            </section>
          ) : (
            <section className="c-settings-dialog__section" aria-labelledby={accountTitleId}>
              <div className="c-settings-dialog__section-heading">
                <div className="c-settings-dialog__section-title">
                  <p className="c-settings-dialog__eyebrow">{providerLabel}</p>
                  <div className="c-settings-dialog__section-title-row">
                    <h2 id={accountTitleId}>{t('providerAccount', { provider: providerLabel })}</h2>
                    {isConnected ? (
                      <span className="c-settings-account__status">
                        <CircleCheck aria-hidden="true" />
                        {connectedLabel ?? t('connected')}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
              {loading ? (
                <div className="c-settings-account__loading" role="status">
                  <LoaderCircle aria-hidden="true" />
                  {loadingLabel ?? t('loading')}
                </div>
              ) : isConnected ? (
                <div className="c-settings-account">
                  <div className="c-settings-account__identity">
                    {account ? (
                      <>
                        <AccountSettingsAvatar key={account.identityKey} account={account} />
                        <div>
                          <strong>{account.displayName}</strong>
                          <span>{account.secondaryLabel}</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="c-settings-account__avatar-frame" aria-hidden="true">
                          <UserRound />
                        </span>
                        <strong>{t('providerConnected', { provider: providerLabel })}</strong>
                      </>
                    )}
                  </div>
                  {accountSupplement}
                  <AccountPrivacyDisclosure>{privacyDescription}</AccountPrivacyDisclosure>
                  <LegalDocumentLink document={legalDocument} version={legalVersion} />
                  <button
                    type="button"
                    className="c-settings-account__action c-settings-account__action--secondary"
                    disabled={logoutPending}
                    onClick={onLogout}
                  >
                    <LogOut aria-hidden="true" />
                    {logoutPending ? t('loggingOut') : logoutLabel ?? t('logout')}
                  </button>
                </div>
              ) : (
                <DisconnectedAccount
                  disconnectedDescription={disconnectedDescription}
                  legalDocument={legalDocument}
                  legalVersion={legalVersion}
                  loginHref={loginHref}
                  loginLabel={loginLabel}
                  loginPending={loginPending}
                  loginContinuation={loginContinuation}
                  onLogin={onLogin}
                  privacyDescription={privacyDescription}
                  providerLabel={providerLabel}
                />
              )}
              <FeedbackStatus label={t('account')} message={error || notice} tone={error ? 'error' : 'info'}>
                {error && notice ? <p>{notice}</p> : null}
                {errorAction}
              </FeedbackStatus>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled = false,
  'aria-describedby': describedBy,
}: Readonly<{
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  'aria-describedby'?: string;
  onCheckedChange: (checked: boolean) => void;
}>) {
  const labelId = useId();
  const descriptionId = useId();

  return (
    <div className="c-settings-toggle">
      <div className="c-settings-toggle__text">
        <span className="c-settings-toggle__label" id={labelId}>{label}</span>
        {description ? <p id={descriptionId} className="c-settings-toggle__description">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={[description ? descriptionId : undefined, describedBy].filter(Boolean).join(' ') || undefined}
        disabled={disabled}
        className="c-settings-toggle__switch"
        onClick={() => onCheckedChange(!checked)}
      >
        <span className="c-settings-toggle__switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
