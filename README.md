# TradeMind

A research, strategy and paper-trading platform for the Indian stock market, built in five phases on free services. All trading is simulated.

**Phase 1 is done:** design system, navigation, landing page with the interactive 3D market terrain, stock table, stock pages, dark and light themes.

**Phase 2 is done:** accounts, watchlists, dashboard, 3D sector bubbles and candlestick charts.

**Phase 3 is done:** no-code strategy builder and backtesting with trading costs.

**Phase 4 is done:** simulated paper portfolios, a strategy scanner and in-app price alerts.

## Run it

You need [Node.js 22 or newer](https://nodejs.org) and [Git](https://git-scm.com). No accounts or keys are needed.

```bash
git clone https://github.com/126110005-beep/trademind2.git
cd trademind2
npm install
npm run dev
```

The first start downloads a year of NSE prices, which takes about two minutes. Later starts only fetch new sessions. Then open <http://localhost:3000>.

Strategy tests reach back one year this way. For all four years, run `npm run data:history -- --archive` once, which takes about six minutes, and start again.

**Windows:** run the same commands in PowerShell. If it refuses to run `npm` because scripts are disabled, use `npm.cmd` instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

If NSE's server cannot be reached and nothing was saved before, the site starts with sample data from 2020–21 and labels it SAMPLE DATA everywhere.

### Accounts on your own computer

Accounts are off until two settings name a Supabase project. To try them without one:

1. Copy `.env.example` to `.env.local` and remove the `#` before `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`.
2. Run `npm run db` in one terminal and `npm run dev` in another.
3. Create an account on the site. The email appears in the first terminal; open the link in it.

`npm run db` starts with an empty database each time.

## Settings

Every setting is optional. Copy `.env.example` to `.env.local` to change one.

| Variable | Default | Meaning |
| --- | --- | --- |
| `MARKET_DATA_PROVIDER` | `nse` | `nse` for delayed NSE prices, `sample` for the bundled ones |
| `NSE_REQUEST_INTERVAL_MS` | `400` | Pause between requests to NSE. Raise it if NSE refuses them |
| `NSE_MCP_BASE_URL` | NSE's server | Only for tests against a local stand-in |
| `NEXT_PUBLIC_SITE_NAME` | `TradeMind` | Name in the header, footer and page titles |
| `SUPABASE_URL` | none | Address of the Supabase project that holds accounts, watchlists and saved strategies |
| `SUPABASE_PUBLISHABLE_KEY` | none | That project's publishable key, used for account sessions |
| `SUPABASE_SECRET_KEY` | none | Server-only key used to record simulated orders; never expose it to the browser |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build, then serve it |
| `npm run check` | Lint, types and unit tests |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests against a production build, a stand-in NSE server and a local Supabase. Run `npx playwright install chromium` once first |
| `npm run db` | An empty local Supabase for trying accounts. Emails are printed in its terminal |
| `npm run data:history` | Downloads or updates the saved NSE prices. Runs by itself before `dev` and `build`. With `-- --archive`, also the four years before that, for strategy tests; `build` does this |
| `npm run data:sample -- <folder>` | Rebuilds the sample from the CC0 Kaggle dataset "NIFTY-50 Stock Market Data" |

## Market data

| | |
| --- | --- |
| Source | [NSE's public MCP servers](https://www.nseindia.in/nse-mcp). Free, no key |
| Delay | Usually five to ten minutes during trading hours: NSE delays prices by up to three, and the site refreshes them every five. After hours, the day's close |
| History | Daily prices: one year on the pages, five for strategy tests. No minute-by-minute data |
| Terms | Information and learning only. Not for real-time trading or commercial products |
| Coverage | 48 large NSE stocks in 8 sectors |

Prices are adjusted for splits and bonuses with NSE's own factors. NSE has no factor for demergers, so those are estimated from the overnight gap and noted on the stock's page. Market cap is an estimate based on AMFI's half-yearly averages. The site's **Data** page explains each calculation.

NSE refuses callers that send requests in bursts. So the year of history is downloaded slowly before each build and saved in `.data/`, which Git ignores. The running site asks NSE once whether there is a new session, then fetches only what it lacks. If NSE refuses a request, the site stops asking for two minutes and keeps the last prices.

The long history for strategy tests is a second file, downloaded on the first build at the same slow pace. Later builds take it from their cache and add the new days.

To add another source, implement `MarketDataProvider` from `src/lib/market/types.ts` and register it in `src/lib/market/providers/index.ts`.

## Paper trading, scanner and alerts

Paper trading and alerts need an account. A new account starts with **₹1,00,000 in simulated cash**. Market orders are filled at the latest delayed closing price, with estimated transaction charges, and are recorded in an append-only ledger. Limit requests stay pending until a later session with traded volume has a closing price that satisfies the limit; they are checked when the paper page opens or **Check limits** is chosen, with no real-time scheduler. Requests are processed in session order, and request IDs make retries and concurrent checks idempotent, so a fill is never recorded twice. The default risk limits are **₹25,000 per stock** and **₹5,000 of daily portfolio loss**; a daily-loss breach blocks new buys, not sells. Closed positions and session-by-session portfolio history are derived from the ledger and delayed closes. The database checks cash, holdings and risk before every fill; positions and profit/loss are calculated from that ledger. Resetting a portfolio removes its simulated orders and restores the starting cash. **No brokerage account is connected and no real order is ever sent.**

The public scanner applies a strategy's buy rules to the latest available close. It offers the built-in examples and, when signed in, your saved strategies. You can scan the strategy's universe, all tracked stocks, or one sector. A stock without a price on the latest session is not a current match.

Alerts are **in-app only**: choose a stock, an above/below target and a price. They are checked against delayed daily closes when the alerts page opens and when you choose **Check now**. A triggered alert records the closing price and session and stays triggered until you turn it on again. They are not emails, push notifications or real-time trading alerts.

## Strategy tests

Rules compare a stock's daily price, averages, RSI, MACD, Bollinger bands, past highs and lows or volume. `src/lib/strategy/backtest.ts` starts with the rules of the test itself. In short:

- Rules are checked at the close and filled at the next opening price. Stop-losses and targets work during the day; when a day reaches both, the stop-loss counts.
- Every order pays transaction tax, exchange and SEBI charges, stamp duty, GST and the demat charge. Brokerage and slippage can be set. The rates are in `src/lib/strategy/costs.ts` with their sources; check them again when a new Finance Act comes into force.
- Each result is shown next to buying the same stocks on the first day and keeping them.
- Dividends are not counted, and only companies that are large today are tested. Both are said on the page.

Unit tests check the engine against trades worked out by hand, the costs against a published example, the RSI against a published table, and every measure for looking ahead.

## Controls of the terrain and the sector bubbles

| | Mouse | Touch | Keyboard |
| --- | --- | --- | --- |
| Turn | Drag | Swipe sideways | `[` `]` |
| Zoom | Ctrl or ⌘ + scroll | Pinch | `+` `-` |
| Move | Right-drag, or the hand tool | Two fingers | |
| Read a price | Hover | Tap | Arrow keys |
| Open a stock | Click | Tap again, or the button | `Enter` |
| Reset | Toolbar | Toolbar | `0` |

Devices without WebGL 2 get a flat picture with the same data. Weak devices start with it and can switch.

## Deploy for free

1. Fork or push the repository to GitHub.
2. In [Vercel](https://vercel.com/new), import it on the Hobby plan. No settings are needed: `vercel.json` picks the framework and the Mumbai region.
3. Deploy. The first build takes about ten minutes, most of it for downloading five years of prices slowly. Later ones take about three.

The Hobby plan is for non-commercial use, which is also what NSE's terms allow.

### Accounts

1. Create a free project at [Supabase](https://supabase.com/dashboard).
2. In its SQL editor, run each file in `supabase/migrations/`, oldest first.
3. Under Authentication, URL Configuration, set the site URL to your site's address and add `https://<your address>/auth/confirm**` to the redirect URLs.
4. In Vercel, add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the project's server-only `SUPABASE_SECRET_KEY` to the project's environment variables, then deploy again. Paper orders cannot be recorded without the secret key.
5. Connect an email service, as below. Supabase's built-in sender only writes to members of your own Supabase organization, two emails an hour, so nobody else can confirm an address or reset a password without this.

### Email

Enter the service's details in Supabase, under Authentication, Emails, SMTP Settings. They stay there: the site never needs them, so keep the password out of this repository and out of Vercel.

**Without a domain of your own**, send through Gmail:

1. Make a Gmail account just for the site. Everyone who signs up sees its address, and Supabase gets a password that opens its mailbox.
2. Turn on [2-Step Verification](https://myaccount.google.com/security) for it, then create an [app password](https://myaccount.google.com/apppasswords).
3. In Supabase, turn on custom SMTP. Both the sender email and the username are the Gmail address, the host is `smtp.gmail.com`, the port is `587`, and the password is the app password without spaces.

Gmail sends about 500 emails a day. Changing the account's password cancels the app password, so make a new one afterwards. Brevo and Resend need a domain: Brevo replaces a Gmail sender with an address of its own, and Resend writes only to you until you verify one.

**With a domain**, use any service that offers SMTP, verify the domain there and send from an address on it. Emails then come from your own name and are less likely to be taken for spam.

Supabase allows 30 emails an hour once a service is connected. Change that under Authentication, Rate Limits.

## Accounts and privacy

- Passwords go to Supabase, which stores only a hash. The session is kept in a cookie that scripts on the page cannot read.
- The database itself decides who may read a row: each table has row level security, and signed-out visitors have no rights at all.
- Deleting an account on the site deletes its profile, watchlists, saved strategies, paper portfolio and alerts with it, at once.
- Limits per person: 20 watchlists with 200 stocks on each, 50 saved strategies, 5,000 simulated orders, 500 limit requests and 100 alerts.
- A strategy that is not saved stays in the browser it was made in. Testing one sends its rules to the site, which does not keep them.

## Where things are

```
src/app                 Pages and API routes
src/components/scene    What both 3D pictures share: camera, controls, stock card
src/components/terrain  3D terrain and its flat heat map
src/components/bubbles  3D sector bubbles and their flat version
src/components/shell    Header and menu, search, themes
src/lib/market          Prices: providers, adjustments, caching, the maths behind each picture
src/lib/strategy        Strategies: what rules can say, the test engine, costs, saving, scanning
src/lib/paper           Simulated portfolios: order ledger, positions and cash checks
src/lib/alerts          In-app price alerts and their delayed-close checks
src/lib/account         Signing up, signing in, passwords
src/lib/watchlists      Reading and changing watchlists
supabase/migrations     The database: tables, rights and limits
tests                   Unit tests, browser tests, stand-in NSE server and Supabase
```

## Known limits

- NSE publishes no rate limit or uptime promise for its free server. If it goes down, the last loaded prices stay up with their timestamp.
- Exchange holidays are not known in advance. On those days the site keeps checking for new prices and shows the last close.
- NSE's server returns one price per company and day, and on some days it is a bond or warrant of that company instead of the share. Such days count as days without trading. NTPC (before 16 April 2024) and Britannia (before 6 May 2024) have so few share prices that strategy tests only use them from then on. NSE's other tools give the same bond prices, so these days cannot be filled from there.
- Returns and strategy tests do not include dividends.
- Paper fills and scanner signals use delayed daily closes, not real-time prices. Alerts are checked in the app, not delivered by email or push.
- BSE prices are not included, because no free source with suitable terms was found.

## Licences

The Archivo font is under the SIL Open Font License (`src/fonts/OFL.txt`). The sample prices are from a CC0 dataset. The candlestick charts use [TradingView Lightweight Charts™](https://github.com/tradingview/lightweight-charts) (Apache License 2.0).
