import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class RegisterDto {
  @ApiProperty({ example: "Sam Example" })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ example: "sam@example.com" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

export class LoginDto {
  @ApiProperty({ example: "sam@example.com" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ description: "Authenticator or recovery code, if two-step is on." })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;
}

export class TwoFactorSetupDto {
  @ApiProperty()
  @IsString()
  @MaxLength(128)
  password!: string;
}

export class TwoFactorEnableDto {
  @ApiProperty({ example: "123456" })
  @IsString()
  @MaxLength(32)
  code!: string;
}

export class TwoFactorDisableDto extends TwoFactorSetupDto {
  @ApiProperty({ example: "123456" })
  @IsString()
  @MaxLength(32)
  code!: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  refreshToken!: string;
}
