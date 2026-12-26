import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsUUID,
  ArrayMaxSize,
  ArrayMinSize,
  IsEmail,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { OrganizationRole } from "../generated/prisma/client";

const memberRoles = [
  OrganizationRole.ADMIN,
  OrganizationRole.DEVELOPER,
  OrganizationRole.VIEWER,
] as const;

export class UpdateOrganizationDto {
  @ApiProperty({ minLength: 2, maxLength: 60 })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ minLength: 2, maxLength: 48 })
  @IsString()
  @MinLength(2)
  @MaxLength(48)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  slug!: string;
}

export class UpdateProfileDto {
  @ApiProperty({ minLength: 2, maxLength: 80 })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ maxLength: 254 })
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class CreateInvitationDto {
  @ApiProperty({ maxLength: 254 })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ enum: memberRoles })
  @IsIn(memberRoles)
  role!: (typeof memberRoles)[number];
}

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: memberRoles })
  @IsIn(memberRoles)
  role!: (typeof memberRoles)[number];
}

export class AcceptInvitationDto {
  @ApiProperty({ minLength: 40, maxLength: 128 })
  @IsString()
  @MinLength(40)
  @MaxLength(128)
  @Matches(/^invite_[A-Za-z0-9_-]+$/)
  token!: string;
}

const allowedApiScopes = ["events:write", "integrations:read"] as const;

export class CreateApiKeyDto {
  @ApiProperty({ minLength: 2, maxLength: 50 })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name!: string;

  @ApiProperty({ enum: allowedApiScopes, isArray: true, minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @IsIn(allowedApiScopes, { each: true })
  scopes!: (typeof allowedApiScopes)[number][];

  @ApiPropertyOptional({ enum: [30, 90], description: "Omit for a key without an expiration." })
  @IsOptional()
  @IsIn([30, 90])
  expiresInDays?: 30 | 90;
}

export const apiKeyScopes = allowedApiScopes;

export class DeleteOrganizationDto {
  @ApiProperty({ description: "Your password." })
  @IsString()
  @MaxLength(128)
  password!: string;

  @ApiProperty({ description: "The workspace name, typed exactly, to confirm." })
  @IsString()
  @MaxLength(120)
  confirmName!: string;
}

export class TransferOwnershipDto {
  @ApiProperty({ description: "The member who becomes the owner." })
  @IsUUID()
  userId!: string;

  @ApiProperty({ description: "Your password." })
  @IsString()
  @MaxLength(128)
  password!: string;
}
