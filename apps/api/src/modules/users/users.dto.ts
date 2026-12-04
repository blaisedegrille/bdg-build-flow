import type { CreateUserRequest, UpdateUserRequest } from '@buildflow/contracts';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateUserDto implements CreateUserRequest {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  fullName!: string;

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  roleKeys!: string[];

  @IsOptional()
  @IsUUID()
  employeeId?: string | null;
}

export class UpdateUserDto implements UpdateUserRequest {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  fullName?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  roleKeys?: string[];

  @IsOptional()
  @IsUUID()
  employeeId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
