/**
 * TradingView MCP stdio server — for local Claude Code desktop/CLI use.
 * Register in ~/.mcp.json as: { "command": "node", "args": ["src/server-stdio.js"] }
 */

const { Server } = require("@modelcontextprotocol/sdk/server/index.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const tv = require("./tradingview-cdp");

const CDP_HOST = process.env.CDP_HOST || "127.0.0.1";
const CDP_PORT = parseInt(process.env.CDP_PORT || "9222", 10);

const server = new Server(
  { name: "tradingview-mcp", version: "1.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler("tools/list", async () => ({
  tools: [
    {
      name: "tv_health_check",
      description: "Check if the TradingView Chrome tab is reachable via CDP.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_get_session_status",
      description:
        "Get detailed session health: uptime, reconnect count, last error, Chrome tab count, latency.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_get_chart_info",
      description: "Get the current chart symbol, interval, and URL.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_get_indicators",
      description: "List indicators on the active chart.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_get_watchlist",
      description: "Return symbols from the TradingView watchlist sidebar.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_get_open_scripts",
      description: "List Pine Script tabs open in the Pine Editor.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "tv_execute_pine_script",
      description: "Paste Pine Script v5 into the open Pine Editor.",
      inputSchema: {
        type: "object",
        properties: {
          script: { type: "string", description: "Pine Script v5 source code" },
        },
        required: ["script"],
      },
    },
    {
      name: "tv_navigate_to_chart",
      description: "Navigate TradingView to a specific symbol/interval.",
      inputSchema: {
        type: "object",
        properties: {
          symbol: { type: "string" },
          interval: { type: "string" },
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
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    return { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
