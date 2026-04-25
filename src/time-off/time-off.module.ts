import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TimeOffRequest } from './time-off.entity';
import { EmployeeBalance } from '../balance/balance.entity';
import { TimeOffService } from './time-off.service';
import { TimeOffController } from './time-off.controller';
import { HcmModule } from '../hcm/hcm.module';
import { IdempotencyInterceptor } from '../common/interceptors/idempotency.interceptor';

@Module({
  imports: [
    TypeOrmModule.forFeature([TimeOffRequest, EmployeeBalance]),
    HcmModule,
  ],
  controllers: [TimeOffController],
  providers: [TimeOffService, IdempotencyInterceptor],
  exports: [TimeOffService],
})
export class TimeOffModule {}
