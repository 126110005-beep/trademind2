# Paper strategy automation

Batch 2 is implemented in PR #10. Its database migration is applied to hosted Supabase; the application code and cron entry are on the PR #10 branch and are not promoted to production by this change. Automation remains disabled until an owner enables it on a saved strategy.

## What the runner does

- Automation is off until the owner enables it on a saved strategy. Pause, resume, and stop are owner-only.
- A run is claimed once per strategy per IST calendar day. Leases and deterministic request ids prevent duplicate work after retries or overlapping scheduler deliveries.
- The runner does not need a browser page or a user session. It uses the server-only Supabase service key and a scheduler secret.
- Signals are evaluated at a session's close and filled at the next session's opening price. The latest close is never used as a same-close fill. Catch-up is processed in session order.
- Sample, intraday, future, and stale market snapshots are refused. A missing opening price or a risk rejection is logged instead of being filled from a carried-forward price.
- The existing paper cash, holdings, maximum-position, and daily-loss checks run immediately before every automated fill.
- Activation intervals prevent fills from before enablement or during paused/stopped periods. Changing saved rules stops automation until it is explicitly enabled again.

## Hosted migration and scheduler setup

The migration `supabase/migrations/20261226104402_paper_automation.sql` was applied to hosted Supabase as recorded version `20261226104402`, name `paper_automation`. The local filename and hosted version match, and the local and hosted SQL have the same length and MD5. Batch 1 (`20261226084713_paper_batch1`) was not rerun.

`CRON_SECRET` is configured in Vercel Production. Vercel cron sends an authenticated **GET** request to `/api/automation/run` with `Authorization: Bearer <secret>` and no body. POST remains available as a local compatibility alias; neither form accepts a caller-supplied user id. `AUTOMATION_SCHEDULER_SECRET` is an alternative for a custom local sender, but Vercel cron uses `CRON_SECRET` for its automatic Bearer header.

The existing Vercel Supabase variables are `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`. Obtain them from the hosted Supabase project's API settings; the secret key must remain server-only. `CRON_SECRET` is a newly generated random secret, not a Supabase value. No secret values are stored in this document.

The daily weekday schedule is `0 14 * * 1-5` in `vercel.json`: 14:00 UTC (19:30 IST). Vercel Hobby may run it at any time within that hour, so the possible execution window is 14:00–14:59 UTC (19:30–20:29 IST). The code's end-of-day readiness cutoff is 19:00 IST (`EOD_READY_MINUTE` in `src/lib/market/calendar.ts`), and `automationMarketSkip` also refuses runs before that cutoff or when the latest closing session is stale. The entire possible Hobby execution window is after the cutoff; a missing or not-yet-refreshed current close still causes a skip rather than a trade. Vercel's weekday cron does not know market holidays: on a weekday without a current market close, the runner explicitly refuses a previous-day snapshot.

The entry in `vercel.json` is:

```json
{
  "crons": [
    { "path": "/api/automation/run", "schedule": "0 14 * * 1-5" }
  ]
}
```

Free plans can limit scheduled function invocations or skip runs. The runner keeps skip reasons when a run is attempted; a platform-skipped invocation may not produce an application log. Missed sessions are caught up in date order on a later successful run, never by trading on stale data.
