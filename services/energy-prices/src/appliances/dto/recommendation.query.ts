import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches, Validate } from 'class-validator';
import { ValidatorConstraint } from 'class-validator';
import type { ValidatorConstraintInterface } from 'class-validator';
import { DateTime } from 'luxon';

@ValidatorConstraint({ name: 'realDate' })
class RealDate implements ValidatorConstraintInterface {
  validate(v: unknown): boolean {
    return (
      typeof v === 'string' && DateTime.fromISO(v, { zone: 'utc' }).isValid
    );
  }
  defaultMessage(): string {
    return 'date must be a real calendar date';
  }
}

export class RecommendationQuery {
  @ApiPropertyOptional({
    example: '2026-12-02',
    description: 'Defaults to today (Europe/Vienna)',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  @Validate(RealDate)
  date?: string;
}
