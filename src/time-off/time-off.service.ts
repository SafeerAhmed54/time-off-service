import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OptimisticLockVersionMismatchError } from 'typeorm';
import { TimeOffRequest, RequestStatus } from './time-off.entity';
import { EmployeeBalance } from '../balance/balance.entity';
import { HcmService } from '../hcm/hcm.service';
import { HcmUnavailableException } from '../hcm/exceptions/hcm-unavailable.exception';
import { CreateRequestDto } from './dto/create-request.dto';

@Injectable()
export class TimeOffService {
  constructor(
    @InjectRepository(TimeOffRequest)
    private readonly requestRepository: Repository<TimeOffRequest>,
    @InjectRepository(EmployeeBalance)
    private readonly balanceRepository: Repository<EmployeeBalance>,
    private readonly hcmService: HcmService,
  ) {}

  async createRequest(
    dto: CreateRequestDto,
    idempotencyKey?: string,
  ): Promise<{ request: TimeOffRequest; pending: boolean }> {
    // 1. Check local balance
    const balance = await this.balanceRepository.findOne({
      where: {
        employeeId: dto.employeeId,
        locationId: dto.locationId,
        leaveType: dto.leaveType,
      },
    });

    if (!balance || Number(balance.balance) < dto.daysRequested) {
      throw new UnprocessableEntityException('Insufficient balance');
    }

    // 2. Acquire optimistic lock — deduct balance
    balance.balance = Number(balance.balance) - dto.daysRequested;
    try {
      await this.balanceRepository.save(balance);
    } catch (err) {
      if (err instanceof OptimisticLockVersionMismatchError) {
        throw new ConflictException('Concurrent modification detected');
      }
      throw err;
    }

    // Build the request record
    const request = this.requestRepository.create({
      employeeId: dto.employeeId,
      locationId: dto.locationId,
      leaveType: dto.leaveType,
      startDate: dto.startDate,
      endDate: dto.endDate,
      daysRequested: dto.daysRequested,
      status: RequestStatus.PENDING,
      hcmConfirmed: false,
      idempotencyKey: idempotencyKey ?? null,
    });

    // 3. Call HCM
    try {
      await this.hcmService.submitRequest({
        employeeId: dto.employeeId,
        locationId: dto.locationId,
        leaveType: dto.leaveType,
        startDate: dto.startDate,
        endDate: dto.endDate,
        daysRequested: dto.daysRequested,
      });

      // 4. HCM accepted
      request.hcmConfirmed = true;
      const saved = await this.requestRepository.save(request);
      return { request: saved, pending: false };
    } catch (err) {
      if (err instanceof HcmUnavailableException) {
        // 6. HCM unavailable — keep balance deducted as reservation
        request.hcmConfirmed = false;
        const saved = await this.requestRepository.save(request);
        return { request: saved, pending: true };
      }

      // 5. HCM rejected — rollback balance
      balance.balance = Number(balance.balance) + dto.daysRequested;
      await this.balanceRepository.save(balance);

      request.status = RequestStatus.REJECTED;
      await this.requestRepository.save(request);

      throw new UnprocessableEntityException(err.message);
    }
  }

  async findById(id: string): Promise<TimeOffRequest> {
    const request = await this.requestRepository.findOne({ where: { id } });
    if (!request) {
      throw new NotFoundException('Time-off request not found');
    }
    return request;
  }

  async findAll(filters: { employeeId?: string; status?: string }): Promise<TimeOffRequest[]> {
    const where: Record<string, any> = {};
    if (filters.employeeId) where.employeeId = filters.employeeId;
    if (filters.status) where.status = filters.status;
    return this.requestRepository.find({ where });
  }

  async approve(id: string): Promise<TimeOffRequest> {
    const request = await this.findById(id);
    if (request.status !== RequestStatus.PENDING) {
      throw new BadRequestException('Request is not in PENDING status');
    }
    request.status = RequestStatus.APPROVED;
    return this.requestRepository.save(request);
  }

  async reject(id: string): Promise<TimeOffRequest> {
    const request = await this.findById(id);
    if (request.status !== RequestStatus.PENDING) {
      throw new BadRequestException('Request is not in PENDING status');
    }
    request.status = RequestStatus.REJECTED;
    return this.requestRepository.save(request);
  }

  async cancel(id: string): Promise<TimeOffRequest> {
    const request = await this.findById(id);
    if (request.status !== RequestStatus.PENDING) {
      throw new BadRequestException('Cannot cancel a request that is not PENDING');
    }
    request.status = RequestStatus.CANCELLED;
    return this.requestRepository.save(request);
  }

  @Cron('*/5 * * * *')
  async processRetryQueue(): Promise<void> {
    const pending = await this.requestRepository.find({
      where: { hcmConfirmed: false, status: RequestStatus.PENDING },
    });

    for (const request of pending) {
      try {
        await this.hcmService.submitRequest({
          employeeId: request.employeeId,
          locationId: request.locationId,
          leaveType: request.leaveType,
          startDate: request.startDate,
          endDate: request.endDate,
          daysRequested: request.daysRequested,
        });
        request.hcmConfirmed = true;
        await this.requestRepository.save(request);
      } catch {
        request.retryCount += 1;
        if (request.retryCount >= 3) {
          request.status = RequestStatus.PENDING_MANUAL_REVIEW;
        }
        await this.requestRepository.save(request);
      }
    }
  }
}
