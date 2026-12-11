import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  Validate,
  ValidateIf,
} from 'class-validator';
import { MultipleOf15 } from './multiple-of-15.js';
import { TIME_RE } from './create-appliance.dto.js';

const present = (_: unknown, v: unknown): boolean => v !== undefined;

// ValidateIf (not IsOptional) so an explicit null is rejected.
export class UpdateApplianceDto {
  @ApiPropertyOptional()
  @ValidateIf(present)
  @IsString()
  @Length(1, 80)
  name?: string;

  @ApiPropertyOptional()
  @ValidateIf(present)
  @IsInt()
  @Min(15)
  @Max(1440)
  @Validate(MultipleOf15)
  durationMin?: number;

  @ApiPropertyOptional()
  @ValidateIf(present)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.1)
  @Max(50)
  powerKw?: number;

  @ApiPropertyOptional()
  @ValidateIf(present)
  @Matches(TIME_RE, { message: 'earliestStart must be a time in HH:mm format' })
  earliestStart?: string;

  @ApiPropertyOptional()
  @ValidateIf(present)
  @Matches(TIME_RE, { message: 'latestEnd must be a time in HH:mm format' })
  latestEnd?: string;

  @ApiPropertyOptional({
    description: 'Runs per week, for the monthly cost estimate',
  })
  @ValidateIf(present)
  @IsInt()
  @Min(1)
  @Max(21)
  cyclesPerWeek?: number;
}
