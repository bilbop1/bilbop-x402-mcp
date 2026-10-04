// bilbop-x402-mcp — thin stateless MCP (streamable HTTP) in front of
// https://api.bilbop.org. This worker never settles payment and never calls
// the origin with a payment header it invented. Buyers pay the origin URL
// inside the 402 challenge (payTo on Solana USDC). Payment headers on the
// MCP request are forwarded unchanged.

const ORIGIN = "https://api.bilbop.org";
const PAYTO = "2r2vsoyuYuy4dsyQVRhfmMBqsMRKHRS5FTPNumYFhxE4";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_NAME = "bilbop-x402";
const SERVER_VERSION = "1.0.0";

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const TOOLS = [
  {
    name: "summarize",
    title: "Summarize text",
    price: "0.01",
    path: "/v1/summarize",
    description:
      "Summarize text into 1-3 concise sentences. Costs 0.01 USDC on Solana, settled by POST https://api.bilbop.org/v1/summarize (not by this MCP host). payTo " +
      PAYTO +
      ". Call the tool; on HTTP 402, pay the resource URL in the challenge, then retry this tool with the same arguments and the PAYMENT-SIGNATURE or X-PAYMENT header on the MCP request. This server forwards that header and does not custody funds.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        text: { type: "string", minLength: 1, maxLength: 20000, description: "Text to summarize" },
      },
      required: ["text"],
    },
  },
  {
    name: "sol_token_brief",
    title: "Solana token brief",
    price: "0.01",
    path: "/v1/sol-token-brief",
    description:
      "Solana SPL token market snapshot (price, market cap, liquidity, 24h volume) plus a one-line brief. Costs 0.01 USDC, settled by POST https://api.bilbop.org/v1/sol-token-brief. payTo " +
      PAYTO +
      ". Pay the resource URL in the 402 challenge, then retry with PAYMENT-SIGNATURE or X-PAYMENT forwarded by this MCP.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        mint: {
          type: "string",
          minLength: 32,
          maxLength: 44,
          pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$",
          description: "Base58 Solana SPL mint address",
        },
      },
      required: ["mint"],
    },
  },
  {
    name: "sol_mint_info",
    title: "Solana mint info",
    price: "0.01",
    path: "/v1/sol-mint-info",
    description:
      "On-chain facts for a Solana SPL mint: supply, decimals, mint authority, freeze authority. Costs 0.01 USDC, settled by POST https://api.bilbop.org/v1/sol-mint-info. payTo " +
      PAYTO +
      ". Pay the resource URL in the 402 challenge, then retry with PAYMENT-SIGNATURE or X-PAYMENT forwarded by this MCP.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        mint: {
          type: "string",
          minLength: 32,
          maxLength: 44,
          pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$",
          description: "Base58 Solana SPL mint address",
        },
      },
      required: ["mint"],
    },
  },
  {
    name: "brand_feedback",
    title: "Human brand feedback",
    price: "0.50",
    path: "/brand-feedback",
    description:
      "Ask real humans a short brand or product question via WURK. Returns replies plus sentiment. Can take minutes. Costs 0.50 USDC, settled by POST https://api.bilbop.org/brand-feedback. payTo " +
      PAYTO +
      ". Pay the resource URL in the 402 challenge, then retry with PAYMENT-SIGNATURE or X-PAYMENT forwarded by this MCP.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        brand: { type: "string", minLength: 1, maxLength: 200, description: "Brand or product name" },
        question: { type: "string", minLength: 1, maxLength: 500, description: "Question for human respondents" },
        n: { type: "integer", minimum: 1, maximum: 50, description: "Number of respondents (default 5)" },
      },
      required: ["brand", "question"],
    },
  },
  {
    name: "tts",
    title: "Piper text to speech",
    price: "0.025",
    path: "/v1/tts",
    description:
      "Self-hosted Piper text-to-speech. Returns WAV audio (base64 in the tool result), max 2500 characters. Costs 0.025 USDC, settled by POST https://api.bilbop.org/v1/tts. payTo " +
      PAYTO +
      ". Pay the resource URL in the 402 challenge, then retry with PAYMENT-SIGNATURE or X-PAYMENT forwarded by this MCP.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        text: { type: "string", minLength: 1, maxLength: 2500, description: "Text to speak" },
        voice_id: { type: "string", minLength: 1, maxLength: 80, description: "Optional Piper voice id. Default en_US-lessac-medium" },
      },
      required: ["text"],
    },
  },
];

const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

const INSTRUCTIONS =
  "Bilbop pay-per-call tools for agents. This MCP host does not accept payment. " +
  "Each tool proxies one POST on https://api.bilbop.org. A call without payment returns HTTP 402 " +
  "whose accepts[].resource and payTo (" + PAYTO + ") are the Solana USDC seller on api.bilbop.org " +
  "(asset " + USDC + ", network " + NETWORK + "). Sign that challenge and retry the same tools/call " +
  "with header PAYMENT-SIGNATURE (x402 v2) or X-PAYMENT (v1). Discovery: " +
  ORIGIN + "/.well-known/x402 and " + ORIGIN + "/.well-known/x402.json. " +
  "Prices: summarize $0.01, sol_token_brief $0.01, sol_mint_info $0.01, tts $0.025, brand_feedback $0.50.";

function corsHeaders(extra) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, MCP-Protocol-Version, X-PAYMENT, PAYMENT-SIGNATURE, Payment-Signature, Last-Event-ID",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version, PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
    ...extra,
  };
}

function json(body, status, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    }),
  });
}

function card(origin) {
  return {
    name: SERVER_NAME,
    version: SERVER_VERSION,
    transport: "streamable-http",
    mcp: origin + "/mcp",
    protocol: PROTOCOLS[0],
    paymentOrigin: ORIGIN,
    payTo: PAYTO,
    asset: USDC,
    network: NETWORK,
    discovery: [ORIGIN + "/.well-known/x402", ORIGIN + "/.well-known/x402.json"],
    portfolio: "https://bilbop-portfolio.pages.dev",
    tools: TOOLS.map((t) => ({
      name: t.name,
      priceUsdc: t.price,
      resource: ORIGIN + t.path,
      method: "POST",
    })),
    instructions: INSTRUCTIONS,
  };
}

function toolList() {
  return TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: {
      title: t.title,
      readOnlyHint: t.name !== "brand_feedback",
      destructiveHint: false,
      idempotentHint: t.name !== "brand_feedback",
      openWorldHint: true,
    },
  }));
}

function rpcError(id, code, message, data) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function negotiate(params) {
  const requested = params && params.protocolVersion;
  const protocolVersion = PROTOCOLS.includes(requested) ? requested : PROTOCOLS[0];
  return {
    protocolVersion,
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    instructions: INSTRUCTIONS,
  };
}

function validateArgs(tool, args) {
  const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  if (tool.name === "summarize") {
    if (typeof a.text !== "string" || a.text.length < 1 || a.text.length > 20000) {
      return { error: "text must be a string of 1-20000 characters" };
    }
    return { body: { text: a.text } };
  }
  if (tool.name === "sol_token_brief" || tool.name === "sol_mint_info") {
    if (typeof a.mint !== "string" || !MINT_RE.test(a.mint)) {
      return { error: "mint must be a base58 Solana address (32-44 chars)" };
    }
    return { body: { mint: a.mint } };
  }
  if (tool.name === "brand_feedback") {
    if (typeof a.brand !== "string" || a.brand.length < 1 || a.brand.length > 200) {
      return { error: "brand must be a string of 1-200 characters" };
    }
    if (typeof a.question !== "string" || a.question.length < 1 || a.question.length > 500) {
      return { error: "question must be a string of 1-500 characters" };
    }
    const body = { brand: a.brand, question: a.question };
    if (a.n !== undefined) {
      if (!Number.isInteger(a.n) || a.n < 1 || a.n > 50) return { error: "n must be an integer 1-50" };
      body.n = a.n;
    }
    return { body };
  }
  if (tool.name === "tts") {
    if (typeof a.text !== "string" || a.text.length < 1 || a.text.length > 2500) {
      return { error: "text must be a string of 1-2500 characters" };
    }
    const body = { text: a.text };
    if (a.voice_id !== undefined) {
      if (typeof a.voice_id !== "string" || a.voice_id.length < 1 || a.voice_id.length > 80) {
        return { error: "voice_id must be a string of 1-80 characters" };
      }
      body.voice_id = a.voice_id;
    }
    return { body };
  }
  return { error: "unknown tool" };
}

function paymentHeaders(request) {
  const out = new Headers();
  out.set("Content-Type", "application/json");
  out.set("Accept", "application/json, audio/wav, */*");
  out.set("User-Agent", "bilbop-x402-mcp/1.0");
  for (const name of ["x-payment", "payment-signature", "payment"]) {
    const v = request.headers.get(name);
    if (v) out.set(name, v);
  }
  return out;
}

function bytesToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function callOrigin(tool, body, request) {
  const url = ORIGIN + tool.path;
  const timeoutMs = tool.name === "brand_feedback" ? 55000 : 20000;
  const resp = await fetch(url, {
    method: "POST",
    headers: paymentHeaders(request),
    body: JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payRequired = resp.headers.get("payment-required");
  const payResponse = resp.headers.get("payment-response") || resp.headers.get("x-payment-response");
  const ctype = resp.headers.get("content-type") || "";
  if (resp.status === 402) {
    let challenge = null;
    const text = await resp.text();
    try { challenge = JSON.parse(text); } catch { challenge = { error: text.slice(0, 2000), resource: url }; }
    return { status: 402, challenge, payRequired, resource: url };
  }
  if (ctype.includes("audio/") || ctype.includes("application/octet-stream")) {
    const buf = await resp.arrayBuffer();
    const b64 = bytesToBase64(buf);
    return {
      status: resp.status,
      payResponse,
      content: [{
        type: "text",
        text: JSON.stringify({
          contentType: ctype.split(";")[0],
          bytes: buf.byteLength,
          audioBase64: b64,
          resource: url,
        }),
      }],
    };
  }
  const text = await resp.text();
  let parsed = text;
  if (ctype.includes("json")) {
    try { parsed = JSON.parse(text); } catch { parsed = text; }
  }
  const payload = typeof parsed === "string" ? parsed.slice(0, 20000) : JSON.stringify(parsed).slice(0, 20000);
  return {
    status: resp.status,
    payResponse,
    content: [{ type: "text", text: payload }],
    isError: resp.status < 200 || resp.status >= 300,
  };
}

async function handleRpc(msg, request) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { http: 400, body: rpcError(msg && msg.id, -32600, "Invalid Request") };
  }
  const { id, method, params } = msg;
  const isNote = id === undefined;
  if (method === "initialize") {
    return { http: 200, body: rpcResult(id, negotiate(params || {})) };
  }
  if (method === "notifications/initialized" || method === "initialized") {
    return { http: 202, body: null };
  }
  if (method === "ping") {
    return { http: 200, body: rpcResult(id, {}) };
  }
  if (method === "tools/list") {
    return { http: 200, body: rpcResult(id, { tools: toolList() }) };
  }
  if (method === "resources/list") {
    return { http: 200, body: rpcResult(id, { resources: [] }) };
  }
  if (method === "prompts/list") {
    return { http: 200, body: rpcResult(id, { prompts: [] }) };
  }
  if (method === "tools/call") {
    const name = params && params.name;
    const tool = TOOL_BY_NAME[name];
    if (!tool) return { http: 200, body: rpcError(id, -32602, "Unknown tool: " + name) };
    const checked = validateArgs(tool, params.arguments);
    if (checked.error) return { http: 200, body: rpcError(id, -32602, checked.error) };
    let upstream;
    try {
      upstream = await callOrigin(tool, checked.body, request);
    } catch (err) {
      return {
        http: 200,
        body: rpcResult(id, {
          content: [{ type: "text", text: "Origin call failed: " + (err && err.name === "TimeoutError" ? "timeout" : "upstream error") + ". Retry POST " + ORIGIN + tool.path + " directly." }],
          isError: true,
        }),
      };
    }
    if (upstream.status === 402) {
      const challenge = upstream.challenge || {};
      const data = {
        ...challenge,
        resource: ORIGIN + tool.path,
        payTo: PAYTO,
        priceUsdc: tool.price,
        paymentOrigin: ORIGIN,
        note: "Pay the top-level resource URL on api.bilbop.org (x402 v2). Do not pay this MCP host.",
      };
      const header = upstream.payRequired || btoa(JSON.stringify(challenge));
      return {
        http: 402,
        extra: { "PAYMENT-REQUIRED": header },
        body: {
          ...rpcError(id, -32002, "Payment required at " + ORIGIN + tool.path, data),
          x402Version: challenge.x402Version,
          accepts: challenge.accepts,
          resource: challenge.resource || { url: ORIGIN + tool.path },
        },
      };
    }
    const extra = {};
    if (upstream.payResponse) extra["PAYMENT-RESPONSE"] = upstream.payResponse;
    return {
      http: 200,
      extra,
      body: rpcResult(id, {
        content: upstream.content,
        isError: !!upstream.isError,
      }),
    };
  }
  if (isNote) return { http: 202, body: null };
  return { http: 200, body: rpcError(id, -32601, "Method not found: " + method) };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/.well-known/mcp.json")) {
      return json(card(url.origin), 200, { "Cache-Control": "public, max-age=300" });
    }
    if ((request.method === "GET" || request.method === "HEAD") && (url.pathname === "/.well-known/x402" || url.pathname === "/.well-known/x402.json")) {
      const doc = {
        version: 1,
        description: "Bilbop pay-per-call API. Payment settles on api.bilbop.org, not on this MCP host.",
        resources: TOOLS.map((tool) => ORIGIN + tool.path),
        paymentOrigin: ORIGIN,
        payTo: PAYTO,
      };
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" }) });
      }
      return json(doc, 200, { "Cache-Control": "public, max-age=300" });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: SERVER_NAME, paymentOrigin: ORIGIN }, 200);
    }
    if (request.method === "GET" && (url.pathname === "/mcp" || url.pathname === "/")) {
      return json({ error: "Use POST for streamable HTTP MCP. This server does not offer a server-initiated SSE stream." }, 405, { Allow: "POST, OPTIONS" });
    }
    if (request.method === "DELETE" && url.pathname === "/mcp") {
      return new Response(null, { status: 405, headers: corsHeaders({ Allow: "POST, OPTIONS" }) });
    }
    if (request.method === "POST" && (url.pathname === "/mcp" || url.pathname === "/")) {
      let raw;
      try {
        raw = await request.json();
      } catch {
        return json(rpcError(null, -32700, "Parse error"), 400);
      }
      if (Array.isArray(raw)) {
        return json(rpcError(null, -32600, "Batch JSON-RPC is not supported"), 400);
      }
      const out = await handleRpc(raw, request);
      if (out.http === 202) return new Response(null, { status: 202, headers: corsHeaders() });
      const protocol = (out.body && out.body.result && out.body.result.protocolVersion) || PROTOCOLS[0];
      return json(out.body, out.http, { "MCP-Protocol-Version": protocol, ...(out.extra || {}) });
    }
    return json({ error: "not found" }, 404);
  },
};
