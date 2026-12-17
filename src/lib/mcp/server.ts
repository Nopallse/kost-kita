import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ZodError } from "zod";
import type { McpHouseholdContext } from "./auth";
import {
  catatTransaksiInputShape,
  daftarTransaksiInputShape,
  executeCatatTransaksi,
  executeDaftarAnggota,
  executeDaftarTransaksi,
  executeHapusTransaksi,
  executeSaldo,
  hapusTransaksiInputShape,
} from "./tools";

function formatToolSuccess(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function formatToolError(error: unknown): CallToolResult {
  let message = "Terjadi kesalahan saat menjalankan tool.";
  if (error instanceof ZodError) {
    message = error.issues.map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${path}${issue.message}`;
    }).join("; ");
  } else if (error instanceof Error) {
    message = error.message;
  }

  return {
    isError: true,
    content: [
      {
        type: "text",
        text: message,
      },
    ],
  };
}

export function createKostKitaMcpServer(context: McpHouseholdContext): McpServer {
  const server = new McpServer({
    name: "kostkita-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "catat_transaksi",
    {
      title: "Catat Transaksi",
      description:
        "Catat transaksi baru (patungan atau pribadi) ke household aktif KostKita menggunakan mesin pembagian dan saldo zero-sum yang ada.",
      inputSchema: catatTransaksiInputShape,
    },
    async (args) => {
      try {
        const result = await executeCatatTransaksi(context, args);
        return formatToolSuccess(result);
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  server.registerTool(
    "daftar_transaksi",
    {
      title: "Daftar Transaksi",
      description:
        "Ambil daftar transaksi terbaru (berstatus CONFIRMED) beserta rincian siapa membayar dan siapa berutang.",
      inputSchema: daftarTransaksiInputShape,
    },
    async (args) => {
      try {
        const result = await executeDaftarTransaksi(context, args);
        return formatToolSuccess(result);
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  server.registerTool(
    "saldo",
    {
      title: "Saldo Household",
      description:
        "Tampilkan posisi saldo bersih tiap anggota household aktif dan ringkasan siapa berutang ke siapa.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await executeSaldo(context);
        return formatToolSuccess(result);
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  server.registerTool(
    "daftar_anggota",
    {
      title: "Daftar Anggota Household",
      description: "Tampilkan daftar anggota aktif pada household aktif KostKita.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await executeDaftarAnggota(context);
        return formatToolSuccess(result);
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  server.registerTool(
    "hapus_transaksi",
    {
      title: "Hapus Transaksi",
      description:
        "Hapus (batalkan/VOID) transaksi milik household aktif berdasarkan ID transaksi dan perbarui saldo secara otomatis.",
      inputSchema: hapusTransaksiInputShape,
    },
    async (args) => {
      try {
        const result = await executeHapusTransaksi(context, args);
        return formatToolSuccess(result);
      } catch (error) {
        return formatToolError(error);
      }
    }
  );

  return server;
}
