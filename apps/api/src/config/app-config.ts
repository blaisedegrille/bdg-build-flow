import { Global, Module } from '@nestjs/common';
import { type AppEnv, validateEnv } from './env.js';

/**
 * Typed, validated environment. Inject `AppConfig` and read `config.env.PORT`:
 * every value was checked once at startup, and the app does not boot otherwise.
 */
export class AppConfig {
  constructor(readonly env: Readonly<AppEnv>) {}
}

@Global()
@Module({
  providers: [
    {
      provide: AppConfig,
      useFactory: (): AppConfig => new AppConfig(Object.freeze(validateEnv(process.env))),
    },
  ],
  exports: [AppConfig],
})
export class AppConfigModule {}
