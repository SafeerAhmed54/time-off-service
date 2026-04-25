import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as http from 'http';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { EmployeeBalance } from '../src/balance/balance.entity';
import {
  startMockHcmServer,
  stopMockHcmServer,
  setScenario,
  setBalance,
} from './mock-hcm-server/server';

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('Balance Sync (e2e)', () => {
  let app: INestApplication;
  let mockServer: http.Server;
  let balanceRepo: Repository<EmployeeBalance>;

  beforeAll(async () => {
    process.env.HCM_BASE_URL = 'http://localhost:4002';
    process.env.NODE_ENV = 'test';

    mockServer = await startMockHcmServer(4002);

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
  });

  afterAll(async () => {
    await app.close();
    await stopMockHcmServer(mockServer);
  });

  beforeEach(async () => {
    setScenario('accept');
    setBalance(10);
    await balanceRepo.query('DELETE FROM employee_balances');
  });

  // -------------------------------------------------------------------------
  // 13.1 — POST /balances/sync/batch with valid records → all upserted
  // -------------------------------------------------------------------------
  it('13.1 POST /balances/sync/batch valid records → upserted=2, errors=[]', async () => {
    const res = await request(app.getHttpServer())
      .post('/balances/sync/batch')
      .send({
        records: [
          { employeeId: 'emp1', locationId: 'loc1', leaveType: 'ANNUAL', balance: 15 },
          { employeeId: 'emp2', locationId: 'loc1', leaveType: 'SICK', balance: 5 },
        ],
      })
      .expect(200);

    expect(res.body.data.upserted).toBe(2);
    expect(res.body.data.errors).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // 13.2 — POST /balances/sync/batch mixed valid/invalid → valid processed, invalid in errors[]
  // -------------------------------------------------------------------------
  it('13.2 POST /balances/sync/batch mixed records → upserted=1, errors.length=1', async () => {
    const res = await request(app.getHttpServer())
      .post('/balances/sync/batch')
      .send({
        records: [
          { employeeId: 'emp1', locationId: 'loc1', leaveType: 'ANNUAL', balance: 10 },
          { employeeId: '', locationId: 'loc1', leaveType: 'ANNUAL', balance: 5 },
        ],
      })
      .expect(200);

    expect(res.body.data.upserted).toBe(1);
    expect(res.body.data.errors).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // 13.3 — POST /balances/sync/realtime → fetches from HCM, updates local record
  // -------------------------------------------------------------------------
  it('13.3 POST /balances/sync/realtime → balance=10, lastSyncedAt set', async () => {
    const res = await request(app.getHttpServer())
      .post('/balances/sync/realtime')
      .send({ employeeId: 'emp1', locationId: 'loc1', leaveType: 'ANNUAL' })
      .expect(200);

    expect(Number(res.body.data.balance)).toBe(10);
    expect(res.body.data.lastSyncedAt).toBeTruthy();
  });

  // -------------------------------------------------------------------------
  // 13.4 — GET /balances/:employeeId → all balances for employee
  // -------------------------------------------------------------------------
  it('13.4 GET /balances/emp1 → returns 2 records all belonging to emp1', async () => {
    // Seed two balance records for emp1 via batch sync
    await request(app.getHttpServer())
      .post('/balances/sync/batch')
      .send({
        records: [
          { employeeId: 'emp1', locationId: 'loc1', leaveType: 'ANNUAL', balance: 10 },
          { employeeId: 'emp1', locationId: 'loc1', leaveType: 'SICK', balance: 5 },
        ],
      })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get('/balances/emp1')
      .expect(200);

    expect(res.body.data).toHaveLength(2);
    expect(res.body.data.every((b: EmployeeBalance) => b.employeeId === 'emp1')).toBe(true);
  });
});
