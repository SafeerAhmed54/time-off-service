import { IsOptional, IsEnum } from 'class-validator';
import { RequestStatus } from '../time-off.entity';

export class UpdateRequestDto {
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus;
}
