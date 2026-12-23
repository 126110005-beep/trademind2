# TradeMind

A research, strategy and paper-trading platform for the Indian stock market, built in five phases on free services. All trading is simulated.

**Phase 1 is done:** design system, navigation, landing page with the interactive 3D market terrain, stock table, stock pages, dark and light themes.

## Run it

You need [Node.js 22 or newer](https://nodejs.org) and [Git](https://git-scm.com). No accounts or keys are needed for Phase 1.

```bash
git clone https://github.com/126110005-beep/trademind2.git
cd trademind2
npm install
npm run dev
```

The first start downloads a year of NSE prices, which takes about two minutes. Later starts only fetch new sessions. Then open <http://localhost:3000>.

**Windows:** run the same commands in PowerShell. If it refuses to run `npm` because scripts are disabled, use `npm.cmd` instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

If NSE's server cannot be reached and nothing was saved before, the site starts with sample data from 2020–21 and labels it SAMPLE DATA everywhere.

## Settings

Every setting is optional. Copy `.env.example` to `.env.local` to change one.

| Variable | Default | Meaning |
| --- | --- | --- |
| `MARKET_DATA_PROVIDER` | `nse` | `nse` for delayed NSE prices, `sample` for the bundled ones |
| `NSE_REQUEST_INTERVAL_MS` | `400` | Pause between requests to NSE. Raise it if NSE refuses them |
| `NSE_MCP_BASE_URL` | NSE's server | Only for tests against a local stand-in |
| `NEXT_PUBLIC_SITE_NAME` | `TradeMind` | Name in the header, footer and page titles |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build, then serve it |
| `npm run check` | Lint, types and unit tests |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests against a production build and a stand-in NSE server. Run `npx playwright install chromium` once first |
| `npm run data:history` | Downloads or updates the saved NSE prices. Runs by itself before `dev` and `build` |
| `npm run data:sample -- <folder>` | Rebuilds the sample from the CC0 Kaggle dataset "NIFTY-50 Stock Market Data" |

## Market data

| | |
| --- | --- |
| Source | [NSE's public MCP servers](https://www.nseindia.in/nse-mcp). Free, no key |
| Delay | Usually five to ten minutes during trading hours: NSE delays prices by up to three, and the site refreshes them every five. After hours, the day's close |
| History | Daily prices, one year loaded. No minute-by-minute data |
| Terms | Information and learning only. Not for real-time trading or commercial products |
| Coverage | 48 large NSE stocks in 8 sectors |

Prices are adjusted for splits and bonuses with NSE's own factors. NSE has no factor for demergers, so those are estimated from the overnight gap and noted on the stock's page. Market cap is an estimate based on AMFI's half-yearly averages. The site's **Data** page explains each calculation.

NSE refuses callers that send requests in bursts. So the year of history is downloaded slowly before each build and saved in `.data/`, which Git ignores. The running site asks NSE once whether there is a new session, then fetches only what it lacks. If NSE refuses a request, the site stops asking for two minutes and keeps the last prices.

To add another source, implement `MarketDataProvider` from `src/lib/market/types.ts` and register it in `src/lib/market/providers/index.ts`.

## Terrain controls

| | Mouse | Touch | Keyboard |
| --- | --- | --- | --- |
| Turn | Drag | Swipe sideways | `[` `]` |
| Zoom | Ctrl or ⌘ + scroll | Pinch | `+` `-` |
| Move | Right-drag, or the hand tool | Two fingers | |
| Read a price | Hover | Tap | Arrow keys |
| Open a stock | Click | Tap again, or the button | `Enter` |
| Reset | Toolbar | Toolbar | `0` |

Devices without WebGL 2 get a flat heat map with the same data. Weak devices start with it and can switch.

## Deploy for free

1. Fork or push the repository to GitHub.
2. In [Vercel](https://vercel.com/new), import it on the Hobby plan. No settings are needed: `vercel.json` picks the framework and the Mumbai region.
3. Deploy. The first build takes about two minutes longer than later ones, while it downloads the prices.

The Hobby plan is for non-commercial use, which is also what NSE's terms allow.

## Where things are

```
src/app                 Pages and API routes
src/components/terrain  3D terrain, flat heat map and their controls
src/components/shell    Header, sidebar, search, themes
src/lib/market          Prices: providers, adjustments, caching, terrain maths
tests                   Unit tests, browser tests, stand-in NSE server
```

## Known limits

- NSE publishes no rate limit or uptime promise for its free server. If it goes down, the last loaded prices stay up with their timestamp.
- Exchange holidays are not known in advance. On those days the site keeps checking for new prices and shows the last close.
- Returns do not include dividends.
- BSE prices are not included, because no free source with suitable terms was found.

## Licences

The Archivo font is under the SIL Open Font License (`src/fonts/OFL.txt`). The sample prices are from a CC0 dataset.
