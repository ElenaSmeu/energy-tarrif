import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const present = (_: unknown, v: unknown): boolean => v !== undefined;

export class UpdateProgramDto {
  @ApiPropertyOptional()
  @ValidateIf(present)
  @IsString()
  @Length(1, 80)
  name?: string;

  @ApiPropertyOptional({ description: 'kWh per cycle' })
  @ValidateIf(present)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(100)
  energyKwh?: number;

  @ApiPropertyOptional({ description: 'Program length in minutes' })
  @ValidateIf(present)
  @IsInt()
  @Min(1)
  @Max(1440)
  durationMin?: number;
}
