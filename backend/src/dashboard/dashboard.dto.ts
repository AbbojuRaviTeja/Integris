import { Environment } from "../generated/prisma/client";
import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsEnum, IsIn, IsOptional } from "class-validator";

export class DashboardQueryDto {
  @ApiPropertyOptional({ enum: Environment, default: Environment.PRODUCTION })
  @IsOptional()
  @IsEnum(Environment)
  environment?: Environment;

  @ApiPropertyOptional({ enum: ["24h", "7d", "30d"], default: "24h" })
  @IsOptional()
  @IsIn(["24h", "7d", "30d"])
  range?: "24h" | "7d" | "30d";
}
