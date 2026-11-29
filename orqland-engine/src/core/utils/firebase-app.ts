import { applicationDefault, cert, getApp, getApps, initializeApp, type App, type Credential } from 'firebase-admin/app';

/**
 * The Firebase Admin app used by the Orders & Delivery modules (Cloud Storage, socket authentication).
 * Reuses the default app when the host application already initialised one.
 *
 * Credentials, in order: FIREBASE_SERVICE_ACCOUNT_JSON (JSON or base64 JSON), then Application Default Credentials
 * (GOOGLE_APPLICATION_CREDENTIALS / the runtime service account). With the Storage emulator
 * (FIREBASE_STORAGE_EMULATOR_HOST) no credential is needed.
 */
export function firebaseApp(): App {
  if (getApps().length) return getApp();
  const credential = resolveCredential();
  return initializeApp({
    ...(credential ? { credential } : {}),
    projectId: process.env.FIREBASE_PROJECT_ID || undefined,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
  });
}

function resolveCredential(): Credential | undefined {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (json) return cert(JSON.parse(json.startsWith('{') ? json : Buffer.from(json, 'base64').toString('utf8')));
  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST) return undefined;
  return applicationDefault();
}
