import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PasswordHasher } from '../../common/security/password-hasher.js';
import { IDENTITY_ENTITIES } from '../identity/entities/index.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordLinkService } from './password-link.service.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [TypeOrmModule.forFeature(IDENTITY_ENTITIES)],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    PasswordLinkService,
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
  ],
  exports: [PasswordLinkService, SessionService, PasswordHasher],
})
export class AuthModule {}
