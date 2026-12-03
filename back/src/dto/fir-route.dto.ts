import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator'

export class FirRouteDto {
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(20000) coords!: [number, number][]

  @IsOptional() @Matches(/^([01]\d|2[0-3])[0-5]\d$/) horario_decolagem?: string
  @IsOptional() @IsNumber() @Min(50) @Max(1200) velocidade_media_kt?: number
}
