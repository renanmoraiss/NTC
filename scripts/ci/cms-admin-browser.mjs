import { chromium } from '@playwright/test';
import { createAdminPresentationVerifier } from './cms-admin-browser.mts';

export const verifyAdminPresentation = createAdminPresentationVerifier((options) =>
  chromium.launch(options),
);
