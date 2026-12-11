import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class ImportManualDto {
  @ApiProperty({
    description: 'Blob URL (blob mode) or local: key (local mode)',
  })
  @IsString()
  @Length(1, 2048)
  fileKey: string;

  @ApiProperty()
  @IsString()
  @Length(1, 200)
  filename: string;
}
