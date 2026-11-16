'use client';

/**
 * The command bar's pieces as their own entry: a host frame, such as the directory's Preview dock, draws the
 * verdict pill and the adjustment actions without loading the workbench.
 */
export {
  ConfigurationCommandActions,
  ConfigurationCommandBar,
  ConfigurationVerdictButton,
  useConfigurationVerdict,
} from './configuration/ConfigurationCommandBar';
