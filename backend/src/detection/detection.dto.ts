import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { allowedWindowMinutes } from "./rules";

export class ErrorRateRuleDto {
  @ApiProperty({ minimum: 1, maximum: 100 })
  @IsNumber()
  @Min(1)
  @Max(100)
  percent!: number;

  @ApiProperty({ enum: allowedWindowMinutes })
  @IsIn(allowedWindowMinutes)
  windowMinutes!: number;

  @ApiProperty({ minimum: 1, description: "Fewer calls than this are not judged." })
  @IsInt()
  @Min(1)
  @Max(100_000)
  minCalls!: number;
}

export class LatencyRuleDto {
  @ApiProperty({ enum: [95, 99] })
  @IsIn([95, 99])
  percentile!: 95 | 99;

  @ApiProperty({ minimum: 1, maximum: 600_000 })
  @IsInt()
  @Min(1)
  @Max(600_000)
  thresholdMs!: number;

  @ApiProperty({ enum: allowedWindowMinutes })
  @IsIn(allowedWindowMinutes)
  windowMinutes!: number;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(100_000)
  minCalls!: number;
}

export class AnomalyRuleDto {
  @ApiProperty({ enum: [1, 5, 15, 60] })
  @IsIn(allowedWindowMinutes)
  periodMinutes!: number;

  @ApiProperty({ minimum: 1, maximum: 10, example: 3 })
  @IsNumber()
  @Min(1)
  @Max(10)
  sensitivity!: number;

  @ApiProperty({ minimum: 3, maximum: 48, example: 12 })
  @IsInt()
  @Min(3)
  @Max(48)
  minPeriods!: number;

  @ApiProperty({ minimum: 1, example: 10 })
  @IsInt()
  @Min(1)
  @Max(100_000)
  minCalls!: number;
}

export class OperationRulesDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 600_000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600_000)
  slowCallMs?: number;

  @ApiPropertyOptional({ type: [Number], example: [404] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsInt({ each: true })
  @Min(400, { each: true })
  @Max(599, { each: true })
  ignoredStatusCodes?: number[];

  @ApiPropertyOptional({ type: ErrorRateRuleDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ErrorRateRuleDto)
  errorRate?: ErrorRateRuleDto | null;

  @ApiPropertyOptional({ type: LatencyRuleDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => LatencyRuleDto)
  latency?: LatencyRuleDto | null;
}

export class NamedOperationRulesDto extends OperationRulesDto {
  @ApiProperty({ maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  operation!: string;
}

export class DetectionSettingsDto extends OperationRulesDto {
  @ApiPropertyOptional({ enum: ["low", "normal", "critical"] })
  @IsOptional()
  @IsIn(["low", "normal", "critical"])
  importance?: "low" | "normal" | "critical";

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, example: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  recoverySuccesses?: number;

  @ApiPropertyOptional({ enum: allowedWindowMinutes })
  @IsOptional()
  @IsIn(allowedWindowMinutes)
  windowMinutes?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  failuresToOpen?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  schemaLearningSamples?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  schemaConfirmationSamples?: number;

  @ApiPropertyOptional({ type: AnomalyRuleDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => AnomalyRuleDto)
  anomaly?: AnomalyRuleDto | null;

  @ApiPropertyOptional({ type: [NamedOperationRulesDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NamedOperationRulesDto)
  operations?: NamedOperationRulesDto[];
}
