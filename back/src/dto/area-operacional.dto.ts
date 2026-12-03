import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator'

export class AreaOperacionalInDto {
  @IsString() @MaxLength(200) nome!: string

  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(20000) coords!: [number, number][]

  @IsOptional() @IsString() @MaxLength(2000) observacao?: string
}

export class AreasOperacionaisCreateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AreaOperacionalInDto)
  areas!: AreaOperacionalInDto[]
}
