import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, seconds } from '@nestjs/throttler';
import { getDataSourceToken } from '@nestjs/typeorm';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import type { Request } from 'express';
import { CLS_CLIENT_IP, resolveRequestId } from '../common/context/request-id.js';
import { ProblemDetailsFilter } from '../common/errors/problem-details.filter.js';
import { createValidationPipe } from '../common/validation/validation.js';
import { AppConfig, AppConfigModule } from '../config/app-config.js';
import { DatabaseModule } from '../database/database.module.js';
import { buildLoggerParams } from './logging.js';

/**
 * Cross-cutting infrastructure every feature module relies on:
 * configuration, database, logging, request context and transactions,
 * rate limiting, the error format and input validation.
 */
@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    LoggerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => buildLoggerParams(config.env),
    }),
    // Request-scoped context (request ID, later the authenticated user) and
    // @Transactional() / TransactionHost for TypeORM, without passing EntityManagers around.
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: resolveRequestId,
        setup: (cls, req: Request) => cls.set(CLS_CLIENT_IP, req.ip ?? null),
      },
      plugins: [
        new ClsPluginTransactional({
          adapter: new TransactionalAdapterTypeOrm({ dataSourceToken: getDataSourceToken() }),
        }),
      ],
    }),
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        throttlers: [
          {
            name: 'default',
            ttl: seconds(config.env.THROTTLE_TTL_SECONDS),
            limit: config.env.THROTTLE_LIMIT,
          },
        ],
      }),
    }),
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class PlatformModule {}
