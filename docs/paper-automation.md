# Paper strategy automation

Batch 2 is implemented locally but is not deployed or activated by this change.

## What the runner does

- Automation is off until the owner enables it on a saved strategy. Pause, resume, and stop are owner-only.
- A run is claimed once per strategy per IST calendar day. Leases and deterministic request ids prevent duplicate work after retries or overlapping scheduler deliveries.
- The runner does not need a browser page or a user session. It uses the server-only Supabase service key and a scheduler secret.
- Signals are evaluated at a session's close and filled at the next session's opening price. The latest close is never used as a same-close fill. Catch-up is processed in session order.
- Sample, intraday, future, and stale market snapshots are refused. A missing opening price or a risk rejection is logged instead of being filled from a carried-forward price.
- The existing paper cash, holdings, maximum-position, and daily-loss checks run immediately before every automated fill.
- Activation intervals prevent fills from before enablement or during paused/stopped periods. Changing saved rules stops automation until it is explicitly enabled again.

## Activation requiring approval

The migration `supabase/migrations/20261227010000_paper_automation.sql` has only been exercised in local PGlite tests. It has **not** been applied to hosted Supabase.

After approval, apply that migration and set `CRON_SECRET` as a server-only environment variable. Vercel cron sends an authenticated **GET** request to `/api/automation/run` with `Authorization: Bearer <secret>` and no body. POST remains available as a local compatibility alias; neither form accepts a caller-supplied user id.

The intended schedule is `0 14 * * 1-5` (14:00 UTC, 19:30 IST on weekdays), after the market history's 19:00 IST end-of-day readiness point. Vercel's weekday cron does not know market holidays: on a weekday without a current market close, the runner explicitly refuses a previous-day snapshot. A scheduler entry has deliberately **not** been added to `vercel.json` in this change. If approved later, the entry is:

```json
{
  "crons": [
    { "path": "/api/automation/run", "schedule": "0 14 * * 1-5" }
  ]
}
```

Free plans can limit scheduled function invocations or skip runs. The runner keeps skip reasons when a run is attempted; a platform-skipped invocation may not produce an application log. Missed sessions are caught up in date order on a later successful run, never by trading on stale data.
