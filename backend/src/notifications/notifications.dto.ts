import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

const types = ["SLACK", "EMAIL", "WEBHOOK"] as const;
const events = ["incident.opened", "incident.reopened", "incident.resolved"] as const;
const severities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export class CreateChannelDto {
  @ApiProperty({ enum: types })
  @IsIn(types)
  type!: (typeof types)[number];

  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ description: "A Slack webhook address, a webhook address, or an email address." })
  @IsString()
  @MaxLength(2000)
  target!: string;

  @ApiPropertyOptional({ enum: events, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(events, { each: true })
  events?: (typeof events)[number][];

  @ApiPropertyOptional({ enum: severities })
  @IsOptional()
  @IsIn(severities)
  minSeverity?: (typeof severities)[number];
}

export class UpdateChannelDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ enum: events, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(events, { each: true })
  events?: (typeof events)[number][];

  @ApiPropertyOptional({ enum: severities, nullable: true })
  @IsOptional()
  @IsIn([...severities, null])
  minSeverity?: (typeof severities)[number] | null;
}
