# Time-Off Management Microservice

A backend microservice for managing employee time-off requests and synchronizing leave balances with an external Human Capital Management (HCM) system.

Built as part of the **ExampleHR** platform using **NestJS**, **SQLite**, and **TypeORM** — developed entirely through agentic development practices.

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [API Reference](#api-reference)
- [Getting Started](#getting-started)
- [Running Tests](#running-tests)
- [HCM Integration](#hcm-integration)
- [Design Decisions](#design-decisions)
- [TRD](#trd)

---

## Overview

This service handles the full lifecycle of employee leave requests while keeping balances in sync with an external HCM system (e.g. Workday, SAP SuccessFactors).

**Key capabilities:**

- Employees can submit time-off requests and receive instant feedback
- Managers can approve or reject requests
- Balances are validated locally before any HCM call is made
- External balance changes (work anniversaries, year resets) are reconciled via batch sync or a nightly cron job
- Race conditions are handled via optimistic locking
- HCM failures trigger an async retry queue with exponential backoff

---

## Architecture

```
┌─────────────────────────────────────────────┐
│              ExampleHR Frontend              │
└────────────────────┬────────────────────────┘
                     │ REST
┌────────────────────▼────────────────────────┐
│         Time-Off Microservice (NestJS)       │
│                                              │
│  ┌─────────────┐     ┌────────────────────┐ │
│  │  time-off/  │     │     balance/       │ │
│  │ controller  │     │    controller      │ │
│  └──────┬──────┘     └────────┬───────────┘ │
│         │                     │             │
│  ┌──────▼──────────────────────▼──────────┐ │
│  │            Service Layer               │ │
│  │  (business logic, validation, locking) │ │
│  └──────────────────┬─────────────────────┘ │
│                     │                        │
│  ┌──────────────────▼─────────────────────┐ │
│  │         SQLite (TypeORM)               │ │
│  │  employee_balances | time_off_requests │ │
│  └────────────────────────────────────────┘ │
│                     │                        │
│  ┌──────────────────▼─────────────────────┐ │
│  │           HCM Adapter Service          │ │
│  │   (real-time API + retry queue)        │ │
│  └────────────────────────────────────────┘ │
└─────────────────────────────────────────────┘
                     │ REST
┌────────────────────▼────────────────────────┐
│         External HCM System (Workday/SAP)    │
└─────────────────────────────────────────────┘
```

---

## API Reference

### Time-Off Requests

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/time-off/requests` | Submit a new time-off request |
| `GET` | `/time-off/requests/:id` | Get a specific request |
| `GET` | `/time-off/requests?employeeId=&status=` | List requests with filters |
| `PATCH` | `/time-off/requests/:id/approve` | Approve a pending request |
| `PATCH` | `/time-off/requests/:id/reject` | Reject a pending request |
| `DELETE` | `/time-off/requests/:id` | Cancel a pending request |

### Balances

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/balances/:employeeId` | Get all balances for an employee |
| `GET` | `/balances/:employeeId/:locationId` | Get balance for a specific location |
| `POST` | `/balances/sync/realtime` | Sync one employee/location from HCM |
| `POST` | `/balances/sync/batch` | Receive full balance batch from HCM |

### Example: Submit a Request

```http
POST /time-off/requests
Content-Type: application/json
Idempotency-Key: unique-key-123

{
  "employeeId": "emp_001",
  "locationId": "loc_pk",
  "leaveType": "annual",
  "startDate": "2026-05-01",
  "endDate": "2026-05-03"
}
```

**Success response (201):**
```json
{
  "statusCode": 201,
  "message": "Time-off request created successfully",
  "data": {
    "id": "uuid-here",
    "status": "PENDING",
    "daysRequested": 3,
    "hcmConfirmed": true
  }
}
```

**Insufficient balance (422):**
```json
{
  "statusCode": 422,
  "error": "Insufficient balance",
  "message": "Employee has 1.5 days available but requested 3"
}
```

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm

### Install & Run

```bash
# Clone the repo
git clone https://github.com/YOUR_USERNAME/time-off-service.git
cd time-off-service

# Install dependencies
npm install

# Set up environment
cp .env.example .env
# Edit .env and set HCM_BASE_URL if needed (default: http://localhost:4000)

# Start the service
npm run start:dev
```

The service runs on **http://localhost:3000**.

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Service port |
| `HCM_BASE_URL` | `http://localhost:4000` | External HCM API base URL |
| `HCM_TIMEOUT_MS` | `5000` | HCM call timeout in milliseconds |
| `DB_PATH` | `time-off.sqlite` | SQLite database file path |

---

## Running Tests

```bash
# Unit + integration tests
npm run test

# E2E tests (starts mock HCM server automatically)
npm run test:e2e

# Coverage report
npm run test:cov
```

### Test Coverage Areas

| Test File | What It Tests |
|-----------|---------------|
| `time-off.e2e.spec.ts` | Full request lifecycle, HCM failures, idempotency |
| `balance.e2e.spec.ts` | Batch sync, real-time sync, balance queries |
| `concurrency.spec.ts` | Race conditions, optimistic locking under parallel load |

### Mock HCM Server

Tests run against a local Express mock server (`test/mock-hcm-server/server.ts`) that simulates the real HCM API including:

- Normal balance responses
- Insufficient balance errors (`employeeId: "INSUFFICIENT_EMP"`)
- Invalid dimension errors (`employeeId: "INVALID_EMP"`)
- Timeout simulation (`employeeId: "TIMEOUT_EMP"`)

---

## HCM Integration

### Real-Time Sync

Each time-off request triggers a direct HCM API call to confirm and deduct the balance. If the HCM is unreachable, the request is saved locally with `hcmConfirmed: false` and placed in a retry queue.

### Retry Queue

A background job runs every 5 minutes and retries all unconfirmed requests. After 3 failed attempts, the request is flagged as `PENDING_MANUAL_REVIEW` for HR intervention.

### Batch Sync

HCM can push the full corpus of employee balances via `POST /balances/sync/batch`. The service upserts all valid records and returns a summary of any failures:

```json
{
  "total": 150,
  "succeeded": 148,
  "failed": 2,
  "errors": [{ "record": {...}, "reason": "employeeId missing" }]
}
```

### Nightly Reconciliation

A scheduled cron job runs daily at 2:00 AM and reconciles all local balances against the HCM to catch any discrepancies from external updates.

---

## Design Decisions

### Optimistic Locking

Each balance row has a `version` field. Concurrent requests check-and-increment this version atomically. If two requests attempt to deduct from the same balance simultaneously, only one succeeds — the other receives a `409 Conflict` and can retry.

### Defensive Validation

The service validates the balance locally before calling HCM. This means even if HCM's own validation is unreliable or unavailable, the service never over-commits a balance.

### Idempotency

All write endpoints accept an `Idempotency-Key` header. Re-submitting the same key returns the original response without creating duplicates — safe for client-side retries.

### SQLite in Development

SQLite is used for simplicity and zero-config setup. The TypeORM abstraction means switching to PostgreSQL in production requires only a config change.

---

## TRD

The full Technical Requirements Document is included in this repository:

📄 [`TimeOff_Microservice_TRD.docx`](./TimeOff_Microservice_TRD.docx)

It covers: system architecture, data models, API design, sync strategy, concurrency handling, error scenarios, alternatives considered, and the complete test plan.

---

## Project Structure

```
time-off-service/
├── src/
│   ├── app.module.ts
│   ├── main.ts
│   ├── balance/
│   │   ├── balance.module.ts
│   │   ├── balance.controller.ts
│   │   ├── balance.service.ts
│   │   ├── balance.entity.ts
│   │   └── dto/
│   ├── time-off/
│   │   ├── time-off.module.ts
│   │   ├── time-off.controller.ts
│   │   ├── time-off.service.ts
│   │   ├── time-off.entity.ts
│   │   └── dto/
│   ├── hcm/
│   │   ├── hcm.module.ts
│   │   └── hcm.service.ts
│   └── common/
│       ├── filters/
│       └── interceptors/
├── test/
│   ├── mock-hcm-server/
│   ├── time-off.e2e.spec.ts
│   ├── balance.e2e.spec.ts
│   └── concurrency.spec.ts
├── TimeOff_Microservice_TRD.docx
├── .env.example
├── package.json
└── README.md
```
