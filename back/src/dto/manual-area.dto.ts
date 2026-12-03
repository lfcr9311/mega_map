import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator'

export class ManualAreaInDto {
  @IsString() @MaxLength(200) nome!: string

  @IsArray() @ArrayMinSize(3) @ArrayMaxSize(20000) coords!: [number, number][]

  @IsOptional() @IsIn(['MANUAL', 'KML']) origem?: 'MANUAL' | 'KML'
}

export class ManualAreasCreateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ManualAreaInDto)
  areas!: ManualAreaInDto[]
}

export class ManualAreaAtivaDto {
  @IsBoolean() ativa!: boolean
}
