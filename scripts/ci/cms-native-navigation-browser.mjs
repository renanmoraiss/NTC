// Fixture-only runtime adapter; all navigation and assertions live in the strict TypeScript module.
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { isLocalPersistenceAllowed } from './environment.mts';
import { DRAFT_STRUCTURE_MAX_BYTES, DRAFT_REQUEST_MAX_BYTES } from './native-draft-structure-contract.mts';
import { verifyNativeNavigationBrowser as verify } from './cms-native-navigation-browser.mts';

export function verifyNativeNavigationBrowser(input) {
  return verify(input, {
    isLocalPersistenceAllowed,
    launch: (options) => chromium.launch(options),
    createImageBytes: () => sharp({
      create: { width: 3, height: 2, channels: 3, background: '#567890' },
    }).png().toBuffer(),
    limits: { structure: DRAFT_STRUCTURE_MAX_BYTES, request: DRAFT_REQUEST_MAX_BYTES },
  });
}
