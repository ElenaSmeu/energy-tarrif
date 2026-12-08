import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  Validate,
} from 'class-validator';
import { MultipleOf15 } from './multiple-of-15.js';

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MSG = 'must be a time in HH:mm format';

export class CreateApplianceDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiProperty({ minimum: 15, maximum: 1440, multipleOf: 15 })
  @IsInt()
  @Min(15)
  @Max(1440)
  @Validate(MultipleOf15)
  durationMin!: number;

  @ApiProperty({ minimum: 0.1, maximum: 50 })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.1)
  @Max(50)
  powerKw!: number;

  @ApiProperty({ example: '22:00' })
  @Matches(TIME_RE, { message: `earliestStart ${TIME_MSG}` })
  earliestStart!: string;

  @ApiProperty({ example: '06:00' })
  @Matches(TIME_RE, { message: `latestEnd ${TIME_MSG}` })
  latestEnd!: string;
}
