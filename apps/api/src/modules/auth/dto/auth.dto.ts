import type {
  ChangePasswordRequest,
  LoginRequest,
  ResetPasswordRequest,
} from '@buildflow/contracts';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto implements LoginRequest {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  password!: string;
}

export class ChangePasswordDto implements ChangePasswordRequest {
  @IsString()
  @MaxLength(1024)
  currentPassword!: string;

  /** Policy (length, common passwords) is checked by the service with field-level errors. */
  @IsString()
  @MaxLength(1024)
  newPassword!: string;
}

export class ResetPasswordDto implements ResetPasswordRequest {
  @IsString()
  @MaxLength(200)
  token!: string;

  @IsString()
  @MaxLength(1024)
  newPassword!: string;
}
