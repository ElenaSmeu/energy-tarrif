import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import type { AlertDirection } from '@energy/shared-types';

export const ALERT_DIRECTIONS: AlertDirection[] = ['BELOW', 'ABOVE'];

export class CreateAlertDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiProperty({ enum: ALERT_DIRECTIONS })
  @IsIn(ALERT_DIRECTIONS)
  direction!: AlertDirection;

  @ApiProperty({
    description: 'ct/kWh incl. VAT',
    minimum: -100,
    maximum: 1000,
  })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(-100)
  @Max(1000)
  thresholdCt!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
