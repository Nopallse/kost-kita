import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userFindFirst: vi.fn(),
  membershipFindMany: vi.fn(),
  transactionFindMany: vi.fn(),
  saveTransaction: vi.fn(),
  voidTransaction: vi.fn(),
  getHouseholdBalanceSummary: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
      findFirst: mocks.userFindFirst,
    },
    householdMember: {
      findMany: mocks.membershipFindMany,
    },
    transaction: {
      findMany: mocks.transactionFindMany,
    },
  },
}));

vi.mock("@/lib/transaction-service", () => ({
  saveTransaction: mocks.saveTransaction,
  voidTransaction: mocks.voidTransaction,
}));

vi.mock("@/lib/balance-service", () => ({
  getHouseholdBalanceSummary: mocks.getHouseholdBalanceSummary,
}));

import { DELETE, GET, POST } from "@/app/mcp/route";

const TEST_API_KEY = "test-mcp-secret-key-1234567890";

const activeMembers = [
  {
    id: "m-1",
    userId: "u-1",
    nickname: "Andi",
    role: "ADMIN" as const,
    isActive: true,
    user: { name: "Andi Pratama", email: "andi@kostkita.test" },
  },
  {
    id: "m-2",
    userId: "u-2",
    nickname: "Budi",
    role: "MEMBER" as const,
    isActive: true,
    user: { name: "Budi Santoso", email: "budi@kostkita.test" },
  },
  {
    id: "m-3",
    userId: "u-3",
    nickname: null,
    role: "MEMBER" as const,
    isActive: true,
    user: { name: "Citra", email: "citra@kostkita.test" },
  },
];

function mcpRequest(body: unknown, apiKey?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (apiKey !== undefined) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return new Request("http://localhost:3000/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.resetAllMocks();
  process.env.MCP_API_KEY = TEST_API_KEY;
  process.env.MCP_USER_EMAIL = "andi@kostkita.test";
  delete process.env.MCP_USER_ID;
  delete process.env.MCP_HOUSEHOLD_ID;

  mocks.userFindFirst.mockResolvedValue({
    id: "u-1",
    name: "Andi Pratama",
    email: "andi@kostkita.test",
  });

  // First call: resolveMcpContext (user memberships); subsequent calls: listActiveMembers
  mocks.membershipFindMany.mockImplementation(async (args?: { where?: { userId?: string } }) => {
    if (args?.where?.userId) {
      return [
        {
          id: "m-1",
          householdId: "h-1",
          userId: "u-1",
          role: "ADMIN",
          nickname: "Andi",
          isActive: true,
          household: { id: "h-1", name: "Kost Melati", currency: "IDR" },
        },
      ];
    }
    return activeMembers;
  });

  mocks.saveTransaction.mockResolvedValue("tx-new-1");
  mocks.voidTransaction.mockResolvedValue({
    id: "tx-1",
    title: "Galon & Gas",
    totalAmount: 50000n,
    alreadyVoided: false,
  });
  mocks.transactionFindMany.mockResolvedValue([]);
  mocks.getHouseholdBalanceSummary.mockResolvedValue({
    report: {
      householdId: "h-1",
      positions: new Map(),
      totalHouseholdExpense: 100000n,
      totalPaid: 100000n,
      totalResponsibility: 100000n,
      isReconciled: true,
      discrepancy: 0n,
    },
    enrichedPositions: [
      {
        memberId: "m-1",
        name: "Andi",
        email: "andi@kostkita.test",
        role: "ADMIN",
        isCurrentUser: true,
        isActive: true,
        totalPaid: 100000n,
        totalResponsibility: 33334n,
        settlementsSent: 0n,
        settlementsReceived: 0n,
        netBalance: 66666n,
      },
      {
        memberId: "m-2",
        name: "Budi",
        email: "budi@kostkita.test",
        role: "MEMBER",
        isCurrentUser: false,
        isActive: true,
        totalPaid: 0n,
        totalResponsibility: 33333n,
        settlementsSent: 0n,
        settlementsReceived: 0n,
        netBalance: -33333n,
      },
      {
        memberId: "m-3",
        name: "Citra",
        email: "citra@kostkita.test",
        role: "MEMBER",
        isCurrentUser: false,
        isActive: true,
        totalPaid: 0n,
        totalResponsibility: 33333n,
        settlementsSent: 0n,
        settlementsReceived: 0n,
        netBalance: -33333n,
      },
    ],
    simplifiedDebts: [
      {
        fromMemberId: "m-2",
        toMemberId: "m-1",
        amount: 33333n,
        fromMemberName: "Budi",
        toMemberName: "Andi",
        isCurrentUserDebtor: false,
        isCurrentUserCreditor: true,
      },
      {
        fromMemberId: "m-3",
        toMemberId: "m-1",
        amount: 33333n,
        fromMemberName: "Citra",
        toMemberName: "Andi",
        isCurrentUserDebtor: false,
        isCurrentUserCreditor: true,
      },
    ],
    splitTotals: { shared: 100000n, personal: 0n, custom: 0n },
  });
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("MCP Remote Server Auth & Transport", () => {
  it("rejects requests without Authorization header with 401", async () => {
    const res = await POST(mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
  });

  it("rejects requests with wrong API key with 401", async () => {
    const res = await POST(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "wrong-key")
    );
    expect(res.status).toBe(401);
  });

  it("rejects requests with 401 when MCP_API_KEY is unset", async () => {
    delete process.env.MCP_API_KEY;
    const res = await POST(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, TEST_API_KEY)
    );
    expect(res.status).toBe(401);
  });

  it("returns 405 on GET and DELETE when authenticated", async () => {
    const getRes = await GET(
      new Request("http://localhost:3000/mcp", {
        method: "GET",
        headers: { Authorization: `Bearer ${TEST_API_KEY}` },
      })
    );
    expect(getRes.status).toBe(405);

    const delRes = await DELETE(
      new Request("http://localhost:3000/mcp", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${TEST_API_KEY}` },
      })
    );
    expect(delRes.status).toBe(405);
  });

  it("lists all 5 KostKita MCP tools via tools/list", async () => {
    const res = await POST(
      mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, TEST_API_KEY)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const toolNames = body.result.tools.map((t: { name: string }) => t.name).sort();
    expect(toolNames).toEqual([
      "catat_transaksi",
      "daftar_anggota",
      "daftar_transaksi",
      "hapus_transaksi",
      "saldo",
    ]);
  });
});

describe("MCP Tools Behavior & Validation", () => {
  it("catat_transaksi records a shared expense with deterministic zero-sum split", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "catat_transaksi",
            arguments: {
              judul: "Belanja Galon & Gas",
              nominal: 100000,
              tanggal: "2026-12-17",
              dibayar_oleh: "Andi",
              jenis: "patungan",
              peserta: ["Andi", "Budi", "Citra"],
              catatan: "Beli di warung depan",
            },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const payload = JSON.parse(body.result.content[0].text);

    expect(payload.id).toBe("tx-new-1");
    expect(payload.nominal).toBe(100000);
    expect(payload.pembagian).toEqual([
      { nama: "Andi", nominal: 33334 },
      { nama: "Budi", nominal: 33333 },
      { nama: "Citra", nominal: 33333 },
    ]);
    expect(payload.utang_dari_transaksi).toEqual([
      { dari: "Budi", ke: "Andi", nominal: 33333 },
      { dari: "Citra", ke: "Andi", nominal: 33333 },
    ]);
    expect(mocks.saveTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.saveTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        householdId: "h-1",
        title: "Belanja Galon & Gas",
        payments: [{ memberId: "m-1", amount: 100000 }],
      }),
      undefined,
      expect.objectContaining({
        user: expect.objectContaining({ id: "u-1" }),
        membership: expect.objectContaining({ id: "m-1", householdId: "h-1" }),
      })
    );
  });

  it("catat_transaksi records a personal expense when jenis='pribadi' and peserta is empty", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "catat_transaksi",
            arguments: {
              judul: "Kopi Susu",
              nominal: 25000,
              tanggal: "2026-12-17",
              dibayar_oleh: "Budi",
              jenis: "pribadi",
              peserta: [],
            },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const payload = JSON.parse(body.result.content[0].text);

    expect(payload.jenis).toBe("pribadi");
    expect(payload.pembagian).toEqual([{ nama: "Budi", nominal: 25000 }]);
    expect(payload.utang_dari_transaksi).toEqual([]);
  });

  it("catat_transaksi rejects unknown member name with list of valid names", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "catat_transaksi",
            arguments: {
              judul: "Listrik",
              nominal: 50000,
              tanggal: "2026-12-17",
              dibayar_oleh: "Doni",
              jenis: "patungan",
              peserta: ["Andi", "Budi"],
            },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain("Doni");
    expect(body.result.content[0].text).toContain("Andi, Budi, Citra");
    expect(mocks.saveTransaction).not.toHaveBeenCalled();
  });

  it("catat_transaksi rejects non-positive or non-integer nominal", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "catat_transaksi",
            arguments: {
              judul: "Listrik",
              nominal: -5000,
              tanggal: "2026-12-17",
              dibayar_oleh: "Andi",
              jenis: "pribadi",
              peserta: [],
            },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBe(true);
    expect(mocks.saveTransaction).not.toHaveBeenCalled();
  });

  it("saldo returns member balances and simplified debts", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: { name: "saldo", arguments: {} },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.zero_sum_valid).toBe(true);
    expect(payload.saldo_anggota).toHaveLength(3);
    expect(payload.ringkasan_utang).toEqual([
      { dari: "Budi", ke: "Andi", nominal: 33333 },
      { dari: "Citra", ke: "Andi", nominal: 33333 },
    ]);
  });

  it("daftar_anggota returns active household members", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "daftar_anggota", arguments: {} },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.jumlah_anggota).toBe(3);
    expect(payload.anggota.map((a: { nama: string }) => a.nama)).toEqual([
      "Andi",
      "Budi",
      "Citra",
    ]);
  });

  it("daftar_transaksi returns recent transactions with payers and debts", async () => {
    mocks.transactionFindMany.mockResolvedValue([
      {
        id: "tx-1",
        householdId: "h-1",
        title: "Makan Malam",
        date: new Date("2026-12-17T00:00:00+07:00"),
        status: "CONFIRMED",
        totalAmount: 60000n,
        notes: null,
        payments: [
          {
            memberId: "m-1",
            amount: 60000n,
            member: activeMembers[0],
          },
        ],
        items: [
          {
            id: "i-1",
            name: "Makan Malam",
            quantity: 1,
            unitPrice: 60000n,
            subtotal: 60000n,
            splitType: "SHARED",
            allocations: [
              { memberId: "m-1", amount: 30000n, member: activeMembers[0] },
              { memberId: "m-2", amount: 30000n, member: activeMembers[1] },
            ],
          },
        ],
      },
    ]);

    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: {
            name: "daftar_transaksi",
            arguments: {
              batas: 10,
              tanggal_mulai: "2026-12-01",
              tanggal_selesai: "2026-12-31",
            },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.jumlah).toBe(1);
    expect(payload.transaksi[0].dibayar_oleh).toEqual([{ nama: "Andi", nominal: 60000 }]);
    expect(payload.transaksi[0].utang).toEqual([{ dari: "Budi", ke: "Andi", nominal: 30000 }]);
  });

  it("hapus_transaksi voids only a transaction in the active household", async () => {
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 9,
          method: "tools/call",
          params: {
            name: "hapus_transaksi",
            arguments: { id: "tx-1", alasan: "Salah input" },
          },
        },
        TEST_API_KEY
      )
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeUndefined();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.id).toBe("tx-1");
    expect(payload.status).toBe("VOIDED");
    expect(mocks.voidTransaction).toHaveBeenCalledWith(
      "h-1",
      "tx-1",
      "Salah input",
      expect.objectContaining({
        user: expect.objectContaining({ id: "u-1" }),
        membership: expect.objectContaining({ id: "m-1", householdId: "h-1" }),
      })
    );
  });
});
