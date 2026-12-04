import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { AppEnv } from '../config/env.js';
import { buildDataSourceOptions } from './database.options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        ...buildDataSourceOptions(
          {
            NODE_ENV: config.get('NODE_ENV', { infer: true }),
            PORT: config.get('PORT', { infer: true }),
            DATABASE_URL: config.get('DATABASE_URL', { infer: true }),
            MIGRATION_DATABASE_URL: config.get('MIGRATION_DATABASE_URL', { infer: true }),
            DATABASE_SSL: config.get('DATABASE_SSL', { infer: true }),
            DATABASE_POOL_MAX: config.get('DATABASE_POOL_MAX', { infer: true }),
          },
          'app',
        ),
        autoLoadEntities: true,
      }),
    }),
  ],
})
export class DatabaseModule {}
