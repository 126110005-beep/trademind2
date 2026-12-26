-- Phase 4 batch 2: opt-in, page-independent paper strategy automation.
--
-- A saved strategy has no automation row until its owner explicitly enables it. Activation periods
-- are historical intervals: a catch-up can never fill a signal from before enablement or during a
-- pause/stop. The cursor is the last fill session handled, not the last signal close. All automated
-- fills use the existing paper risk function and a deterministic request id.

create table public.strategy_automation_state (
  strategy_id uuid primary key references public.strategies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'stopped' check (status in ('enabled', 'paused', 'stopped')),
  starts_at timestamptz not null default now(),
  -- Last fill session handled. Null means that this activation has not handled a fill session yet.
  cursor_session date,
  updated_at timestamptz not null default now()
);
comment on table public.strategy_automation_state is 'Current opt-in automation state for one saved strategy.';

create table public.strategy_automation_periods (
  id uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.strategies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('enabled', 'paused', 'stopped')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  check (ends_at is null or ends_at >= starts_at)
);
comment on table public.strategy_automation_periods is 'Half-open [starts_at, ends_at) activation intervals used to reject backdated automation.';
create unique index strategy_automation_one_open_period on public.strategy_automation_periods (strategy_id) where ends_at is null;
create index strategy_automation_periods_history_idx on public.strategy_automation_periods (strategy_id, starts_at);

create table public.strategy_automation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  strategy_id uuid not null references public.strategies (id) on delete cascade,
  -- One daily occurrence per strategy. A terminal failed/skipped run can be retried as a new attempt.
  occurrence date not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'skipped', 'stopped')),
  attempt integer not null default 1 check (attempt > 0),
  scheduled_for timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  lease_expires_at timestamptz,
  cursor_from date,
  cursor_to date,
  created_at timestamptz not null default now(),
  unique (user_id, strategy_id, occurrence)
);
comment on table public.strategy_automation_runs is 'Idempotent daily run claims, leases and processing cursors.';
create unique index strategy_automation_one_active_run on public.strategy_automation_runs (user_id, strategy_id) where status in ('queued', 'running');
create index strategy_automation_runs_user_idx on public.strategy_automation_runs (user_id, created_at, id);

create table public.strategy_automation_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.strategy_automation_runs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  strategy_id uuid not null references public.strategies (id) on delete cascade,
  kind text not null,
  status text not null,
  session date,
  signal_session date,
  request_id uuid,
  order_id uuid references public.paper_orders (id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
comment on table public.strategy_automation_events is 'Private execution and skip logs; reasons never contain credentials.';
create index strategy_automation_events_user_idx on public.strategy_automation_events (user_id, created_at, id);
create index strategy_automation_events_run_idx on public.strategy_automation_events (run_id, id);

-- Link automated fills to their strategy/run without changing the append-only ledger. Manual orders
-- keep both automation columns null. The signal key is a second, database-level duplicate barrier.
alter table public.paper_orders
  add column automation_strategy_id uuid references public.strategies (id) on delete set null,
  add column automation_run_id uuid references public.strategy_automation_runs (id) on delete set null,
  add column automation_signal_session date;
create index paper_orders_automation_strategy_idx on public.paper_orders (automation_strategy_id) where automation_strategy_id is not null;
create unique index paper_orders_automation_signal_idx on public.paper_orders
  (automation_strategy_id, automation_signal_session, symbol, side) where automation_strategy_id is not null;

alter table public.strategy_automation_state enable row level security;
alter table public.strategy_automation_periods enable row level security;
alter table public.strategy_automation_runs enable row level security;
alter table public.strategy_automation_events enable row level security;

create policy "Read own automation state" on public.strategy_automation_state
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own automation periods" on public.strategy_automation_periods
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own automation runs" on public.strategy_automation_runs
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own automation events" on public.strategy_automation_events
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.strategy_automation_state, public.strategy_automation_periods,
  public.strategy_automation_runs, public.strategy_automation_events from anon, authenticated;
grant select on public.strategy_automation_state, public.strategy_automation_periods,
  public.strategy_automation_runs, public.strategy_automation_events to authenticated;
grant all on public.strategy_automation_state, public.strategy_automation_periods,
  public.strategy_automation_runs, public.strategy_automation_events to service_role;

-- The owner changes state through this function. Repeating the same state is an idempotent no-op.
-- A transition preserves the cursor; the new activation interval prevents old signals being replayed.
create function public.set_strategy_automation(p_strategy_id uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_state public.strategy_automation_state%rowtype;
  v_now timestamptz := now();
begin
  if p_status not in ('enabled', 'paused', 'stopped') then
    raise exception 'Unknown automation state.' using errcode = 'check_violation';
  end if;
  select user_id into v_owner from public.strategies where id = p_strategy_id for update;
  if not found or v_owner <> (select auth.uid()) then
    raise exception 'Strategy not found.' using errcode = 'P0002';
  end if;

  select * into v_state from public.strategy_automation_state
    where strategy_id = p_strategy_id for update;
  if found and v_state.status = p_status then
    return jsonb_build_object('status', v_state.status, 'cursor_session', v_state.cursor_session);
  end if;

  update public.strategy_automation_periods set ends_at = v_now
    where strategy_id = p_strategy_id and ends_at is null;
  insert into public.strategy_automation_periods (strategy_id, user_id, status, starts_at)
  values (p_strategy_id, v_owner, p_status, v_now);

  insert into public.strategy_automation_state (strategy_id, user_id, status, starts_at, cursor_session, updated_at)
  values (p_strategy_id, v_owner, p_status, v_now, v_state.cursor_session, v_now)
  on conflict (strategy_id) do update set
    user_id = excluded.user_id,
    status = excluded.status,
    starts_at = excluded.starts_at,
    updated_at = excluded.updated_at;

  return jsonb_build_object('status', p_status, 'cursor_session', v_state.cursor_session);
end;
$$;
revoke execute on function public.set_strategy_automation(uuid, text) from public, anon;
grant execute on function public.set_strategy_automation(uuid, text) to authenticated, service_role;

-- Changing rules is a safety boundary: automation stops and the cursor is preserved. The owner can
-- explicitly enable the revised strategy again; old signals cannot be replayed with new rules.
create function private.stop_automation_on_rules_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.rules is distinct from old.rules then
    update public.strategy_automation_periods set ends_at = now()
      where strategy_id = old.id and ends_at is null;
    if exists (select 1 from public.strategy_automation_state where strategy_id = old.id) then
      insert into public.strategy_automation_periods (strategy_id, user_id, status, starts_at)
      values (old.id, old.user_id, 'stopped', now());
      update public.strategy_automation_state set
        status = 'stopped', starts_at = now(), updated_at = now()
      where strategy_id = old.id;
    end if;
    update public.strategy_automation_runs set
      status = 'stopped', finished_at = now(), lease_expires_at = null
    where strategy_id = old.id and status in ('queued', 'running');
  end if;
  return new;
end;
$$;
revoke execute on function private.stop_automation_on_rules_change() from public, anon, authenticated;
create trigger stop_automation_on_rules_change after update of rules on public.strategies
  for each row execute function private.stop_automation_on_rules_change();

-- Atomically claim one daily run. The advisory lock serializes claims for a strategy; the partial
-- unique index also prevents a second live run on another occurrence. Expired leases are recoverable.
create function public.claim_strategy_automation_run(
  p_user_id uuid,
  p_strategy_id uuid,
  p_occurrence date,
  p_scheduled_for timestamptz
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_run public.strategy_automation_runs%rowtype;
  v_active public.strategy_automation_runs%rowtype;
  v_cursor date;
begin
  if not exists (select 1 from public.strategies where id = p_strategy_id and user_id = p_user_id) then
    return jsonb_build_object('claimed', false, 'reason', 'Strategy not found');
  end if;
  if not exists (
    select 1 from public.strategy_automation_state
    where strategy_id = p_strategy_id and user_id = p_user_id and status = 'enabled'
  ) then
    return jsonb_build_object('claimed', false, 'reason', 'Strategy is not enabled');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text || ':' || p_strategy_id::text));
  select cursor_session into v_cursor from public.strategy_automation_state
    where strategy_id = p_strategy_id and user_id = p_user_id;

  update public.strategy_automation_runs set status = 'failed', finished_at = now(), lease_expires_at = null
    where user_id = p_user_id and strategy_id = p_strategy_id
      and status in ('queued', 'running') and lease_expires_at <= now();

  select * into v_active from public.strategy_automation_runs
    where user_id = p_user_id and strategy_id = p_strategy_id
      and status in ('queued', 'running') and lease_expires_at > now()
    limit 1 for update;
  if found then
    return jsonb_build_object('claimed', false, 'reason', 'already_running', 'run_id', v_active.id);
  end if;

  select * into v_run from public.strategy_automation_runs
    where user_id = p_user_id and strategy_id = p_strategy_id and occurrence = p_occurrence
    for update;
  if found and v_run.status = 'succeeded' then
    return jsonb_build_object('claimed', false, 'reason', 'already_succeeded', 'run_id', v_run.id);
  end if;

  if found then
    update public.strategy_automation_runs set
      status = 'running', attempt = attempt + 1, scheduled_for = p_scheduled_for,
      started_at = now(), finished_at = null, lease_expires_at = now() + interval '1 hour',
      cursor_from = v_cursor, cursor_to = null
    where id = v_run.id returning * into v_run;
  else
    insert into public.strategy_automation_runs (
      user_id, strategy_id, occurrence, status, attempt, scheduled_for, started_at,
      lease_expires_at, cursor_from
    ) values (
      p_user_id, p_strategy_id, p_occurrence, 'running', 1, p_scheduled_for, now(),
      now() + interval '1 hour', v_cursor
    ) returning * into v_run;
  end if;

  return jsonb_build_object('claimed', true, 'run_id', v_run.id, 'attempt', v_run.attempt);
exception when unique_violation then
  return jsonb_build_object('claimed', false, 'reason', 'already_running');
end;
$$;
revoke execute on function public.claim_strategy_automation_run(uuid, uuid, date, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_strategy_automation_run(uuid, uuid, date, timestamptz) to service_role;

create function public.finish_strategy_automation_run(
  p_run_id uuid,
  p_user_id uuid,
  p_status text,
  p_cursor_to date default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_run public.strategy_automation_runs%rowtype;
  v_owner uuid;
begin
  if p_status not in ('succeeded', 'failed', 'skipped', 'stopped') then
    raise exception 'Unknown run result.' using errcode = 'check_violation';
  end if;
  select * into v_run from public.strategy_automation_runs where id = p_run_id;
  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'Run not found');
  end if;
  select user_id into v_owner from public.strategies where id = v_run.strategy_id for update;
  if v_owner is distinct from p_user_id or v_run.user_id is distinct from p_user_id then
    return jsonb_build_object('status', 'error', 'reason', 'Run not found');
  end if;
  select * into v_run from public.strategy_automation_runs where id = p_run_id for update;
  if v_run.status in ('succeeded', 'failed', 'skipped', 'stopped') then
    return jsonb_build_object('status', v_run.status, 'run_id', v_run.id, 'cursor_to', v_run.cursor_to);
  end if;

  update public.strategy_automation_runs set
    status = p_status, finished_at = now(), lease_expires_at = null,
    cursor_to = coalesce(p_cursor_to, cursor_to)
  where id = v_run.id returning * into v_run;

  if p_cursor_to is not null then
    update public.strategy_automation_state set
      cursor_session = case
        when cursor_session is null or cursor_session < p_cursor_to then p_cursor_to
        else cursor_session
      end,
      updated_at = now()
    where strategy_id = v_run.strategy_id and user_id = p_user_id;
  end if;
  return jsonb_build_object('status', p_status, 'run_id', v_run.id, 'cursor_to', v_run.cursor_to);
end;
$$;
revoke execute on function public.finish_strategy_automation_run(uuid, uuid, text, date) from public, anon, authenticated;
grant execute on function public.finish_strategy_automation_run(uuid, uuid, text, date) to service_role;

-- Event writes are checked against the run owner as well as the supplied user/strategy. This keeps
-- one user's scheduler invocation from writing another user's execution log.
create function public.record_strategy_automation_event(
  p_run_id uuid,
  p_user_id uuid,
  p_strategy_id uuid,
  p_kind text,
  p_status text,
  p_session date default null,
  p_signal_session date default null,
  p_request_id uuid default null,
  p_order_id uuid default null,
  p_reason text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_run public.strategy_automation_runs%rowtype;
begin
  select * into v_run from public.strategy_automation_runs
    where id = p_run_id and user_id = p_user_id and strategy_id = p_strategy_id;
  if not found then
    raise exception 'Run not found.' using errcode = 'P0002';
  end if;
  if p_order_id is not null and not exists (
    select 1 from public.paper_orders o where o.id = p_order_id and o.user_id = v_run.user_id
  ) then
    raise exception 'Order not found for this run owner.' using errcode = 'P0002';
  end if;
  insert into public.strategy_automation_events (
    run_id, user_id, strategy_id, kind, status, session, signal_session, request_id, order_id, reason
  ) values (
    v_run.id, v_run.user_id, v_run.strategy_id, p_kind, p_status,
    p_session, p_signal_session, p_request_id, p_order_id, p_reason
  );
end;
$$;
revoke execute on function public.record_strategy_automation_event(uuid, uuid, uuid, text, text, date, date, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_strategy_automation_event(uuid, uuid, uuid, text, text, date, date, uuid, uuid, text) to service_role;

-- The only automated path into the paper ledger. It verifies ownership, a live run, current enabled
-- state, and one continuous enabled interval covering both the signal close and the next-open fill.
-- Existing request ids return their original fill; a different strategy can never claim them.
create function public.place_strategy_automation_order(
  p_run_id uuid,
  p_user_id uuid,
  p_strategy_id uuid,
  p_request_id uuid,
  p_signal_session date,
  p_fill_session date,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_price numeric,
  p_fees numeric,
  p_requested_at timestamptz,
  p_expected_revision bigint,
  p_daily_pnl numeric default null,
  p_validation_problem text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_state public.strategy_automation_state%rowtype;
  v_run public.strategy_automation_runs%rowtype;
  v_portfolio public.paper_portfolios%rowtype;
  v_existing public.paper_orders%rowtype;
  v_result jsonb;
  v_order uuid;
  v_signal_close timestamptz := (p_signal_session::timestamp + time '15:30') at time zone 'Asia/Kolkata';
  v_fill_open timestamptz := (p_fill_session::timestamp + time '09:15') at time zone 'Asia/Kolkata';
begin
  if p_signal_session is null or p_fill_session is null or p_fill_session <= p_signal_session then
    return jsonb_build_object('status', 'error', 'reason', 'The signal session must precede the fill session.');
  end if;
  if p_requested_at is null or v_signal_close > now() or v_fill_open > now() or p_requested_at < v_fill_open then
    return jsonb_build_object('status', 'error', 'reason', 'A future or backdated request was refused.');
  end if;

  -- Lock the strategy before its state so a pause or rules edit cannot race a new fill.
  select user_id into v_owner from public.strategies where id = p_strategy_id for update;
  if not found or v_owner is distinct from p_user_id then
    return jsonb_build_object('status', 'error', 'reason', 'Strategy not found.');
  end if;
  select * into v_run from public.strategy_automation_runs
    where id = p_run_id and user_id = p_user_id and strategy_id = p_strategy_id for update;
  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'Run not found.');
  end if;
  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'Your paper portfolio is not ready yet.');
  end if;

  -- Idempotent retries return the original fill even if the run or revision has advanced. The
  -- automation key also protects against a changed request id for the same signal.
  select * into v_existing from public.paper_orders
    where user_id = p_user_id and request_id = p_request_id;
  if not found then
    select * into v_existing from public.paper_orders
      where user_id = p_user_id and automation_strategy_id = p_strategy_id
        and automation_signal_session = p_signal_session and symbol = p_symbol and side = p_side;
  end if;
  if found then
    if v_existing.automation_strategy_id is distinct from p_strategy_id
      or v_existing.automation_signal_session is distinct from p_signal_session
      or v_existing.session is distinct from p_fill_session
      or v_existing.symbol is distinct from p_symbol or v_existing.side is distinct from p_side then
      return jsonb_build_object('status', 'error', 'reason', 'The request id belongs to a different automation order.');
    end if;
    return jsonb_build_object('status', 'filled', 'order_id', v_existing.id, 'duplicate', true);
  end if;

  select * into v_state from public.strategy_automation_state
    where strategy_id = p_strategy_id and user_id = p_user_id for update;
  if not found or v_state.status <> 'enabled' then
    return jsonb_build_object('status', 'skipped', 'reason', 'Strategy is not enabled.');
  end if;
  if v_run.status <> 'running' or v_run.lease_expires_at is null or v_run.lease_expires_at <= now() then
    return jsonb_build_object('status', 'stale', 'reason', 'The automation run is not active.');
  end if;
  if v_state.cursor_session is not null and p_fill_session <= v_state.cursor_session then
    return jsonb_build_object('status', 'skipped', 'reason', 'The fill session was already processed.');
  end if;
  if not exists (
    select 1 from public.strategy_automation_periods p
    where p.strategy_id = p_strategy_id and p.user_id = p_user_id and p.status = 'enabled'
      and p.starts_at <= v_signal_close and (p.ends_at is null or p.ends_at > v_signal_close)
      and p.starts_at <= v_fill_open and (p.ends_at is null or p.ends_at > v_fill_open)
  ) then
    return jsonb_build_object('status', 'skipped', 'reason', 'Strategy was not continuously enabled for the signal and fill.');
  end if;

  v_result := private.insert_paper_fill(
    p_user_id, p_request_id, p_requested_at, p_symbol, p_side, p_quantity, p_price, p_fees, p_fill_session,
    null, p_expected_revision, p_daily_pnl, p_validation_problem
  );
  if v_result->>'status' = 'filled' then
    v_order := (v_result->>'order_id')::uuid;
    update public.paper_orders set
      automation_strategy_id = p_strategy_id,
      automation_run_id = p_run_id,
      automation_signal_session = p_signal_session
    where id = v_order and user_id = p_user_id;
    if not found then
      raise exception 'The automated fill could not be linked.' using errcode = 'P0001';
    end if;
  end if;
  return v_result;
end;
$$;
revoke execute on function public.place_strategy_automation_order(uuid, uuid, uuid, uuid, date, date, text, text, integer, numeric, numeric, timestamptz, bigint, numeric, text) from public, anon, authenticated;
grant execute on function public.place_strategy_automation_order(uuid, uuid, uuid, uuid, date, date, text, text, integer, numeric, numeric, timestamptz, bigint, numeric, text) to service_role;
