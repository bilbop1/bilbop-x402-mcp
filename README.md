# bilbop-x402 MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bilbop1-bilbop-x402-mcp-9d0152c5/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bilbop1-bilbop-x402-mcp-9d0152c5)

Stateless [streamable HTTP](https://modelcontextprotocol.io) server for the Bilbop pay-per-call API.

**Endpoint:** `https://bilbop-x402-mcp.watchdogsfreak.workers.dev/mcp`

This host does **not** take payment. Each tool forwards one POST to [https://api.bilbop.org](https://api.bilbop.org). An unpaid call returns HTTP 402 whose `resource` is that origin (USDC on Solana, payTo `2r2vsoyuYuy4dsyQVRhfmMBqsMRKHRS5FTPNumYFhxE4`). Retry the same `tools/call` with the `PAYMENT-SIGNATURE` or `X-PAYMENT` header; it is forwarded unchanged.

| Tool | Origin | Price |
|---|---|---|
| `summarize` | POST /v1/summarize | $0.01 |
| `sol_token_brief` | POST /v1/sol-token-brief | $0.01 |
| `sol_mint_info` | POST /v1/sol-mint-info | $0.01 |
| `brand_feedback` | POST /brand-feedback | $0.50 |
| `tts` | POST /v1/tts | $0.025 |

Discovery: [/.well-known/x402](https://api.bilbop.org/.well-known/x402) and [/.well-known/x402.json](https://api.bilbop.org/.well-known/x402.json). Portfolio: [bilbop-portfolio.pages.dev](https://bilbop-portfolio.pages.dev).

```json
{
  "mcpServers": {
    "bilbop-x402": {
      "url": "https://bilbop-x402-mcp.watchdogsfreak.workers.dev/mcp"
    }
  }
}
```
