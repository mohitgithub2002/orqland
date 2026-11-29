import { DynamicModule, Global, Module, type Type } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { FirebaseSocketTokenVerifier } from './firebase-socket-token.verifier';
import { RealtimeEventsService } from './realtime-events.service';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeScopeInterceptor } from './realtime-scope.interceptor';
import { SOCKET_TOKEN_VERIFIER, type SocketTokenVerifier } from './realtime.types';

export interface RealtimeModuleOptions {
  /** Defaults to Firebase ID-token verification (the same token the web app sends to GraphQL). */
  tokenVerifier?: Type<SocketTokenVerifier>;
}

/**
 * Socket.IO realtime channel for live tracking and order / delivery / booking / rental updates.
 * Register once in AppModule: `RealtimeModule.forRoot()`.
 */
@Global()
@Module({})
export class RealtimeModule {
  static forRoot(options: RealtimeModuleOptions = {}): DynamicModule {
    return {
      module: RealtimeModule,
      providers: [
        RealtimeEventsService,
        RealtimeGateway,
        { provide: SOCKET_TOKEN_VERIFIER, useClass: options.tokenVerifier ?? FirebaseSocketTokenVerifier },
        { provide: APP_INTERCEPTOR, useClass: RealtimeScopeInterceptor },
      ],
      exports: [RealtimeEventsService],
    };
  }
}
