import { IsString, MaxLength, MinLength } from 'class-validator'

export class NotamCommentInDto {
  @IsString() @MinLength(1) @MaxLength(40) numero_notam!: string
  @IsString() @MinLength(1) @MaxLength(80) autor!: string
  @IsString() @MinLength(1) @MaxLength(2000) texto!: string
}
