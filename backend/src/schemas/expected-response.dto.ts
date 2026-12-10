import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsDefined, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class ExpectedResponseDto {
  @ApiProperty({ description: "The operation, exactly as your application reports it." })
  @IsString()
  @Matches(/\S/, { message: "operation must not be blank" })
  @MaxLength(128)
  operation!: string;

  @ApiPropertyOptional({ description: "The endpoint, if your application reports one." })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  endpoint?: string;

  @ApiProperty({
    description: "An example of a good JSON response. Only field names and types are kept.",
  })
  @IsDefined()
  example!: unknown;
}
