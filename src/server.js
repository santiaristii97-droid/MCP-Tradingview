/**
 * TradingView MCP HTTP server.
 *
 * Exposes MCP tools over HTTP (SSE transport) so Claude Code web / ngrok
 * can reach it at:  https://<your-ngrok>.ngrok-free.app/tradingview/mcp
 *
 * Start: node src/server.js
 * Default port: 3000  (override via PORT env var)
 */

const express = require("express");
const cors = require("cors");
const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { SSEServerTransport } = require("@modelcontextprotocol/sdk/server/sse.js");
const tv = require("./tradingview-cdp");

const PORT = process.env.PORT || 3000;
const CDP_HOST = process.env.CDP_HOST || "127.0.0.1";
const CDP_PORT = parseInt(process.env.CDP_PORT || "9222", 10);

// ── MCP server definition ──────────────────────────────────────────────────

function createMcpServer() {
  const server = new Server(
    { name: "tradingview-mcp", version: "1.1.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler("tools/list", async () => ({
    tools: [
      {
        name: "tv_health_check",
        description:
          "Check if the TradingView Chrome tab is reachable via CDP. Returns cdp_connected status and latency.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_get_session_status",
        description:
          "Get detailed health and session info: uptime, reconnect count, last error, Chrome tab count, and connection latency.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_get_chart_info",
        description:
          "Get information about the currently open TradingView chart (ticker, interval, URL).",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_get_indicators",
        description: "List all indicators currently loaded on the active chart.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_get_watchlist",
        description: "Return the symbols visible in the TradingView watchlist sidebar.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_get_open_scripts",
        description: "List Pine Script tabs currently open in the Pine Editor.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "tv_execute_pine_script",
        description:
          "Paste a Pine Script v5 snippet into the open Pine Editor. The Pine Editor must be open in TradingView first.",
        inputSchema: {
          type: "object",
          properties: {
            script: {
              type: "string",
              description: "Pine Script v5 source code to paste",
            },
          },
          required: ["script"],
        },
      },
      {
        name: "tv_navigate_to_chart",
        description: "Navigate the TradingView tab to a specific symbol and/or interval.",
        inputSchema: {
          type: "object",
          properties: {
            symbol: {
              type: "string",
              description: "Symbol to navigate to (e.g. BTCUSDT, EURUSD)",
            },
            interval: {
              type: "string",
              description: "Timeframe (e.g. 1, 5, 15, 60, D, W)",
            },
          },
        },
      },
    ],
  }));

  server.setRequestHandler("tools/call", async (request) => {
    const { name, arguments: args } = request.params;

    try {
      let result;

      switch (name) {
        case "tv_health_check":
          result = await tv.healthCheck(CDP_HOST, CDP_PORT);
          break;
        case "tv_get_session_status":
          result = await tv.getSessionStatus(CDP_HOST, CDP_PORT);
          break;
        case "tv_get_chart_info":
          result = await tv.getChartInfo();
          break;
        case "tv_get_indicators":
          result = await tv.getIndicators();
          break;
        case "tv_get_watchlist":
          result = await tv.getWatchlist();
          break;
        case "tv_get_open_scripts":
          result = await tv.getOpenScripts();
          break;
        case "tv_execute_pine_script":
          if (!args?.script) throw new Error("script parameter is required");
          result = await tv.executePineScript(args.script);
          break;
        case "tv_navigate_to_chart":
          result = await tv.navigateToChart(args?.symbol, args?.interval);
          break;
        default:
          throw new Error(`Unknown tool: ${name}`);
      }

      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${err.message}` }],
        isError: true,
      };
    }
  });

  return server;
}

// ── Express HTTP wrapper ───────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json());

// Basic liveness probe
app.get("/health", (_req, res) =>
  res.json({ status: "ok", service: "tradingview-mcp" })
);
app.get("/tradingview/health", (_req, res) =>
  res.json({ status: "ok", service: "tradingview-mcp" })
);

// Deep health probe — includes live CDP connectivity check
app.get("/tradingview/health/deep", async (_req, res) => {
  const status = await tv.getSessionStatus(CDP_HOST, CDP_PORT);
  res.status(status.cdp_connected ? 200 : 503).json({
    service: "tradingview-mcp",
    ...status,
  });
});

// MCP over SSE — Claude Code connects here
const transports = new Map();

app.get("/tradingview/mcp", async (req, res) => {
  const transport = new SSEServerTransport("/tradingview/mcp/message", res);
  const sessionId = transport.sessionId;
  transports.set(sessionId, transport);

  res.on("close", () => transports.delete(sessionId));

  const mcpServer = createMcpServer();
  await mcpServer.connect(transport);
});

app.post("/tradingview/mcp/message", async (req, res) => {
  const sessionId = req.query.sessionId;
  const transport = transports.get(sessionId);
  if (!transport) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  await transport.handlePostMessage(req, res);
});

// ── Start ──────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`TradingView MCP server listening on http://0.0.0.0:${PORT}`);
  console.log(`  MCP endpoint  : http://localhost:${PORT}/tradingview/mcp`);
  console.log(`  Health (basic): http://localhost:${PORT}/health`);
  console.log(`  Health (deep) : http://localhost:${PORT}/tradingview/health/deep`);
  console.log(`  CDP target    : ${CDP_HOST}:${CDP_PORT}`);
  console.log("");
  console.log("Next steps:");
  console.log("  1. Make sure Chrome is running: launch-tv.bat");
  console.log("  2. Start ngrok:  ngrok http 3000");
  console.log("  3. Update your Claude Code MCP URL to the new ngrok address");
});
