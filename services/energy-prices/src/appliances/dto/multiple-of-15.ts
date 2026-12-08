import type { ValidatorConstraintInterface } from 'class-validator';
import { ValidatorConstraint } from 'class-validator';

@ValidatorConstraint({ name: 'multipleOf15' })
export class MultipleOf15 implements ValidatorConstraintInterface {
  validate(v: unknown): boolean {
    return typeof v === 'number' && v % 15 === 0;
  }
  defaultMessage(): string {
    return 'durationMin must be a multiple of 15';
  }
}
