import { z } from "zod";
import {
  getExternalAccountsData,
  getExternalCardsData,
  getExternalEstimatesData,
  getExternalRecentTransactionsData,
  getExternalSummaryData,
} from "@/server/external-api/data";
import { syncUserOpenFinance } from "@/server/external-api/sync";

export const MCP_PROTOCOL_VERSION = "2025-03-26";

export const MCP_SERVER_INFO = {
  name: "mutano-contas-mcp",
  version: "1.0.0",
} as const;

export const MCP_CAPABILITIES = {
  tools: { listChanged: false },
  resources: { subscribe: false, listChanged: false },
  prompts: { listChanged: false },
} as const;

export function getMcpServerMetadata() {
  return {
    name: MCP_SERVER_INFO.name,
    version: MCP_SERVER_INFO.version,
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http" as const,
    capabilities: MCP_CAPABILITIES,
  };
}

export type JsonRpcId = string | number | null;

export interface JsonRpcSuccessResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export type McpDispatchResult =
  | { kind: "notification" }
  | { kind: "response"; status: number; body: JsonRpcResponse };

export function jsonRpcSuccess(id: JsonRpcId, result: unknown): JsonRpcSuccessResponse {
  return { jsonrpc: "2.0", id, result };
}

export function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcErrorResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  argsSchema: z.ZodTypeAny;
  execute: (userId: string, args: unknown) => Promise<unknown>;
}

function defineTool<TSchema extends z.ZodTypeAny>(def: {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  argsSchema: TSchema;
  execute: (userId: string, args: z.infer<TSchema>) => Promise<unknown>;
}): McpToolDefinition {
  return {
    name: def.name,
    description: def.description,
    inputSchema: def.inputSchema,
    argsSchema: def.argsSchema,
    execute: (userId, args) => def.execute(userId, args as z.infer<TSchema>),
  };
}

const emptyObjectSchema = z.object({}).strict();
const summaryArgsSchema = z
  .object({
    sync: z.boolean().optional(),
  })
  .strict();
const recentTransactionsArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(50).optional(),
    type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]).optional(),
  })
  .strict();

const MCP_TOOLS: McpToolDefinition[] = [
  defineTool({
    name: "sync_open_finance",
    description:
      "Dispara a sincronização automática Open Finance (Pluggy) para todas as conexões do usuário autenticado, respeitando cooldown de 5 minutos.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    argsSchema: emptyObjectSchema,
    execute: (userId) => syncUserOpenFinance(userId),
  }),
  defineTool({
    name: "get_financial_summary",
    description:
      "Retorna o compilado financeiro completo do usuário (contas, investimentos, cartões, movimentações, estimativas, alertas e dataAge), com opção de auto-sync Pluggy antes (sync: true).",
    inputSchema: {
      type: "object",
      properties: {
        sync: {
          type: "boolean",
          description: "Se true, executa auto-sync Open Finance antes de montar o resumo (com fallback seguro).",
        },
      },
      additionalProperties: false,
    },
    argsSchema: summaryArgsSchema,
    execute: (userId, args) => getExternalSummaryData(userId, { sync: Boolean(args.sync) }),
  }),
  defineTool({
    name: "get_accounts",
    description:
      "Retorna contas bancárias, saldos em centavos inteiros (*Cents), investimentos e patrimônio líquido do usuário.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    argsSchema: emptyObjectSchema,
    execute: (userId) => getExternalAccountsData(userId),
  }),
  defineTool({
    name: "get_credit_cards",
    description:
      "Retorna cartões de crédito, limites, faturas atuais e próximas, dias de fechamento/vencimento e compras recentes.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    argsSchema: emptyObjectSchema,
    execute: (userId) => getExternalCardsData(userId),
  }),
  defineTool({
    name: "get_estimates",
    description:
      "Retorna previsão de fechamento do mês, quanto pode gastar hoje (dailySafeToSpendCents), contas a pagar próximas/vencidas, orçamentos, metas e ritmo de gastos.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    argsSchema: emptyObjectSchema,
    execute: (userId) => getExternalEstimatesData(userId),
  }),
  defineTool({
    name: "get_recent_transactions",
    description:
      "Lista lançamentos recentes do usuário com valores em centavos inteiros (*Cents), com filtro opcional por tipo e limite (1 a 50, padrão 20).",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 20,
          description: "Quantidade máxima de lançamentos retornados (1 a 50, padrão 20).",
        },
        type: {
          type: "string",
          enum: ["INCOME", "EXPENSE", "TRANSFER"],
          description: "Filtro opcional por tipo de lançamento.",
        },
      },
      additionalProperties: false,
    },
    argsSchema: recentTransactionsArgsSchema,
    execute: (userId, args) =>
      getExternalRecentTransactionsData(userId, {
        limit: args.limit,
        type: args.type,
      }),
  }),
];

const TOOLS_BY_NAME = new Map<string, McpToolDefinition>(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);

interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: "application/json";
  read: (userId: string) => Promise<unknown>;
}

const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: "mutano://financial/summary",
    name: "financial-summary",
    description: "Resumo financeiro completo do usuário em JSON (sem acionar sync automático).",
    mimeType: "application/json",
    read: (userId) => getExternalSummaryData(userId, { sync: false }),
  },
  {
    uri: "mutano://financial/accounts",
    name: "financial-accounts",
    description: "Contas, saldos em centavos, investimentos e patrimônio líquido.",
    mimeType: "application/json",
    read: (userId) => getExternalAccountsData(userId),
  },
  {
    uri: "mutano://financial/cards",
    name: "financial-cards",
    description: "Cartões de crédito, limites, faturas e vencimentos.",
    mimeType: "application/json",
    read: (userId) => getExternalCardsData(userId),
  },
  {
    uri: "mutano://financial/estimates",
    name: "financial-estimates",
    description: "Previsão de fechamento, gasto seguro diário, contas a pagar, orçamentos e metas.",
    mimeType: "application/json",
    read: (userId) => getExternalEstimatesData(userId),
  },
];

const RESOURCES_BY_URI = new Map<string, McpResourceDefinition>(
  MCP_RESOURCES.map((resource) => [resource.uri, resource]),
);

const MCP_PROMPTS = [
  {
    name: "daily_financial_briefing",
    description:
      "Gera instrução para sincronizar o Open Finance (Pluggy) e resumir a saúde financeira do dia em português.",
    arguments: [] as Array<{ name: string; description: string; required: boolean }>,
    get: () => ({
      description: "Briefing diário de saúde financeira no Mutano Contas.",
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Você é o assistente financeiro pessoal do usuário no Mutano Contas.",
              "1. Primeiro, chame a tool `get_financial_summary` com `{ \"sync\": true }` para atualizar o Open Finance (Pluggy) com fallback seguro e obter o panorama completo.",
              "2. Se precisar detalhar lançamentos recentes, chame `get_recent_transactions` (ex.: `limit: 10`).",
              "3. Apresente um resumo objetivo em português do Brasil cobrindo: saldo disponível e patrimônio, quanto pode gastar hoje (`dailySafeToSpendCents`), previsão de fechamento do mês, faturas de cartão próximas, contas a pagar/vencidas e alertas ativos.",
              "4. Use os valores formatados em BRL (`*Formatted`) e nunca invente números.",
            ].join("\n"),
          },
        },
      ],
    }),
  },
];

const PROMPTS_BY_NAME = new Map(MCP_PROMPTS.map((prompt) => [prompt.name, prompt]));

const rpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.unknown().optional(),
});

const toolCallParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

const resourceReadParamsSchema = z.object({
  uri: z.string().min(1),
});

const promptGetParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

export async function handleMcpJsonRpcRequest(
  rawBody: unknown,
  userId: string,
): Promise<McpDispatchResult> {
  const parsed = rpcRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fallbackId =
      rawBody &&
      typeof rawBody === "object" &&
      !Array.isArray(rawBody) &&
      "id" in rawBody &&
      (typeof (rawBody as { id?: unknown }).id === "string" ||
        typeof (rawBody as { id?: unknown }).id === "number" ||
        (rawBody as { id?: unknown }).id === null)
        ? ((rawBody as { id: JsonRpcId }).id)
        : null;

    return {
      kind: "response",
      status: 400,
      body: jsonRpcError(fallbackId, -32600, "Invalid Request"),
    };
  }

  const { id, method, params } = parsed.data;

  // JSON-RPC 2.0 notification (sem `id`): não retorna corpo; HTTP 202 Accepted.
  if (id === undefined) {
    return { kind: "notification" };
  }

  switch (method) {
    case "initialize": {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: MCP_CAPABILITIES,
          serverInfo: MCP_SERVER_INFO,
        }),
      };
    }

    case "ping": {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, {}),
      };
    }

    case "tools/list": {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, {
          tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        }),
      };
    }

    case "tools/call": {
      const callParams = toolCallParamsSchema.safeParse(params);
      if (!callParams.success) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, "Invalid params"),
        };
      }

      const tool = TOOLS_BY_NAME.get(callParams.data.name);
      if (!tool) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, `Unknown tool: ${callParams.data.name}`),
        };
      }

      const rawArgs = callParams.data.arguments ?? {};
      const validArgs = tool.argsSchema.safeParse(rawArgs);
      if (!validArgs.success) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, "Invalid tool arguments", {
            issues: validArgs.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          }),
        };
      }

      try {
        const result = await tool.execute(userId, validArgs.data);
        return {
          kind: "response",
          status: 200,
          body: jsonRpcSuccess(id, {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
            isError: false,
          }),
        };
      } catch {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcSuccess(id, {
            content: [{ type: "text", text: "Erro ao executar ferramenta." }],
            isError: true,
          }),
        };
      }
    }

    case "resources/list": {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, {
          resources: MCP_RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType,
          })),
        }),
      };
    }

    case "resources/read": {
      const readParams = resourceReadParamsSchema.safeParse(params);
      if (!readParams.success) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, "Invalid params"),
        };
      }

      const resource = RESOURCES_BY_URI.get(readParams.data.uri);
      if (!resource) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32002, `Resource not found: ${readParams.data.uri}`),
        };
      }

      try {
        const data = await resource.read(userId);
        return {
          kind: "response",
          status: 200,
          body: jsonRpcSuccess(id, {
            contents: [
              {
                uri: resource.uri,
                mimeType: resource.mimeType,
                text: JSON.stringify(data),
              },
            ],
          }),
        };
      } catch {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32603, "Internal error"),
        };
      }
    }

    case "prompts/list": {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, {
          prompts: MCP_PROMPTS.map(({ name, description, arguments: args }) => ({
            name,
            description,
            arguments: args,
          })),
        }),
      };
    }

    case "prompts/get": {
      const promptParams = promptGetParamsSchema.safeParse(params);
      if (!promptParams.success) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, "Invalid params"),
        };
      }

      const prompt = PROMPTS_BY_NAME.get(promptParams.data.name);
      if (!prompt) {
        return {
          kind: "response",
          status: 200,
          body: jsonRpcError(id, -32602, `Prompt not found: ${promptParams.data.name}`),
        };
      }

      return {
        kind: "response",
        status: 200,
        body: jsonRpcSuccess(id, prompt.get()),
      };
    }

    default: {
      return {
        kind: "response",
        status: 200,
        body: jsonRpcError(id, -32601, `Method not found: ${method}`),
      };
    }
  }
}
