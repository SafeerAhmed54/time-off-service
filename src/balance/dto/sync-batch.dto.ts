import { IsString, IsNotEmpty, IsNumber, Min, IsArray } from 'class-validator';

export class SyncBatchItemDto {
  @IsString()
  @IsNotEmpty()
  employeeId: string;

  @IsString()
  @IsNotEmpty()
  locationId: string;

  @IsString()
  @IsNotEmpty()
  leaveType: string;

  @IsNumber()
  @Min(0)
  balance: number;
}

export class SyncBatchDto {
  @IsArray()
  records: any[];
}
