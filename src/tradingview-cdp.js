/**
 * TradingView CDP bridge — connects to a Chrome instance running with
 * --remote-debugging-port=9222 and exposes TradingView operations.
 */

const CDP = require("chrome-remote-interface");

let client = null;
let cdpTarget = null;

async function connect(host = "127.0.0.1", port = 9222) {
  try {
    const targets = await CDP.List({ host, port });
    // Prefer TradingView chart tab
    cdpTarget =
      targets.find((t) => t.url && t.url.includes("tradingview.com/chart")) ||
      targets.find((t) => t.url && t.url.includes("tradingview.com")) ||
      targets[0];

    if (!cdpTarget) throw new Error("No Chrome tabs found");

    client = await CDP({ host, port, target: cdpTarget.id });
    await client.Runtime.enable();
    await client.Page.enable();
    return true;
  } catch (err) {
    client = null;
    cdpTarget = null;
    throw err;
  }
}

async function ensureConnected(host = "127.0.0.1", port = 9222) {
  if (client) {
    try {
      // Quick ping to verify connection is still alive
      await client.Runtime.evaluate({ expression: "1" });
      return;
    } catch {
      client = null;
      cdpTarget = null;
    }
  }
  await connect(host, port);
}

async function evaluate(expression) {
  await ensureConnected();
  const result = await client.Runtime.evaluate({
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || "JS evaluation error");
  }
  return result.result.value;
}

async function healthCheck(host = "127.0.0.1", port = 9222) {
  try {
    await ensureConnected(host, port);
    const url = await evaluate("window.location.href");
    return {
      cdp_connected: true,
      tab_url: url,
      tab_title: cdpTarget?.title || "unknown",
    };
  } catch (err) {
    return { cdp_connected: false, error: err.message };
  }
}

async function getChartInfo() {
  await ensureConnected();
  const info = await evaluate(`
    (() => {
      try {
        const chart = window.tvWidget || window.TradingView;
        const ticker = document.querySelector('[data-name="legend-series-item"] .apply-common-tooltip')
                    || document.querySelector('.chart-container .pane-legend-title');
        const interval = document.querySelector('[data-name="time-interval-button"] span')
                      || document.querySelector('.chart-toolbar [class*="interval"]');
        return {
          url: window.location.href,
          ticker: ticker ? ticker.textContent.trim() : null,
          interval: interval ? interval.textContent.trim() : null,
          title: document.title
        };
      } catch(e) {
        return { url: window.location.href, title: document.title, error: e.message };
      }
    })()
  `);
  return info;
}

async function getIndicators() {
  await ensureConnected();
  const indicators = await evaluate(`
    (() => {
      const items = Array.from(document.querySelectorAll('[data-name="legend-source-item"]'));
      return items.map(el => {
        const title = el.querySelector('[data-name="legend-series-item"]');
        return title ? title.textContent.trim() : el.textContent.trim();
      }).filter(Boolean);
    })()
  `);
  return Array.isArray(indicators) ? indicators : [];
}

async function getWatchlist() {
  await ensureConnected();
  const items = await evaluate(`
    (() => {
      const rows = Array.from(document.querySelectorAll('[data-symbol-full]'));
      if (rows.length > 0) {
        return rows.map(el => ({
          symbol: el.getAttribute('data-symbol-full'),
          name: el.querySelector('[class*="symbolName"]')?.textContent?.trim() || null
        }));
      }
      // fallback: sidebar watchlist items
      const fallback = Array.from(document.querySelectorAll('[class*="listRow"] [class*="symbolNameText"]'));
      return fallback.map(el => ({ symbol: el.textContent.trim(), name: null }));
    })()
  `);
  return Array.isArray(items) ? items : [];
}

async function getOpenScripts() {
  await ensureConnected();
  const scripts = await evaluate(`
    (() => {
      const tabs = Array.from(document.querySelectorAll('[id^="tab-"] .tab-title, [class*="editorTab"] [class*="title"]'));
      return tabs.map(el => el.textContent.trim()).filter(Boolean);
    })()
  `);
  return Array.isArray(scripts) ? scripts : [];
}

async function executePineScript(script) {
  await ensureConnected();
  // Open Pine Editor via keyboard shortcut, paste script, and compile
  await client.Input.dispatchKeyEvent({
    type: "keyDown",
    key: "Alt",
    code: "AltLeft",
    modifiers: 1,
  });
  // This is a best-effort operation — TradingView's UI changes frequently
  const result = await evaluate(`
    (() => {
      try {
        // Try to find the Pine Editor textarea
        const editor = document.querySelector('.pine-editor textarea, [class*="pineEditor"] textarea');
        if (!editor) return { success: false, error: 'Pine Editor not open. Please open it first.' };
        editor.focus();
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        nativeInputValueSetter.call(editor, ${JSON.stringify(script)});
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        return { success: true, message: 'Script pasted into Pine Editor. Click Add to chart to apply.' };
      } catch(e) {
        return { success: false, error: e.message };
      }
    })()
  `);
  return result;
}

async function navigateToChart(symbol, interval) {
  await ensureConnected();
  let url = "https://www.tradingview.com/chart/";
  if (symbol) url += `?symbol=${encodeURIComponent(symbol)}`;
  if (interval) url += `${symbol ? "&" : "?"}interval=${encodeURIComponent(interval)}`;
  await client.Page.navigate({ url });
  await client.Page.loadEventFired();
  return { navigated: true, url };
}

module.exports = {
  healthCheck,
  getChartInfo,
  getIndicators,
  getWatchlist,
  getOpenScripts,
  executePineScript,
  navigateToChart,
};
