import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { ACCESS_RULE } from './access.decorators.js';

/** Lists controller routes that declare no access rule. */
export function findUnprotectedRoutes(
  discovery: DiscoveryService,
  scanner: MetadataScanner,
  reflector: Reflector,
): string[] {
  const offenders: string[] = [];
  for (const wrapper of discovery.getControllers()) {
    const { instance, metatype } = wrapper;
    if (!instance || !metatype) continue;
    const prototype = Object.getPrototypeOf(instance) as object;
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler = (prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') continue;
      if (Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
      const rule = reflector.getAllAndOverride(ACCESS_RULE, [handler, metatype]);
      if (rule === undefined) offenders.push(`${metatype.name}.${name}`);
    }
  }
  return offenders;
}

/** Refuses to start the app if any route lacks @Public, @AuthenticatedOnly or @RequirePermissions. */
@Injectable()
export class RouteAccessAudit implements OnApplicationBootstrap {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onApplicationBootstrap(): void {
    const offenders = findUnprotectedRoutes(this.discovery, this.scanner, this.reflector);
    if (offenders.length > 0) {
      throw new Error(
        `Routes without an access rule (add @Public, @AuthenticatedOnly or @RequirePermissions): ${offenders.join(', ')}`,
      );
    }
  }
}
