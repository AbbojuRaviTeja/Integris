import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { Environment } from "../generated/prisma/client";
import { integrationProviderNames } from "./providers";

const endpointMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export class CreateIntegrationDto {
  @ApiProperty({ minLength: 2, maxLength: 60 })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ enum: integrationProviderNames })
  @IsIn(integrationProviderNames)
  provider!: string;

  @ApiPropertyOptional({ enum: Environment })
  @IsOptional()
  @IsEnum(Environment)
  environment?: Environment;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  monitoringEnabled?: boolean;
}

export class UpdateIntegrationDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ enum: integrationProviderNames })
  @IsOptional()
  @IsIn(integrationProviderNames)
  provider?: string;

  @ApiPropertyOptional({ enum: Environment })
  @IsOptional()
  @IsEnum(Environment)
  environment?: Environment;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  monitoringEnabled?: boolean;
}

export class IntegrationListQueryDto {
  @ApiPropertyOptional({ enum: Environment })
  @IsOptional()
  @IsEnum(Environment)
  environment?: Environment;
}

export class IntegrationEndpointDto {
  @ApiProperty({ enum: endpointMethods })
  @IsIn(endpointMethods)
  method!: (typeof endpointMethods)[number];

  @ApiProperty({ example: "/v1/customers" })
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  @Matches(/^\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/, {
    message: "Path must be a relative URL path and cannot traverse parent directories.",
  })
  path!: string;

  @ApiPropertyOptional({ minimum: 100, maximum: 599, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateIntegrationEndpointDto {
  @ApiPropertyOptional({ enum: endpointMethods })
  @IsOptional()
  @IsIn(endpointMethods)
  method?: (typeof endpointMethods)[number];

  @ApiPropertyOptional({ example: "/v1/customers" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(180)
  @Matches(/^\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/)
  path?: string;

  @ApiPropertyOptional({ minimum: 100, maximum: 599, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
