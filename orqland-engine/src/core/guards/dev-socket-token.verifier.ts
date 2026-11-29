// [HOST SHIM] Exists in the main codebase — do not copy.
// The main codebase verifies Firebase ID tokens on the socket (FirebaseSocketTokenVerifier, the module default).
// This harness accepts the same `dev:<orq_users.id>` tokens as GqlAuthGuard.
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '@/infrastructure/database/drizzle.module';
import { orqUsers } from '@/infrastructure/database/schema';
import type { SocketTokenVerifier } from '@/modules/realtime/realtime.types';
import type { AuthUser } from '../decorators/current-user.decorator';

@Injectable()
export class DevSocketTokenVerifier implements SocketTokenVerifier {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async verify(token: string): Promise<AuthUser | null> {
    if (!token.startsWith('dev:') || !/^dev:[0-9a-f-]{36}$/i.test(token)) return null;
    const [user] = await this.db
      .select()
      .from(orqUsers)
      .where(and(eq(orqUsers.id, token.slice(4)), eq(orqUsers.accountStatus, 'ACTIVE')))
      .limit(1);
    return user ? { id: user.id, firebaseUid: user.firebaseUid, orqUserId: user.orqUserId, roles: user.roles } : null;
  }
}
