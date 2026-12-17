import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { resolveMcpContext, verifyMcpApiKey } from "@/lib/mcp/auth";
import { createKostKitaMcpServer } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unauthorizedResponse(message: string) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message,
      },
      id: null,
    },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": "Bearer",
      },
    }
  );
}

function methodNotAllowedResponse() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Gunakan POST /mcp untuk Streamable HTTP stateless.",
      },
      id: null,
    },
    {
      status: 405,
      headers: {
        Allow: "POST",
      },
    }
  );
}

export async function POST(request: Request): Promise<Response> {
  const auth = verifyMcpApiKey(request.headers.get("authorization"));
  if (!auth.ok) {
    return unauthorizedResponse(auth.message ?? "Unauthorized");
  }

  let context;
  try {
    context = await resolveMcpContext();
  } catch (error) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32002,
          message:
            error instanceof Error
              ? error.message
              : "Gagal memuat konteks user dan household aktif untuk MCP.",
        },
        id: null,
      },
      { status: 500 }
    );
  }

  const server = createKostKitaMcpServer(context);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function GET(request: Request): Promise<Response> {
  const auth = verifyMcpApiKey(request.headers.get("authorization"));
  if (!auth.ok) {
    return unauthorizedResponse(auth.message ?? "Unauthorized");
  }
  return methodNotAllowedResponse();
}

export async function DELETE(request: Request): Promise<Response> {
  const auth = verifyMcpApiKey(request.headers.get("authorization"));
  if (!auth.ok) {
    return unauthorizedResponse(auth.message ?? "Unauthorized");
  }
  return methodNotAllowedResponse();
}
