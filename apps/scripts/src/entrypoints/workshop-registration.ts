declare const __DAOYUAN_WORKSHOP_APP_ORIGIN__: string;
declare const __DAOYUAN_WORKSHOP_CHANNEL__: 'prod' | 'preview';
declare const __DAOYUAN_WORKSHOP_RELEASE_ID__: string;
declare const __DAOYUAN_WORKSHOP_BUILD_ID__: string | undefined;

/** This build's identity. The bootstrap refuses a controller whose registration differs in any field. */
export const workshopRegistration = {
  releaseId: __DAOYUAN_WORKSHOP_RELEASE_ID__,
  ...(typeof __DAOYUAN_WORKSHOP_BUILD_ID__ === 'string'
    ? { buildId: __DAOYUAN_WORKSHOP_BUILD_ID__ } : {}),
  channel: __DAOYUAN_WORKSHOP_CHANNEL__,
  workshopOrigin: __DAOYUAN_WORKSHOP_APP_ORIGIN__,
};
