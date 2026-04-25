import { Controller, Get, Post, Param, Body, HttpCode } from '@nestjs/common';
import { BalanceService } from './balance.service';
import { SyncRealtimeDto } from './dto/sync-realtime.dto';
import { SyncBatchDto } from './dto/sync-batch.dto';

@Controller('balances')
export class BalanceController {
  constructor(private readonly balanceService: BalanceService) {}

  @Get(':employeeId')
  async findByEmployee(@Param('employeeId') employeeId: string) {
    try {
      const data = await this.balanceService.findByEmployee(employeeId);
      return { data, message: 'Success', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Get(':employeeId/:locationId')
  async findByEmployeeAndLocation(
    @Param('employeeId') employeeId: string,
    @Param('locationId') locationId: string,
  ) {
    try {
      const data = await this.balanceService.findByEmployeeAndLocation(employeeId, locationId);
      return { data, message: 'Success', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Post('sync/realtime')
  @HttpCode(200)
  async syncRealtime(@Body() dto: SyncRealtimeDto) {
    try {
      const data = await this.balanceService.syncRealtime(dto);
      return { data, message: 'Balance synced successfully', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Post('sync/batch')
  @HttpCode(200)
  async syncBatch(@Body() dto: SyncBatchDto) {
    try {
      const data = await this.balanceService.syncBatch(dto);
      return { data, message: 'Batch sync completed', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }
}
