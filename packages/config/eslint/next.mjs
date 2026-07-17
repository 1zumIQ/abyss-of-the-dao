import { fixupConfigRules } from '@eslint/compat';
import nextCoreWebVitalsConfig from 'eslint-config-next/core-web-vitals';
import tsEslint from 'typescript-eslint';

const nextConfig = nextCoreWebVitalsConfig.filter(
  (config) => config.name !== 'next/typescript',
);

function scopeConfigs(configs, files, ignores) {
  return configs.map((config) => ({
    ...config,
    files,
    ...(ignores.length > 0 ? { ignores } : {}),
  }));
}

export function createNextEslintConfig({
  nextFiles,
  typeCheckedFiles,
  typeCheckedIgnores = [],
  tsconfigRootDir,
}, ...configs) {
  const scopedNextConfig = fixupConfigRules(nextConfig).map((config) => (
    config.rules ? { ...config, files: nextFiles } : config
  ));
  const strictTypeCheckedConfig = scopeConfigs(
    tsEslint.configs.strictTypeChecked,
    typeCheckedFiles,
    typeCheckedIgnores,
  );
  return tsEslint.config(
    ...scopedNextConfig,
    ...tsEslint.configs.recommended,
    ...strictTypeCheckedConfig,
    {
      files: typeCheckedFiles,
      ignores: typeCheckedIgnores,
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir,
        },
      },
      rules: {
        // These produce broad assertion/binding churn without strengthening
        // the async and unsafe-value boundaries this policy is intended to gate.
        '@typescript-eslint/no-unnecessary-type-assertion': 'off',
        '@typescript-eslint/unbound-method': 'off',
        '@typescript-eslint/no-redundant-type-constituents': 'off',
        '@typescript-eslint/require-await': 'off',
        // Keep strict type-aware correctness rules while leaving these
        // stylistic or migration-heavy preferences to focused refactors.
        '@typescript-eslint/no-confusing-void-expression': 'off',
        '@typescript-eslint/no-deprecated': 'off',
        '@typescript-eslint/no-dynamic-delete': 'off',
        '@typescript-eslint/no-extraneous-class': 'off',
        '@typescript-eslint/no-invalid-void-type': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'off',
        '@typescript-eslint/no-unnecessary-condition': 'off',
        '@typescript-eslint/no-unnecessary-template-expression': 'off',
        '@typescript-eslint/no-unnecessary-type-arguments': 'off',
        '@typescript-eslint/no-unnecessary-type-conversion': 'off',
        '@typescript-eslint/no-unnecessary-type-parameters': 'off',
        '@typescript-eslint/restrict-plus-operands': 'off',
        '@typescript-eslint/restrict-template-expressions': [
          'error',
          { allowNumber: true },
        ],
        '@typescript-eslint/return-await': 'off',
        '@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
      },
    },
    ...configs,
  );
}
