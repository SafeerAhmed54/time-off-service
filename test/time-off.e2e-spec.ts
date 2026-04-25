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
  setBalance,
} from './mock-hcm-server/server';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_BODY = {
  employeeId: 'emp1',
  locationId: 'loc1',
  leaveType: 'ANNUAL',
  startDate: '2026-05-01',
  endDate: '2026-05-01',
  daysRequested: 1,
};

async function seedBalance(
  repo: Repository<EmployeeBalance>,
  balance = 10,
  employeeId = 'emp1',
  locationId = 'loc1',
  leaveType = 'ANNUAL',
): Promise<EmployeeBalance> {
  const existing = await repo.findOne({ where: { employeeId, locationId, leaveType } });
  if (existing) {
    existing.balance = balance;
    return repo.save(existing);
  }
  const record = repo.create({ employeeId, locationId, leaveType, balance, lastSyncedAt: null });
  return repo.save(record);
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('Time-Off Request Lifecycle (e2e)', () => {
  let app: INestApplication;
  let mockServer: http.Server;
  let balanceRepo: Repository<EmployeeBalance>;
  let requestRepo: Repository<TimeOffRequest>;

  beforeAll(async () => {
    process.env.HCM_BASE_URL = 'http://localhost:4001';
    process.env.NODE_ENV = 'test';

    mockServer = await startMockHcmServer(4001);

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
    // Reset mock server state
    setScenario('accept');
    setBalance(10);

    // Clear DB tables between tests
    await requestRepo.query('DELETE FROM time_off_requests');
    await balanceRepo.query('DELETE FROM employee_balances');
  });

  // -------------------------------------------------------------------------
  // 12.1 — POST valid data + sufficient balance → 201, balance reduced
  // -------------------------------------------------------------------------
  it('12.1 POST valid body + sufficient balance → 201, balance reduced to 9', async () => {
    await seedBalance(balanceRepo, 10);

    const res = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(201);

    expect(res.body.data.id).toBeDefined();
    expect(res.body.statusCode).toBe(201);

    // Verify balance was deducted
    const balanceRes = await request(app.getHttpServer())
      .get('/balances/emp1')
      .expect(200);

    const balances: EmployeeBalance[] = balanceRes.body.data;
    const annual = balances.find((b) => b.leaveType === 'ANNUAL');
    expect(Number(annual?.balance)).toBe(9);
  });

  // -------------------------------------------------------------------------
  // 12.2 — POST insufficient balance → 422, balance unchanged
  // -------------------------------------------------------------------------
  it('12.2 POST insufficient balance → 422, balance unchanged', async () => {
    await seedBalance(balanceRepo, 0);

    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(422);

    const balanceRes = await request(app.getHttpServer())
      .get('/balances/emp1')
      .expect(200);

    const balances: EmployeeBalance[] = balanceRes.body.data;
    const annual = balances.find((b) => b.leaveType === 'ANNUAL');
    expect(Number(annual?.balance)).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 12.3 — POST HCM returns error → 422, balance unchanged
  // -------------------------------------------------------------------------
  it('12.3 POST HCM returns error → 422, balance unchanged', async () => {
    setScenario('reject');
    await seedBalance(balanceRepo, 10);

    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(422);

    const balanceRes = await request(app.getHttpServer())
      .get('/balances/emp1')
      .expect(200);

    const balances: EmployeeBalance[] = balanceRes.body.data;
    const annual = balances.find((b) => b.leaveType === 'ANNUAL');
    expect(Number(annual?.balance)).toBe(10);
  });

  // -------------------------------------------------------------------------
  // 12.4 — POST HCM times out → 202, hcmConfirmed=false
  // -------------------------------------------------------------------------
  it('12.4 POST HCM times out → 202, hcmConfirmed=false', async () => {
    setScenario('timeout');
    await seedBalance(balanceRepo, 10);

    const res = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(202);

    expect(res.body.data.hcmConfirmed).toBe(false);
    expect(res.body.statusCode).toBe(202);
  });

  // -------------------------------------------------------------------------
  // 12.5 — POST duplicate Idempotency-Key → 201 cached, no duplicate in DB
  // -------------------------------------------------------------------------
  it('12.5 POST duplicate Idempotency-Key → 201 cached, no duplicate in DB', async () => {
    await seedBalance(balanceRepo, 10);

    const key = 'test-key-123';

    // First request
    const first = await request(app.getHttpServer())
      .post('/time-off/requests')
      .set('idempotency-key', key)
      .send(VALID_BODY)
      .expect(201);

    expect(first.body.data.id).toBeDefined();

    // Second request with same key
    const second = await request(app.getHttpServer())
      .post('/time-off/requests')
      .set('idempotency-key', key)
      .send(VALID_BODY)
      .expect(201);

    expect(second.body.data.id).toBe(first.body.data.id);

    // Only one record in DB
    const listRes = await request(app.getHttpServer())
      .get('/time-off/requests?employeeId=emp1')
      .expect(200);

    expect(listRes.body.data).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // 12.6 — PATCH approve PENDING → 200, status APPROVED
  // -------------------------------------------------------------------------
  it('12.6 PATCH approve PENDING → 200, status APPROVED', async () => {
    await seedBalance(balanceRepo, 10);

    const createRes = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(201);

    const id: string = createRes.body.data.id;

    const approveRes = await request(app.getHttpServer())
      .patch(`/time-off/requests/${id}/approve`)
      .expect(200);

    expect(approveRes.body.data.status).toBe('APPROVED');
    expect(approveRes.body.statusCode).toBe(200);
  });

  // -------------------------------------------------------------------------
  // 12.7 — PATCH reject PENDING → 200, status REJECTED
  // -------------------------------------------------------------------------
  it('12.7 PATCH reject PENDING → 200, status REJECTED', async () => {
    await seedBalance(balanceRepo, 10);

    const createRes = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(201);

    const id: string = createRes.body.data.id;

    const rejectRes = await request(app.getHttpServer())
      .patch(`/time-off/requests/${id}/reject`)
      .expect(200);

    expect(rejectRes.body.data.status).toBe('REJECTED');
    expect(rejectRes.body.statusCode).toBe(200);
  });

  // -------------------------------------------------------------------------
  // 12.8 — DELETE PENDING → 200, status CANCELLED
  // -------------------------------------------------------------------------
  it('12.8 DELETE PENDING → 200, status CANCELLED', async () => {
    await seedBalance(balanceRepo, 10);

    const createRes = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(201);

    const id: string = createRes.body.data.id;

    const cancelRes = await request(app.getHttpServer())
      .delete(`/time-off/requests/${id}`)
      .expect(200);

    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.statusCode).toBe(200);
  });

  // -------------------------------------------------------------------------
  // 12.9 — DELETE APPROVED → 400
  // -------------------------------------------------------------------------
  it('12.9 DELETE APPROVED → 400', async () => {
    await seedBalance(balanceRepo, 10);

    const createRes = await request(app.getHttpServer())
      .post('/time-off/requests')
      .send(VALID_BODY)
      .expect(201);

    const id: string = createRes.body.data.id;

    // Approve first
    await request(app.getHttpServer())
      .patch(`/time-off/requests/${id}/approve`)
      .expect(200);

    // Now try to cancel — should be 400
    await request(app.getHttpServer())
      .delete(`/time-off/requests/${id}`)
      .expect(400);
  });

  // -------------------------------------------------------------------------
  // 12.10 — GET ?employeeId=emp1 → only that employee's requests
  // -------------------------------------------------------------------------
  it('12.10 GET ?employeeId=emp1 → only emp1 requests returned', async () => {
    // Seed balances for both employees
    await seedBalance(balanceRepo, 10, 'emp1', 'loc1', 'ANNUAL');
    await seedBalance(balanceRepo, 10, 'emp2', 'loc1', 'ANNUAL');

    // Create request for emp1
    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({ ...VALID_BODY, employeeId: 'emp1' })
      .expect(201);

    // Create request for emp2
    await request(app.getHttpServer())
      .post('/time-off/requests')
      .send({ ...VALID_BODY, employeeId: 'emp2' })
      .expect(201);

    // Query for emp1 only
    const listRes = await request(app.getHttpServer())
      .get('/time-off/requests?employeeId=emp1')
      .expect(200);

    const records: TimeOffRequest[] = listRes.body.data;
    expect(records.length).toBeGreaterThan(0);
    expect(records.every((r) => r.employeeId === 'emp1')).toBe(true);
  });
});
