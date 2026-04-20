#!/usr/bin/env node
'use strict';

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require('@modelcontextprotocol/sdk/types.js');
const CDP = require('chrome-remote-interface');

const CDP_PORT = parseInt(process.env.CDP_PORT || '9222', 10);

const server = new Server(
  { name: 'mcp-tradingview', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'tv_health_check',
      description: 'Check whether TradingView is reachable via Chrome DevTools Protocol',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'tv_navigate_to_chart',
      description:
        'Navigate the open TradingView chart tab to a specific symbol. ' +
        'Tries the TradingView JS widget API first; falls back to URL navigation.',
      inputSchema: {
        type: 'object',
        properties: {
          symbol: {
            type: 'string',
            description:
              'Symbol to display, e.g. "BTCUSDT" or "BINANCE:BTCUSDT". ' +
              'If no exchange prefix is provided, BINANCE is assumed.',
          },
          interval: {
            type: 'string',
            description: 'Optional chart interval, e.g. "1", "5", "15", "60", "D", "W".',
          },
        },
        required: ['symbol'],
      },
    },
  ],
}));

async function listTargets() {
  return CDP.List({ port: CDP_PORT });
}

async function findTradingViewTarget(targets) {
  return targets.find((t) => t.url && t.url.includes('tradingview.com'));
}

async function withCDPClient(targetId, fn) {
  const client = await CDP({ target: targetId, port: CDP_PORT });
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
  }
}

function normaliseSymbol(symbol) {
  return symbol.includes(':') ? symbol : `BINANCE:${symbol}`;
}

// Try to change the symbol via TradingView's JS widget API.
// Returns the method name used, or null if the API was not found.
const SET_SYMBOL_JS = (symbol, interval) => `
(function () {
  var sym = ${JSON.stringify(symbol)};
  var inv = ${interval ? JSON.stringify(interval) : 'null'};

  function tryWidget(w) {
    if (!w || typeof w.chart !== 'function') return false;
    try {
      var c = w.chart();
      if (inv) { c.setSymbol(sym, inv); } else { c.setSymbol(sym); }
      return true;
    } catch (_) { return false; }
  }

  // Top-level window
  if (tryWidget(window.tvWidget))    return 'tvWidget';
  if (tryWidget(window._tvWidget))   return '_tvWidget';

  // iframes (TradingView sometimes embeds itself in an iframe)
  var frames = document.querySelectorAll('iframe');
  for (var i = 0; i < frames.length; i++) {
    try {
      var fw = frames[i].contentWindow;
      if (tryWidget(fw && fw.tvWidget))  return 'iframe.tvWidget';
      if (tryWidget(fw && fw._tvWidget)) return 'iframe._tvWidget';
    } catch (_) {}
  }

  return null;
})()
`;

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  // ── tv_health_check ────────────────────────────────────────────────────────
  if (name === 'tv_health_check') {
    try {
      const targets = await listTargets();
      const tvTarget = await findTradingViewTarget(targets);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                cdp_connected: true,
                tradingview_tab_found: !!tvTarget,
                tab_url: tvTarget ? tvTarget.url : null,
                total_tabs: targets.length,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ cdp_connected: false, error: err.message }, null, 2),
          },
        ],
      };
    }
  }

  // ── tv_navigate_to_chart ───────────────────────────────────────────────────
  if (name === 'tv_navigate_to_chart') {
    const rawSymbol = (args.symbol || 'BTCUSDT').trim().toUpperCase();
    const symbol = normaliseSymbol(rawSymbol);
    const interval = args.interval ? String(args.interval) : null;

    let targets;
    try {
      targets = await listTargets();
    } catch (err) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                success: false,
                error: `CDP not reachable on port ${CDP_PORT}: ${err.message}`,
              },
              null,
              2
            ),
          },
        ],
        isError: true,
      };
    }

    const tvTarget = await findTradingViewTarget(targets);

    if (!tvTarget) {
      // No TradingView tab open — open one
      const blankTarget = targets.find((t) => t.type === 'page') || targets[0];
      if (!blankTarget) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { success: false, error: 'No Chrome tabs found. Is Chrome running?' },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }

      await withCDPClient(blankTarget.id, async ({ Page }) => {
        await Page.enable();
        await Page.navigate({
          url: `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`,
        });
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { success: true, symbol, method: 'url_navigation_new_tab' },
              null,
              2
            ),
          },
        ],
      };
    }

    // TradingView tab exists — try the JS API first
    const result = await withCDPClient(tvTarget.id, async ({ Runtime, Page }) => {
      await Runtime.enable();

      const evalResult = await Runtime.evaluate({
        expression: SET_SYMBOL_JS(symbol, interval),
        returnByValue: true,
        awaitPromise: false,
      });

      const method = evalResult.result && evalResult.result.value;

      if (method) {
        return { success: true, symbol, method };
      }

      // JS API unavailable — navigate via URL
      await Page.enable();
      const url = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}${
        interval ? `&interval=${encodeURIComponent(interval)}` : ''
      }`;
      await Page.navigate({ url });

      return { success: true, symbol, method: 'url_navigation' };
    });

    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }

  throw new Error(`Unknown tool: ${name}`);
});

const transport = new StdioServerTransport();
server.connect(transport).catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`);
  process.exit(1);
});
