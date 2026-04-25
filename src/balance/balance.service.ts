import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { EmployeeBalance } from './balance.entity';
import { HcmService } from '../hcm/hcm.service';
import { HcmUnavailableException } from '../hcm/exceptions/hcm-unavailable.exception';
import { SyncRealtimeDto } from './dto/sync-realtime.dto';
import { SyncBatchDto, SyncBatchItemDto } from './dto/sync-batch.dto';

@Injectable()
export class BalanceService {
  constructor(
    @InjectRepository(EmployeeBalance)
    private readonly balanceRepository: Repository<EmployeeBalance>,
    private readonly hcmService: HcmService,
  ) {}

  async findByEmployee(employeeId: string): Promise<EmployeeBalance[]> {
    return this.balanceRepository.find({ where: { employeeId } });
  }

  async findByEmployeeAndLocation(
    employeeId: string,
    locationId: string,
  ): Promise<EmployeeBalance[]> {
    return this.balanceRepository.find({ where: { employeeId, locationId } });
  }

  async syncRealtime(dto: SyncRealtimeDto): Promise<EmployeeBalance> {
    let hcmData: any;
    try {
      hcmData = await this.hcmService.getBalance(dto.employeeId, dto.locationId, dto.leaveType);
    } catch (err) {
      if (err instanceof HcmUnavailableException) {
        throw new ServiceUnavailableException('HCM service is unavailable');
      }
      throw err;
    }

    const existing = await this.balanceRepository.findOne({
      where: { employeeId: dto.employeeId, locationId: dto.locationId, leaveType: dto.leaveType },
    });

    const record = existing ?? this.balanceRepository.create({
      employeeId: dto.employeeId,
      locationId: dto.locationId,
      leaveType: dto.leaveType,
    });

    record.balance = hcmData.balance ?? hcmData;
    record.lastSyncedAt = new Date();

    return this.balanceRepository.save(record);
  }

  async syncBatch(
    dto: SyncBatchDto,
  ): Promise<{ upserted: number; errors: Array<{ record: any; errors: string[] }> }> {
    let upserted = 0;
    const errors: Array<{ record: any; errors: string[] }> = [];

    for (const rawRecord of dto.records) {
      const item = plainToInstance(SyncBatchItemDto, rawRecord);
      const validationErrors = await validate(item);

      if (validationErrors.length > 0) {
        errors.push({
          record: rawRecord,
          errors: validationErrors.flatMap((e) => Object.values(e.constraints ?? {})),
        });
        continue;
      }

      const existing = await this.balanceRepository.findOne({
        where: {
          employeeId: item.employeeId,
          locationId: item.locationId,
          leaveType: item.leaveType,
        },
      });

      const record = existing ?? this.balanceRepository.create({
        employeeId: item.employeeId,
        locationId: item.locationId,
        leaveType: item.leaveType,
      });

      record.balance = item.balance;
      record.lastSyncedAt = new Date();

      await this.balanceRepository.save(record);
      upserted++;
    }

    return { upserted, errors };
  }
}
