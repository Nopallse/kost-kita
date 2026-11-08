# KostKita Business Rules

## Financial Concepts
1. **Transaction**: What was purchased.
2. **Allocation**: Who is responsible.
3. **Payment**: Who actually paid.
4. **Settlement**: Reimbursement between members.

---

## Example Scenario
### Transaction:
- **Rice**: Rp100.000, Shared A/B equally.
- **Shampoo**: Rp40.000, Personal A.
- **Snack**: Rp30.000, Personal B.
- **Total Transaction**: Rp170.000.

**Payment:**
- A pays Rp170.000.
- B pays Rp0.

**Responsibility:**
- A: Rice (Rp50.000) + Shampoo (Rp40.000) = Rp90.000.
- B: Rice (Rp50.000) + Snack (Rp30.000) = Rp80.000.
- Sum Responsibility = Rp170.000.

**Net Calculation:**
- A: Total Paid (Rp170.000) - Total Responsibility (Rp90.000) = **+Rp80.000** (Receivable).
- B: Total Paid (Rp0) - Total Responsibility (Rp80.000) = **-Rp80.000** (Payable).

**Reconciliation:**
- Net A (+Rp80.000) + Net B (-Rp80.000) = **Rp0**.
- **Result:** B owes A Rp80.000.

---

## Rounding Rules
Equal split remainder must be distributed deterministically.

**Example:**
Rp100.000 divided by three participants:
- Base integer division: `floor(100.000 / 3) = 33.333`.
- Remainder: `100.000 - (33.333 * 3) = 1`.
- Remainder distribution (ordered deterministically by participant ID/index):
  - Member A: Rp33.334.
  - Member B: Rp33.333.
  - Member C: Rp33.333.
- Total allocations: Rp33.334 + Rp33.333 + Rp33.333 = Rp100.000 (Exact match).

---

## Settlement Rules
- Only `CONFIRMED` settlements affect balances.
- `PENDING` and `REJECTED` settlements have zero effect on ledger balances.
- Partial payments reduce outstanding debt proportionally.
- Settlement confirmation must be idempotent (cannot be confirmed twice).
- All financial operations must be auditable (no hard deletes of historical transactions; void operations generate reverse projections).

### Terminal Settlement Decisions
- Only `PENDING` settlements may transition to `CONFIRMED` or `REJECTED`.
- Repeating the same authorized decision succeeds without creating another audit event.
- A confirmed settlement cannot be rejected; a rejected settlement cannot be confirmed. Record a new request or an explicit adjustment instead.
- The status update includes `householdId` and the expected `PENDING` status in its database predicate. Concurrent decisions can produce only one winning update and audit event.
- Recipient/Admin authorization applies to repeated decisions as well as the initial decision.

## Household Authorization
- Role and activation changes must validate both the actor and the target within the same household.
- At least one active Admin must remain. Membership administration uses serializable transactions with bounded retries on serialization conflicts.
- An inactive member cannot restore their own membership using an invite code; an active Admin must reactivate them.
- Transaction payers, item allocation members, and the creator must be active members of the transaction household. Categories must belong to that household too.
- Transaction reference checks run inside the same Prisma transaction as the financial writes and audit event.
- Edits may retain inactive members already referenced by the historical transaction; a newly added allocation/payer must be active. The actor must be the original creator or an active Admin.

## Consistent Reads and Retry Protection
- Balance reports, transaction previews, transaction lists/counts, and monthly reports use PostgreSQL `RepeatableRead` snapshots.
- A create/edit request key is scoped by household, actor and operation. Its fingerprint must match on retries.
- Request reservation, financial writes, revision and audit are one database transaction. Failure rolls back the reservation too, allowing a safe retry.
- Concurrent requests with the same key return the same entity, with one financial mutation and one audit event.

## Transaction Revisions
- Every newly created transaction starts at version 1 and has an immutable revision containing title, date, category/receipt references, notes, itemization, allocations and payments.
- An edit includes the expected current version. The database update matches that version and increments it atomically; stale edits are rejected.
- The previous projection is archived before replacing item/payment rows. Legacy transactions are backfilled with their original revision during the first edit.
- Editing or voiding requires the original creator or an active household Admin.
- Voiding preserves both the previous financial revision and a terminal voided revision; repeated void requests do not create extra audit entries.
- Users inspect server-calculated payments, responsibilities and balances before/after a proposed edit. A changed form invalidates its previous preview.

## Departed Member Settlement
- Inactive members remain in household balance calculations with their name, membership ID and historical payments/allocations.
- Inactive users do not regain general household access. An active Admin may record a real transfer on their behalf; the audit identifies that Admin and the actual payer separately.
- An active member may repay a former member. The recipient or an active Admin must confirm the transfer, including transfers involving former members.
- Admin-assisted settlement does not reactivate membership. Zero balance marks the former member financially settled.

## Receipt Review and Reporting
- AI responses are validated against an application schema. Fractional money or inconsistent quantity/price/subtotal is rejected instead of rounded.
- The printed receipt total and the sum of extracted items are retained separately. A nonzero difference requires correction or an explicit explanation before saving; that explanation is audited.
- Household-scoped attachments are immutable, private PNG/JPG/WEBP/PDF files up to 2 MB.
- Monthly reports use inclusive local month start and exclusive next-month start in Asia/Jakarta. Only confirmed transactions count as expense; settlement transfers are not new expense.

## Integer IDR Input
- Prices, custom allocations, payments, and settlements accept nonnegative safe integer numbers or strings of decimal digits. Settlements must be at least Rp1.
- Fractional, nonfinite, negative, blank, and unsafe values are rejected before mutation. Monetary values are never rounded silently.
- A transaction total must fit within `Number.MAX_SAFE_INTEGER`, matching the current form's input range; canonical multiplication, sums, splits, and balances use `BigInt`.
- Currency formatting keeps `BigInt` precision. Chart series may convert amounts to numbers for visualization only.

## Active Household Context
- The selected household is stored in an HTTP-only, SameSite=Lax cookie.
- The cookie is only a preference: every request resolves it against the authenticated user's active memberships.
- Missing, stale, or unauthorized selections fall back to the earliest active membership, ordered by join date and membership ID.
- Dashboard, transactions, balances, settlements, reports, household management, and CSV export use the same context.
- Creating or joining a household selects it. Switching households returns the user to the dashboard and refreshes the layout.

## Credentials Login
- Existing accounts require a stored password hash and a successful bcrypt comparison.
- An account without a password hash cannot authenticate through the Credentials provider.
