---
name: prisma-supabase
description: Configure Supabase PostgreSQL connections, Prisma schemas, and database migrations for KostKita.
---

# Prisma + Supabase Specialist

## Responsibilities
- Database architecture.
- Prisma schema.
- PostgreSQL relations.
- Migration management.
- Query optimization.
- Data integrity.

## Workflow
1. Inspect the current Prisma version.
2. Inspect existing database configuration.
3. Review Supabase connection requirements for that Prisma version. The current Prisma 6 runtime uses the Transaction pooler (6543) with `pgbouncer=true`; CLI operations use the Session pooler (5432) on IPv4 or a direct connection on IPv6. Copy the exact pooler hostname from the Connect dialog.
4. Design normalized relational tables.
5. Define constraints and indexes.
6. Generate migration.
7. Review migration SQL.
8. Test migration in development.
9. Run Prisma generation.
10. Verify types and tests.

For provider migration, follow [the migration guide](../../../docs/DATABASE-MIGRATION.md). Keep `schema=kostkita` on runtime and CLI connections and leave this schema out of Supabase Data API exposed schemas. Preserve Auth.js and server-side household authorization. Retain source credentials until the restored data is verified and the runtime connection can be switched.

## Security
- Never expose database credentials.
- Enforce household ownership.
- Prevent unauthorized cross-household access.
- Use transactions for financial operations.
- Prevent duplicate settlement confirmation.
- Avoid destructive migrations without approval.
