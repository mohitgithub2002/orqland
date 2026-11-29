import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { getAuth } from 'firebase-admin/auth';
import type { AuthUser } from '@/core/decorators/current-user.decorator';
import { firebaseApp } from '@/core/utils/firebase-app';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqUsers } from '@/infrastructure/database/schema';
import type { SocketTokenVerifier } from './realtime.types';

/**
 * Default socket authentication: the same Firebase ID token the web app sends to GraphQL,
 * mapped to the ACTIVE orq_users row by firebase_uid (the AuthUser shape HttpAuthGuard produces).
 */
@Injectable()
export class FirebaseSocketTokenVerifier implements SocketTokenVerifier {
  private readonly logger = new Logger('FirebaseSocketTokenVerifier');

  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async verify(token: string): Promise<AuthUser | null> {
    try {
      const decoded = await getAuth(firebaseApp()).verifyIdToken(token);
      const [user] = await this.db
        .select()
        .from(orqUsers)
        .where(and(eq(orqUsers.firebaseUid, decoded.uid), eq(orqUsers.accountStatus, 'ACTIVE')))
        .limit(1);
      return user ? { id: user.id, firebaseUid: user.firebaseUid, orqUserId: user.orqUserId, roles: user.roles } : null;
    } catch (error) {
      this.logger.debug(`Socket token rejected: ${(error as Error).message}`);
      return null;
    }
  }
}
