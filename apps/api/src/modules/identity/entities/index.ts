import { EmployeeEntity } from './employee.entity.js';
import {
  PermissionEntity,
  RoleEntity,
  RolePermissionEntity,
  UserRoleEntity,
} from './role.entity.js';
import { PasswordTokenEntity, UserSessionEntity } from './session.entity.js';
import { UserEntity } from './user.entity.js';

export * from './employee.entity.js';
export * from './role.entity.js';
export * from './session.entity.js';
export * from './user.entity.js';

export const IDENTITY_ENTITIES = [
  EmployeeEntity,
  UserEntity,
  RoleEntity,
  PermissionEntity,
  RolePermissionEntity,
  UserRoleEntity,
  UserSessionEntity,
  PasswordTokenEntity,
];
