'use client';

import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { LegalDocument } from './LegalDocument';
import { disclaimerMessages } from './disclaimer-messages';

export function DisclaimerContent() {
  const { locale } = useLocale();
  const t = useTranslations(disclaimerMessages);
  const { contactEmail, operatorName } = getDaoyuanWikiLegalDocument(locale);

  return (
    <LegalDocument
      summary={t('summary')}
    >
      <section className="c-legal-notice">
        <h2>{t('importantHeading')}</h2>
        <ul>
          <li>{t('communityService')}</li>
          <li>{t('installationWarning')}</li>
          <li>{t('submissionWarning')}</li>
          <li>{t('statutoryRights')}</li>
        </ul>
      </section>

      <section>
        <h2>{t('scopeHeading')}</h2>
        <p>
          {t('scopeNature')}
        </p>
        <p>
          {t('scopeServices')}<strong>{operatorName}</strong>{t('contactPrefix')}<a href={`mailto:${contactEmail}`}>{contactEmail}</a>{t('sentencePeriod')}
        </p>
        <div className="c-legal-notice">
          <p>
            <strong>{t('serviceRegionLabel')}</strong>
            {t('serviceRegion')}
          </p>
        </div>
        <p>
          {t('confirmation')}
        </p>
        <p>
          {t('changes')}
        </p>
      </section>

      <section>
        <h2>{t('informationHeading')}</h2>
        <p>
          {t('informationSources')}
        </p>
        <p>
          {t('informationLimits')}
        </p>
      </section>

      <section>
        <h2>{t('submissionHeading')}</h2>
        <p>
          {t('submissionRights')}
        </p>
        <div className="c-legal-notice">
          <p>
            <strong>{t('licensePurpose')}</strong>
            {t('licenseGrant')}
          </p>
        </div>
        <p>
          {t('licenseLimits')}
        </p>
        <p>
          {t('moderation')}
        </p>
        <p>
          {t('reviewRequests')}
        </p>
        <h3>{t('infringementHeading')}</h3>
        <p>
          {t('infringementNoticePrefix')} <a href={`mailto:${contactEmail}`}>{contactEmail}</a> {t('infringementNotice')}
        </p>
        <p>
          {t('infringementResponse')}
        </p>
      </section>

      <section>
        <h2>{t('modHeading')}</h2>
        <div className="c-legal-notice">
          <p>
            {t('modChecks')}
          </p>
        </div>
        <p>
          {t('modReviewLimits')}
        </p>
        <p>
          {t('modLicense')}
        </p>
      </section>

      <section>
        <h2>{t('accountHeading')}</h2>
        <ul>
          <li>{t('accountProtection')}</li>
          <li>{t('accountControls')}</li>
          <li>{t('accountPrivacy')}</li>
        </ul>
        <p>
          {t('accountIncidents')}
        </p>
      </section>

      <section>
        <h2>{t('privacyHeading')}</h2>
        <h3>{t('processingHeading')}</h3>
        <ul>
          <li>
            <strong>{t('loginDataLabel')}</strong>
            {t('loginData')}
          </li>
          <li><strong>{t('interactionLabel')}</strong>{t('interactionData')}</li>
          <li><strong>{t('workshopLabel')}</strong>{t('workshopData')}</li>
          <li><strong>{t('securityDataLabel')}</strong>{t('securityData')}</li>
        </ul>
        <p>
          {t('publicInformation')}
        </p>
        <p>
          {t('processingChanges')}
        </p>

        <h3>{t('retentionHeading')}</h3>
        <ul>
          <li>{t('sessionRetention')}</li>
          <li>{t('temporaryRetention')}</li>
          <li>{t('deviceSessionRetention')}</li>
          <li>{t('preferencesRetention')}</li>
          <li>{t('interactionRetention')}</li>
          <li>{t('securityRetention')}</li>
          <li>{t('analyticsRetention')}</li>
          <li>{t('workshopRetention')}</li>
        </ul>

        <h3>{t('providersHeading')}</h3>
        <p>
          {t('providersIntro')}
        </p>
        <ul>
          <li>
            <strong>Discord: </strong>
            {t('discordProvider')}
            <a href="https://discord.com/privacy" target="_blank" rel="noopener noreferrer">{t('discordPrivacyLink')}</a>
            {t('discordContactPrefix')} <a href="mailto:privacy@discord.com">privacy@discord.com</a> {t('discordContactSuffix')}
          </li>
          <li>
            <strong>{t('hostingProviderLabel')}</strong>
            {t('hostingProvider')}
          </li>
          <li>
            <strong>{t('storageProviderLabel')}</strong>
            {t('storageProvider')}
          </li>
          <li>
            <strong>{t('interactionProviderLabel')}</strong>
            {t('interactionProvider')}
          </li>
          <li>
            <strong>{t('supportProviderLabel')}</strong>
            {t('supportProvider')}
          </li>
        </ul>
        <p>
          {t('providerSafeguards')}
        </p>
        <p>
          {t('internationalProcessing')}
        </p>
        <p>
          {t('providerChanges')}
        </p>

        <h3>{t('rightsHeading')}</h3>
        <p>
          {t('privacyRights')}
        </p>
        <p>
          {t('privacyRequestPrefix')} <a href={`mailto:${contactEmail}`}>{contactEmail}</a> {t('privacyRequestSuffix')}
        </p>

        <h3>{t('minorsHeading')}</h3>
        <p>
          {t('securityMeasures')}
        </p>
        <p>
          {t('minors')}
        </p>
      </section>

      <section>
        <h2>{t('availabilityHeading')}</h2>
        <p>
          {t('thirdPartyLimits')}
        </p>
        <p>
          {t('availability')}
        </p>
      </section>

      <section>
        <h2>{t('liabilityHeading')}</h2>
        <p>
          {t('liability')}
        </p>
        <div className="c-legal-notice">
          <p>
            <strong>{t('liabilityClarification')}</strong>
            {t('mandatoryLiability')}
          </p>
        </div>
      </section>

      <section>
        <h2>{t('lawHeading')}</h2>
        <p>
          {t('law')}
        </p>
        <p>
          {t('operatorLabel')}<strong>{operatorName}</strong>{t('complaintsPrefix')} <a href={`mailto:${contactEmail}`}>{contactEmail}</a>{t('complaintsSuffix')}
        </p>
      </section>
    </LegalDocument>
  );
}
