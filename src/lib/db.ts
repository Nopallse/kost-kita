import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaDatabaseUrl: string | undefined;
};

const databaseUrl = process.env.DATABASE_URL;
const previousClient = globalForPrisma.prisma;

export const prisma =
  (globalForPrisma.prismaDatabaseUrl === databaseUrl
    ? previousClient
    : undefined) ??
  new PrismaClient({
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
    log:
      process.env.NODE_ENV === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaDatabaseUrl = databaseUrl;

  // Environment reloads must replace the client tied to the old connection.
  if (previousClient && previousClient !== prisma) {
    void previousClient.$disconnect().catch(() => {
      console.warn("Prisma could not close the previous development connection.");
    });
  }
}

