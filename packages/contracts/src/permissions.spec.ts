import { describe, expect, it } from 'vitest';
import {
  PERMISSION_KEYS,
  SYSTEM_ROLE_GRANTS,
  SYSTEM_ROLE_KEYS,
  SYSTEM_ROLE_NAMES,
  hasPermission,
  permissionModule,
} from './permissions.js';

describe('permission registry', () => {
  it('uses module.action keys', () => {
    for (const key of PERMISSION_KEYS) expect(key).toMatch(/^[a-z][a-z-]*\.[a-z][a-z-]*$/);
    expect(permissionModule('cost-estimation.view-internal')).toBe('cost-estimation');
  });

  it('grants only registered permissions to system roles', () => {
    for (const role of SYSTEM_ROLE_KEYS) {
      for (const key of Object.keys(SYSTEM_ROLE_GRANTS[role])) {
        expect(PERMISSION_KEYS, `${role} → ${key}`).toContain(key);
      }
      expect(SYSTEM_ROLE_NAMES[role]).toBeTruthy();
    }
  });

  it('gives the owner every permission at full scope', () => {
    expect(Object.keys(SYSTEM_ROLE_GRANTS.owner).sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(new Set(Object.values(SYSTEM_ROLE_GRANTS.owner))).toEqual(new Set(['all']));
  });

  it('keeps workers away from money and limited to assigned projects', () => {
    const worker = SYSTEM_ROLE_GRANTS.worker;
    expect(worker['finance.read']).toBeUndefined();
    expect(worker['cost-estimation.view-internal']).toBeUndefined();
    expect(worker['projects.read']).toBe('assigned');
    expect(worker['work-reports.create']).toBe('own');
  });

  it('keeps viewers read-only and away from finance', () => {
    const viewer = SYSTEM_ROLE_GRANTS.viewer;
    expect(Object.keys(viewer).every((k) => k.endsWith('.read'))).toBe(true);
    expect(viewer['finance.read']).toBeUndefined();
  });

  it('does not let admins handle money', () => {
    expect(SYSTEM_ROLE_GRANTS.admin['finance.manage']).toBeUndefined();
    expect(SYSTEM_ROLE_GRANTS.admin['finance.read']).toBe('all');
  });

  it('compares scopes', () => {
    const grants = { 'projects.read': 'assigned' } as const;
    expect(hasPermission(grants, 'projects.read')).toBe(true);
    expect(hasPermission(grants, 'projects.read', 'assigned')).toBe(true);
    expect(hasPermission(grants, 'projects.read', 'all')).toBe(false);
    expect(hasPermission(grants, 'projects.update')).toBe(false);
  });
});
