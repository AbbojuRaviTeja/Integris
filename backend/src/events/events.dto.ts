import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  ValidateBy,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type { IncomingEvent, ResponseShape } from "@integris/event-contracts";
import { Environment } from "../generated/prisma/client";
import { isResponseShape, maxShapeBytes } from "../schemas/shape";

const supportedSchemaVersions = [1];

export class IngestEventDto implements IncomingEvent {
  @ApiPropertyOptional({ enum: supportedSchemaVersions, default: 1 })
  @IsOptional()
  @IsIn(supportedSchemaVersions)
  schemaVersion?: number;

  @ApiProperty({ maxLength: 160 })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  eventId!: string;

  @ApiProperty({ format: "uuid" })
  @IsUUID()
  integrationId!: string;

  @ApiProperty({ maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  operation!: string;

  @ApiPropertyOptional({ maxLength: 12 })
  @IsOptional()
  @IsString()
  @MaxLength(12)
  method?: string;

  @ApiPropertyOptional({ maxLength: 512 })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  endpoint?: string;

  @ApiPropertyOptional({ minimum: 100, maximum: 599 })
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  statusCode?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 600_000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600_000)
  latencyMs?: number;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  errorType?: string;

  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString()
  timestamp?: string;

  @ApiProperty({ enum: Environment })
  @IsEnum(Environment)
  environment!: Environment;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  traceId?: string;

  @ApiPropertyOptional({ maxLength: 32 })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  sdkVersion?: string;

  @ApiPropertyOptional({ maxLength: 32, example: "2024-06-20" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  apiVersion?: string;

  @ApiPropertyOptional({
    description: `Field names and types of a successful response, up to ${maxShapeBytes} bytes.`,
    example: { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  })
  @IsOptional()
  @ValidateBy({
    name: "isResponseShape",
    validator: {
      validate: isResponseShape,
      defaultMessage: () => "responseShape must contain only field names and types.",
    },
  })
  responseShape?: ResponseShape;
}

export class IngestEventsDto {
  @ApiProperty({ type: [IngestEventDto], minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => IngestEventDto)
  events!: IngestEventDto[];
}
