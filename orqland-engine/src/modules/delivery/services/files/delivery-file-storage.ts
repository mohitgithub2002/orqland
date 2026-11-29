import { Injectable, Logger } from '@nestjs/common';
import { getStorage } from 'firebase-admin/storage';
import { deliveryConfig } from '@/config/delivery.config';
import { firebaseApp } from '@/core/utils/firebase-app';
import { KycCryptoService } from '../kyc/kyc-crypto.service';

/** Where delivery document bytes are kept. The database row (delivery_files) is the access-controlled index. */
export interface DeliveryFileStorage {
  put(key: string, data: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

export const DELIVERY_FILE_STORAGE = Symbol('DELIVERY_FILE_STORAGE');

/**
 * Firebase Cloud Storage (a private Google Cloud Storage bucket).
 *
 * - Objects live under FIREBASE_STORAGE_PREFIX in FIREBASE_STORAGE_BUCKET; they are never made public and no
 *   download tokens are issued — every download goes through the engine, which checks access and audits KYC views.
 * - By default the bytes are AES-256-GCM encrypted with DA_ENCRYPTION_KEY before upload (licence and RC images are
 *   identity documents), so the bucket only ever holds ciphertext. Set FIREBASE_STORAGE_ENCRYPT=false to rely on
 *   Google-managed encryption alone.
 * - Locally, point FIREBASE_STORAGE_EMULATOR_HOST at the Firebase Storage emulator (`firebase emulators:start --only storage`).
 */
@Injectable()
export class FirebaseCloudStorage implements DeliveryFileStorage {
  private readonly logger = new Logger('FirebaseCloudStorage');
  private readonly cfg = deliveryConfig.storage;

  constructor(private readonly crypto: KycCryptoService) {}

  async put(key: string, data: Buffer, mimeType: string): Promise<void> {
    const encrypted = this.cfg.encrypt;
    await this.file(key).save(encrypted ? this.crypto.encryptBuffer(data) : data, {
      resumable: false,
      contentType: encrypted ? 'application/octet-stream' : mimeType,
      metadata: {
        cacheControl: 'private, no-store',
        // Custom metadata: what the plaintext is, and that it is encrypted (no firebaseStorageDownloadTokens is set).
        metadata: { originalContentType: mimeType, encryption: encrypted ? 'aes-256-gcm' : 'none' },
      },
    });
  }

  async get(key: string): Promise<Buffer> {
    const file = this.file(key);
    const [data] = await file.download();
    const [meta] = await file.getMetadata();
    const encrypted = (meta.metadata as Record<string, unknown> | undefined)?.encryption === 'aes-256-gcm';
    return encrypted ? this.crypto.decryptBuffer(data) : data;
  }

  async remove(key: string): Promise<void> {
    try {
      await this.file(key).delete({ ignoreNotFound: true });
    } catch (error) {
      this.logger.warn(`Could not delete ${key}: ${(error as Error).message}`);
    }
  }

  private file(key: string) {
    if (!/^[A-Za-z0-9/_.-]+$/.test(key) || key.includes('..')) throw new Error('Invalid storage key');
    const bucket = this.cfg.bucket();
    if (!bucket) throw new Error('FIREBASE_STORAGE_BUCKET must be set to store delivery documents');
    return getStorage(firebaseApp()).bucket(bucket).file(`${this.cfg.prefix}${key}`);
  }
}
