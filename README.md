# MCP-Tradingview

TradingView MCP server — connects Claude Code to a live TradingView chart via Chrome DevTools Protocol (CDP).

## Architecture

```
Chrome (CDP :9222)  ←→  Node.js MCP server (:3000)  ←→  ngrok  ←→  Claude Code web
```

## Quick setup (Windows)

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\setup.ps1
```

The script installs Node.js, Git, Chrome, clones this repo and creates `launch-tv.bat` on your Desktop.

## Manual steps after setup

1. **Double-click `launch-tv.bat`** — opens Chrome with CDP on port 9222
2. **Log in to TradingView** (first time only) and open any chart
3. **Start the MCP server** from the repo folder:
   ```bat
   npm install
   npm start
   ```
4. **Start ngrok** (install from ngrok.com):
   ```bat
   ngrok http 3000
   ```
5. **Copy the ngrok HTTPS URL** (e.g. `https://xxxx.ngrok-free.app`) and set your Claude Code MCP server URL to:
   ```
   https://xxxx.ngrok-free.app/tradingview/mcp
   ```
6. In Claude Code, run: `tv_health_check` — you should see `cdp_connected: true`

## Environment variables

| Variable   | Default       | Description                        |
|------------|---------------|------------------------------------|
| `PORT`     | `3000`        | HTTP port the MCP server listens on |
| `CDP_HOST` | `127.0.0.1`   | Chrome CDP host                    |
| `CDP_PORT` | `9222`        | Chrome CDP port                    |

## Available tools

| Tool                    | Description                                      |
|-------------------------|--------------------------------------------------|
| `tv_health_check`       | Verify CDP connection to Chrome/TradingView      |
| `tv_get_chart_info`     | Get current chart symbol, interval, URL          |
| `tv_get_indicators`     | List indicators on the active chart              |
| `tv_get_watchlist`      | Return watchlist symbols                         |
| `tv_get_open_scripts`   | List open Pine Editor tabs                       |
| `tv_execute_pine_script`| Paste Pine Script v5 into the Pine Editor        |
| `tv_navigate_to_chart`  | Navigate to a specific symbol/interval           |

## Troubleshooting

**`cdp_connected: false`**
- Make sure Chrome launched via `launch-tv.bat` (needs `--remote-debugging-port=9222`)
- Check that `http://localhost:9222/json` returns a list of tabs

**ngrok tunnel down**
- Restart: `ngrok http 3000`
- Free ngrok URLs change on restart — update the MCP URL in Claude Code settings

**Server not responding**
- Confirm `npm start` is running and shows `listening on http://0.0.0.0:3000`
- Check firewall isn't blocking port 3000

## Local (stdio) mode

For Claude Code desktop/CLI, register the stdio server instead of ngrok:

```json
{
  "mcpServers": {
    "tradingview": {
      "command": "node",
      "args": ["C:\\path\\to\\mcp-tradingview\\src\\server-stdio.js"]
    }
  }
}
```
