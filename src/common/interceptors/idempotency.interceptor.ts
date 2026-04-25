import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Observable, of } from 'rxjs';
import { TimeOffRequest } from '../../time-off/time-off.entity';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    @InjectRepository(TimeOffRequest)
    private readonly timeOffRepo: Repository<TimeOffRequest>,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();

    if (request.method !== 'POST') {
      return next.handle();
    }

    const idempotencyKey: string | undefined =
      request.headers['idempotency-key'];

    if (!idempotencyKey) {
      return next.handle();
    }

    const existing = await this.timeOffRepo.findOne({
      where: { idempotencyKey },
    });

    if (existing) {
      const response = context.switchToHttp().getResponse();
      response.status(201);
      return of({
        data: existing,
        message: 'Time-off request created',
        statusCode: 201,
      });
    }

    return next.handle();
  }
}
