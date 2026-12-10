import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsEnum, IsIn, IsOptional } from "class-validator";
import { Environment } from "../generated/prisma/client";
import { ranges, type Range } from "./ranges";

export class AnalyticsQueryDto {
  @ApiPropertyOptional({ enum: Environment, default: Environment.PRODUCTION })
  @IsOptional()
  @IsEnum(Environment)
  environment?: Environment;

  @ApiPropertyOptional({ enum: Object.keys(ranges), default: "24h" })
  @IsOptional()
  @IsIn(Object.keys(ranges))
  range?: Range;
}
