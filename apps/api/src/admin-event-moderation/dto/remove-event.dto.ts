import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export const MAX_EVENT_REMOVAL_REASON_LENGTH = 1000;

export class RemoveEventDto {
  @ApiProperty({
    minLength: 1,
    maxLength: MAX_EVENT_REMOVAL_REASON_LENGTH,
    example: 'This event listing violates Younity requirements.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, MAX_EVENT_REMOVAL_REASON_LENGTH)
  reason!: string;
}
