import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as http from 'http';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { EmployeeBalance } from '../src/balance/balance.entity';
import { TimeOffRequest } from '../src/time-off/time-off.entity';
import {
  startMockHcmServer,
  stopMockHcmServer,
  setScenario,
} from './mock-hcm-server/server';

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('Concurrency (e2e)', () => {
  let app: INestApplication;
  let mockServer: http.Server;
  let balanceRepo: Repository<EmployeeBalance>;
  let requestRepo: Repository<TimeOffRequest>;

  beforeAll(async () => {
    process.env.HCM_BASE_URL = 'http://localhost:4003';
    process.env.NODE_ENV = 'test';

    mockServer = await startMockHcmServer(4003);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    balanceRepo = moduleFixture.get<Repository<EmployeeBalance>>(
      getRepositoryToken(EmployeeBalance),
    );
    requestRepo = moduleFixture.get<Repository<TimeOffRequest>>(
      getRepositoryToken(TimeOffRequest),
    );
  });

  afterAll(async () => {
    await app.close();
    await stopMockHcmServer(mockServer);
  });

  beforeEach(async () => {
    setScenario('accept');
    await requestRepo.query('DELETE FROM time_off_requests');
    await balanceRepo.query('DELETE FROM employee_balances');
  });

  // -------------------------------------------------------------------------
  // 14 — Two simultaneous requests, balance = 1 → exactly one 201, one 4xx
  // Validates: Requirement 1.6
  // -------------------------------------------------------------------------
  it('14 two concurrent requests with balance=1 → exactly one 201 and one 409/422', async () => {
    // Seed balance sufficient for exactly ONE request
    const record = balanceRepo.create({
      employeeId: 'emp1',
      locationId: 'loc1',
      leaveType: 'ANNUAL',
      balance: 1,
      lastSyncedAt: null,
    });
    await balanceRepo.save(record);

    const body = {
      employeeId: 'emp1',
      locationId: 'loc1',
      leaveType: 'ANNUAL',
      startDate: '2026-05-01',
      endDate: '2026-05-01',
      daysRequested: 1,
    };

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer()).post('/time-off/requests').send(body),
      request(app.getHttpServer()).post('/time-off/requests').send(body),
    ]);

    const statuses = [res1.status, res2.status].sort();

    // Exactly one success
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);

    // Exactly one conflict or unprocessable
    expect(statuses.filter((s) => s === 409 || s === 422)).toHaveLength(1);
  });
});
