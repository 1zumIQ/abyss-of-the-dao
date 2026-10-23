import noLocationAssign from '@next/eslint-plugin-next/dist/rules/no-location-assign-relative-destination.js';
import noDeprecated from 'eslint-plugin-react/lib/rules/no-deprecated.js';
import requireRenderReturn from 'eslint-plugin-react/lib/rules/require-render-return.js';
import hooks from 'eslint-plugin-react-hooks';

// Reuse the existing rules where Oxlint has no stable native implementation.
export default {
  rules: {
    'react-no-deprecated': noDeprecated,
    'react-require-render-return': requireRenderReturn,
    'react-config': hooks.rules.config,
    'react-gating': hooks.rules.gating,
    // Native purity currently rejects request-time Date calls in server components.
    'react-purity': hooks.rules.purity,
    'next-no-location-assign-relative-destination': noLocationAssign.default,
  },
};
