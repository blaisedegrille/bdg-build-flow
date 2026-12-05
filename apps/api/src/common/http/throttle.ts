import { Throttle, seconds } from '@nestjs/throttler';

/**
 * For endpoints that cost real CPU or memory (Chromium PDF rendering, exports of up to
 * 50 000 rows): 20 a minute per client, on top of the global limit.
 */
export const HeavyEndpoint = (): MethodDecorator & ClassDecorator =>
  Throttle({ default: { limit: 20, ttl: seconds(60) } });
