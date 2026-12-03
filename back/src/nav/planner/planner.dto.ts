import { Type } from 'class-transformer'
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, ValidateNested,
} from 'class-validator'
import type { AirwayLevel } from '../graph/nav-graph'

const MAX_AVOID_FIRS = 30

export class PointRefDto {
  @IsOptional() @IsInt() id?: number | null
  @IsOptional() @IsString() ident?: string | null
  @IsOptional() @IsNumber() lat?: number | null
  @IsOptional() @IsNumber() lon?: number | null
}

export class EditedCoreDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PointRefDto) path!: PointRefDto[]

  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(2) @IsInt({ each: true }) fallback!: [number, number]
}

const MAX_AVOID_NOTAMS = 5000

export class ViaDto {
  @IsNumber() lat!: number
  @IsNumber() lon!: number
}

export class RouteDto {
  @IsOptional() @IsString() source?: string
  @IsString() origin!: string
  @IsString() destination!: string
  @IsOptional() @IsString() runway_dep?: string | null
  @IsOptional() @IsString() runway_arr?: string | null
  @IsOptional() @IsString() sid?: string | null
  @IsOptional() @IsString() star?: string | null
  @IsOptional() @IsBoolean() avoid_notams?: boolean
  @IsOptional() @IsArray() @IsIn(['NOTAM', 'MANUAL'], { each: true }) avoid_kinds?: ('NOTAM' | 'MANUAL')[]
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_AVOID_FIRS) @IsString({ each: true }) avoid_firs?: string[]
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_AVOID_NOTAMS) @IsString({ each: true }) avoid_notam_ids?: string[]
  @IsOptional() @IsIn(['H', 'L']) level?: AirwayLevel | null
  @IsOptional() @ValidateNested() @Type(() => EditedCoreDto) edited?: EditedCoreDto | null
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ViaDto) via?: ViaDto[]
}

export class AnnotateDto {
  @IsOptional() @IsString() source?: string
  @IsArray() @ValidateNested({ each: true }) @Type(() => PointRefDto) points!: PointRefDto[]
  @IsOptional() @IsIn(['H', 'L']) level?: AirwayLevel | null
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_AVOID_FIRS) @IsString({ each: true }) avoid_firs?: string[]
}
