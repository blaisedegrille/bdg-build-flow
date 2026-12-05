import type { PasswordLink } from './auth.js';
import type { PermissionKey, PermissionScope } from './permissions.js';

export interface RoleRef {
  key: string;
  name: string;
}

export interface UserSummary {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  roles: RoleRef[];
  employeeId: string | null;
  lastLoginAt: string | null;
  /** False until the user has set a password from their invite link. */
  hasPassword: boolean;
}

export interface UserDetail extends UserSummary {
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  roleKeys: string[];
  employeeId?: string | null;
}

export interface CreateUserResponse {
  user: UserDetail;
  /** Invite link to hand to the new user (e-mail delivery comes later). */
  passwordLink: PasswordLink;
}

export interface UpdateUserRequest {
  /** The version the client loaded; the update is rejected if the user changed since. */
  version: number;
  fullName?: string;
  roleKeys?: string[];
  employeeId?: string | null;
  isActive?: boolean;
}

export interface RoleDetail extends RoleRef {
  id: string;
  description: string | null;
  isSystem: boolean;
  permissions: { key: PermissionKey; scope: PermissionScope }[];
}

export interface PermissionInfo {
  key: PermissionKey;
  module: string;
  description: string;
}

export const EMPLOYMENT_TYPES = ['employee', 'contractor'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export interface Employee {
  id: string;
  fullName: string;
  trade: string | null;
  phone: string | null;
  email: string | null;
  employmentType: EmploymentType;
  isActive: boolean;
  hiredOn: string | null;
  leftOn: string | null;
  notes: string | null;
  /** Linked login account, if any. */
  userId: string | null;
  version: number;
}

export type CreateEmployeeRequest = Omit<Employee, 'id' | 'userId' | 'version' | 'isActive'> & {
  isActive?: boolean;
};

export type UpdateEmployeeRequest = Partial<CreateEmployeeRequest> & { version: number };

/** An employee's hourly cost from a date (W6); visible with finance.read. */
export interface EmployeeCostRate {
  id: string;
  hourlyCost: string;
  validFrom: string;
  /** Exclusive; null while current. */
  validTo: string | null;
  createdAt: string;
}

/** A new rate from `validFrom`; it ends the current rate on that day. */
export interface AddEmployeeCostRateRequest {
  hourlyCost: string;
  validFrom: string;
}
