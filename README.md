# User Payout Management System

A Low-Level Design + working implementation of a payout engine for affiliate
sales: **advance payouts (10%)**, **admin reconciliation**, **final payout
calculation**, **24-hour withdrawal cooldown**, and **failed-payout
recovery**.

Runtime: **Node.js + Express**, storage: **SQLite** (`better-sqlite3`).

```
npm install
npm run seed     # optional: loads the assignment's example data
npm start         # http://localhost:3000
npm test          # 9 automated tests, incl. the assignment's own example
```

---

## 1. Problem Recap

1. Every sale starts as `pending`.
2. An **advance payout job** pays the user 10% of a pending sale's earning —
   exactly once per sale, ever (must be safe to run repeatedly).
3. An admin later **reconciles** each sale to `approved` or `rejected`.
   - Approved → user gets `earning - advance_paid`.
   - Rejected → the advance already paid is clawed back (`-advance_paid`).
4. A user can withdraw **at most once every 24 hours**.
5. If a withdrawal later **fails / is cancelled / is rejected**, the amount
   must be credited back and the user must be able to withdraw it again.

---

## 2. High-Level Architecture

```
┌────────────┐      ┌──────────────┐      ┌───────────────────┐
│  HTTP API  │─────▶│   Services   │─────▶│  Ledger (single    │
│ (routes/*) │      │ (business    │      │  source of truth   │
│            │      │  logic)      │      │  for money moves)  │
└────────────┘      └──────────────┘      └─────────┬──────────┘
                                                       │
                                                       ▼
                                              ┌────────────────┐
                                              │  SQLite (WAL)  │
                                              └────────────────┘
```

Layering: **routes** (HTTP only, no business logic) → **services** (all
business rules, each wrapped in a DB transaction) → **Ledger model** (the
*only* code allowed to mutate `users.wallet_balance`) → **SQLite**.

---

## 3. Database Schema

All money is stored as **integer paise** (1 INR = 100 paise) to avoid
floating-point rounding bugs — a classic and important LLD decision for any
payments system.

```
users
├── id (PK)
├── name
├── email (UNIQUE)
├── wallet_balance   -- INTEGER paise, withdrawable balance, CAN go negative
└── created_at

brands
├── id (PK)
└── name (UNIQUE)

sales
├── id (PK)
├── user_id (FK -> users)
├── brand_id (FK -> brands)
├── earning                 -- paise
├── status                  -- pending | approved | rejected
├── advance_status          -- none | paid
├── advance_amount          -- paise, 0 until paid
├── reconciliation_status   -- pending | done
├── final_payout            -- paise, signed, NULL until reconciled
├── created_at
└── reconciled_at
INDEXES: (user_id), (status), (advance_status)

advance_payouts                          -- one immutable record per advance paid
├── id (PK)
├── sale_id (FK -> sales)  UNIQUE        -- <-- idempotency guarantee at storage level
├── user_id (FK -> users)
├── amount
└── created_at

withdrawals
├── id (PK)
├── user_id (FK -> users)
├── amount
├── status         -- initiated | success | failed | cancelled | rejected
├── created_at
└── updated_at
INDEX: (user_id, created_at)             -- for the 24h cooldown lookup

ledger_entries                            -- append-only audit trail, ALL money movement
├── id (PK)
├── user_id (FK -> users)
├── type            -- ADVANCE_CREDIT | FINAL_ADJUSTMENT | WITHDRAWAL_DEBIT | WITHDRAWAL_REVERSAL_CREDIT
├── amount           -- SIGNED paise (+credit / -debit)
├── reference_type   -- 'sale' | 'withdrawal'
├── reference_id
├── balance_after
└── created_at
INDEX: (user_id, created_at)
```

**Relationships**
- `users 1───N sales`, `users 1───N withdrawals`, `users 1───N ledger_entries`
- `sales 1───1 advance_payouts` (a sale is advance-paid at most once)
- `brands 1───N sales`

**Why a ledger table at all**, when `sales.final_payout` and
`advance_payouts` already capture the numbers? Because `wallet_balance` is
touched by *four different events* (advance, reconciliation, withdrawal
debit, withdrawal reversal) and a support/finance team will always eventually
ask "why does this user have ₹X?". `ledger_entries` is the append-only,
single audit trail that answers that, and it also lets us **self-verify**
correctness: `SUM(ledger_entries.amount) == users.wallet_balance` must always
hold (see `tests/payout.test.js`, "Ledger history reconstructs wallet
balance exactly").

---

## 4. Class Design (mirrors the actual file layout)

```
src/
├── db.js                        Schema + connection (SQLite/WAL)
├── models/
│   └── Ledger.js                record(userId, signedAmount, type, refType, refId)
│                                 getBalance(userId), history(userId)
├── services/
│   ├── userService.js           createUser, getUser, getWallet, getLedger
│   ├── brandService.js          createBrand, listBrands
│   ├── saleService.js           createSale, getSale, listSalesForUser
│   ├── advancePayoutService.js  run(userId?)             <- Question 1, rule 1
│   ├── reconciliationService.js reconcile(saleId, status) <- Question 1, rule 2
│   └── withdrawalService.js     requestWithdrawal, resolveWithdrawal <- Q1 rule 3 & Q2
├── routes/                      thin HTTP adapters over the services above
├── app.js                       Express app + manual DI wiring + error handler
└── server.js                    process entrypoint
```

Each service:
- Takes the shared `db` instance in its constructor (simple manual
  dependency injection — easy to unit test with an isolated in-memory/tmp
  SQLite file, see `tests/payout.test.js`).
- Wraps every state-changing operation in `db.transaction(...)`
  (better-sqlite3 transactions are synchronous and atomic).
- Throws a typed `HttpError(status, message)` for expected failures, which
  `app.js`'s central error handler converts into the right HTTP status code.

---

## 5. API Reference

All amounts in request/response JSON are in **rupees** (decimal); the system
converts to/from paise internally.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/users` | Create a user `{name, email}` |
| GET | `/api/users/:userId` | Get user |
| GET | `/api/users/:userId/wallet` | Current withdrawable balance |
| GET | `/api/users/:userId/ledger` | Full audit trail |
| GET | `/api/users/:userId/sales` | All sales for user |
| GET | `/api/users/:userId/withdrawals` | Withdrawal history |
| POST | `/api/brands` | Create a brand `{name}` |
| GET | `/api/brands` | List brands |
| POST | `/api/sales` | Create a sale `{userId, brandId, earning}` → starts `pending` |
| GET | `/api/sales/:saleId` | Get a sale |
| **POST** | **`/api/jobs/advance-payout`** | **Run the advance-payout job**, optional body `{userId}` to scope it. Safe to call repeatedly / put on a cron — fully idempotent. |
| **POST** | **`/api/admin/sales/:saleId/reconcile`** | Admin reconciles a sale, body `{status: "approved"\|"rejected"}` |
| **POST** | **`/api/users/:userId/withdrawals`** | Request a withdrawal `{amount}` — enforces 24h cooldown + balance check |
| **POST** | **`/api/withdrawals/:withdrawalId/callback`** | Payment-gateway webhook, body `{status: "success"\|"failed"\|"cancelled"\|"rejected"}` — implements failed-payout recovery |

### Example: the assignment's own scenario end-to-end

```bash
# 1. brand + user
curl -X POST localhost:3000/api/brands -d '{"name":"brand_1"}' -H 'Content-Type: application/json'
curl -X POST localhost:3000/api/users  -d '{"name":"John Doe","email":"john@x.com"}' -H 'Content-Type: application/json'

# 2. three ₹40 pending sales for that user/brand
curl -X POST localhost:3000/api/sales -d '{"userId":"<uid>","brandId":"<bid>","earning":40}' -H 'Content-Type: application/json'
# (repeat 3x)

# 3. advance payout job -> wallet becomes ₹12 (3 x ₹4)
curl -X POST localhost:3000/api/jobs/advance-payout -d '{}' -H 'Content-Type: application/json'

# 4. reconcile: 1 rejected, 2 approved
curl -X POST localhost:3000/api/admin/sales/<s1>/reconcile -d '{"status":"rejected"}' -H 'Content-Type: application/json'
curl -X POST localhost:3000/api/admin/sales/<s2>/reconcile -d '{"status":"approved"}' -H 'Content-Type: application/json'
curl -X POST localhost:3000/api/admin/sales/<s3>/reconcile -d '{"status":"approved"}' -H 'Content-Type: application/json'

# 5. wallet -> ₹80  ( = ₹12 advance already paid  -₹4 (reject)  +₹36 (approve)  +₹36 (approve) )
curl localhost:3000/api/users/<uid>/wallet
```

This matches the assignment's worked example: the doc's "-4 + 36 + 36 = 68"
is the sum of the three **reconciliation adjustments**; the user's actual
final wallet balance is that ₹68 **plus** the ₹12 advance they already
received = **₹80** total money received for ₹120 of pending earnings (which
is correct: ₹40 was rejected and refunds nothing beyond the clawback, and
₹80 was approved and paid in full).

---

## 6. Edge Cases & Failure Scenarios Handled

| # | Scenario | Handling |
|---|---|---|
| 1 | Advance-payout job runs twice / concurrently for the same sale | `advance_status` conditional `UPDATE ... WHERE advance_status='none'` inside a transaction + `UNIQUE(sale_id)` on `advance_payouts` → only the first writer succeeds, the rest are no-ops. Covered by test "Advance payout is never paid twice". |
| 2 | Sale reconciled twice (duplicate admin click / retried request) | Conditional `UPDATE ... WHERE reconciliation_status='pending'` → second call gets `409 Conflict`, no double credit/debit. |
| 3 | Sale reconciled **before** the advance job ever ran | `advance_amount` is `0`, so approved → full `earning` credited, rejected → `0` clawback (nothing to take back). Handled gracefully, no special-casing needed because the formula is generic. |
| 4 | Withdrawal requested with insufficient balance | `400` before any DB mutation. |
| 5 | Second withdrawal within 24h | `429` with a human-readable "try again in N minutes", computed from the last `initiated`/`success` withdrawal's timestamp. |
| 6 | Withdrawal fails/cancelled/rejected after being initiated | Amount is credited back via `WITHDRAWAL_REVERSAL_CREDIT`, and — because a failed withdrawal is no longer in the "blocking" status set — **the user can immediately request a new withdrawal** without waiting out the original 24h window (see Design Decisions below). |
| 7 | Webhook/callback for the same withdrawal delivered twice (at-least-once delivery is normal for webhooks) | Conditional `UPDATE ... WHERE status='initiated'` → second delivery gets `409`, amount is not credited twice. |
| 8 | Rejected sale where advance > nothing to reject (edge amounts, rounding) | Advance = `round(earning * 0.10)`, always ≤ earning for positive earnings, so a clawback can never exceed what was actually paid. |
| 9 | Wallet going negative | Allowed by design (see below) — represents a debt the user owes back if a sale is rejected after the advance was already spent/withdrawn. Withdrawals are blocked while balance is insufficient, so the user simply cannot withdraw further until future approvals bring the balance positive again. |
| 10 | Race between two withdrawal requests for the same user | Each request runs inside a DB transaction; SQLite serializes writers, so the second transaction sees the first one's committed cooldown/balance state — no double-withdrawal is possible even under concurrent requests. |
| 11 | Duplicate user creation (same email) | `409 Conflict`, `email` has a `UNIQUE` constraint as a second line of defense. |
| 12 | Sale/user/brand not found | `404` with a clear message from every endpoint that references an ID. |

---

## 7. Key Design Decisions & Trade-offs

- **Integer paise instead of floats/decimals.** Avoids the classic
  `0.1 + 0.2 !== 0.3` class of bugs in a money system. Trade-off: every
  amount needs an explicit rupee↔paise conversion at the API boundary
  (`src/utils/money.js`), which is a small, contained cost.

- **SQLite (better-sqlite3) over Postgres/Mongo for this assignment.**
  Synchronous API makes transactional money operations trivial to reason
  about (no async interleaving inside a "transaction"), and it needs zero
  external infra to run/grade. The schema is plain SQL and the DB access is
  fully isolated behind services, so swapping to Postgres in production is a
  `db.js`-only change.

- **Idempotency via conditional UPDATE ("compare-and-swap"), not
  distributed locks.** `UPDATE ... WHERE status = 'expected_status'` combined
  with checking `changes === 0` is a lightweight, DB-native way to guarantee
  "exactly once" semantics for both the advance-payout job and reconciliation,
  without needing Redis locks or a job-queue framework. It works because
  SQLite (and any relational DB) serializes writes to the same row.

- **An append-only ledger, separate from the mutable `wallet_balance`
  column.** `wallet_balance` is a fast, denormalized read; `ledger_entries`
  is the audit trail and the thing support/finance would actually query. The
  trade-off is that every service must remember to write both in the same
  transaction — enforced here by funnelling **all** balance mutations
  through `Ledger.record()`, so there's exactly one place in the codebase
  that is allowed to do this.

- **Wallet balance is allowed to go negative.** Alternative designs could
  block a sale from being rejected if the user already withdrew the advance,
  but the business rules explicitly say a clawback happens regardless.
  Allowing negative balance keeps the accounting honest (the user owes
  money) rather than silently absorbing the loss or blocking reconciliation.
  A production system would likely add a "recovery" flow (e.g. deduct from
  future payouts, or flag the account) — noted as a natural extension, not
  implemented here since it's outside the stated business rules.

- **Failed/cancelled/rejected withdrawals reset the 24h cooldown.** The
  brief says a recovered withdrawal amount must be immediately
  re-withdrawable ("allow the user to initiate another withdrawal for that
  amount"). Interpreting the 24h rule as still blocking in this case would
  contradict that requirement, so only `initiated`/`success` withdrawals
  count against the cooldown window.

- **Reconciliation only accepts sales in `pending` reconciliation +
  `pending` sale status.** This prevents an admin from "re-reconciling" an
  already-approved/rejected sale, which would silently double the payout
  math. If a genuine correction is needed, that's a deliberate reversal flow
  (out of scope here) rather than a repeat call to the same endpoint.

- **Manual dependency injection instead of a DI framework.** Given the
  scope of the assignment, passing `db` into each service's constructor is
  simpler and easier to follow than a framework, while still keeping
  services independently unit-testable (see how `tests/payout.test.js`
  spins up isolated services against a throwaway SQLite file per test).

---

## 8. Testing

`npm test` runs `tests/payout.test.js` (Node's built-in test runner, no
extra dependency) — 9 tests, including:

1. The assignment's own worked example (3×₹40 sales → ₹80 final wallet
   balance, ₹68 net adjustment) — byte-for-byte matching the doc.
2. Advance-payout idempotency under repeated job runs.
3. Reconciliation idempotency (double-reconcile is rejected).
4. Reconciliation happening *before* an advance was ever paid.
5. 24-hour withdrawal cooldown enforcement.
6. Insufficient-balance withdrawal rejection.
7. Failed-payout recovery + immediate retry.
8. Idempotent webhook delivery (double resolve is rejected).
9. Ledger integrity (`SUM(ledger) == wallet_balance`).

```
$ npm test
...
# tests 9
# pass 9
# fail 0
```

## 9. Project Structure

```
payout-system/
├── package.json
├── README.md
├── .gitignore
├── scripts/
│   └── seed.js
├── src/
│   ├── db.js
│   ├── app.js
│   ├── server.js
│   ├── models/Ledger.js
│   ├── services/{userService,brandService,saleService,advancePayoutService,reconciliationService,withdrawalService}.js
│   ├── routes/{users,brands,sales,admin,jobs,withdrawals}.js
│   └── utils/money.js
└── tests/
    └── payout.test.js
```
