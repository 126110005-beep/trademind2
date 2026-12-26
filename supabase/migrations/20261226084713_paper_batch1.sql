-- Phase 4 batch 1: limit orders, paper risk limits, closed-position history and portfolio snapshots.
-- All prices and fills remain simulated. The server supplies delayed closing prices; browsers cannot
-- write the ledger or change another person's rows.

alter table public.paper_portfolios
  add column max_position_value numeric(20,2) not null default 25000 check (max_position_value > 0 and max_position_value <= 1000000000),
  add column daily_loss_limit numeric(20,2) not null default 5000 check (daily_loss_limit > 0 and daily_loss_limit <= 1000000000),
  add column revision bigint not null default 0;

-- request_id and requested_at make the order of backdated fills stable. Existing rows retain their
-- original ids and timestamps; sequence remains an insertion-order identifier, not an event timestamp.
alter table public.paper_orders
  add column request_id uuid,
  add column requested_at timestamptz,
  add column order_type text not null default 'market' check (order_type in ('market', 'limit')),
  add column limit_order_id uuid;
update public.paper_orders set request_id = id, requested_at = created_at;
alter table public.paper_orders alter column request_id set not null;
alter table public.paper_orders alter column requested_at set not null;
alter table public.paper_orders alter column request_id set default gen_random_uuid();
alter table public.paper_orders alter column requested_at set default now();
create unique index paper_orders_user_request_idx on public.paper_orders (user_id, request_id);
create unique index paper_orders_limit_idx on public.paper_orders (limit_order_id) where limit_order_id is not null;

-- A limit request is separate from the append-only fill ledger. Pending requests do not change cash
-- or holdings. A filled request points to exactly one fill.
create table public.paper_limit_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.paper_portfolios (user_id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9&-]{1,20}$'),
  side text not null check (side in ('buy', 'sell')),
  quantity integer not null check (quantity between 1 and 1000000),
  limit_price numeric(14,2) not null check (limit_price > 0 and limit_price <= 1000000),
  created_at timestamptz not null default now(),
  created_session date not null,
  processed_through date not null,
  status text not null default 'pending' check (status in ('pending', 'filled', 'rejected', 'cancelled')),
  fill_order_id uuid references public.paper_orders (id) on delete set null,
  fill_session date,
  rejected_session date,
  rejection_reason text,
  cancelled_at timestamptz,
  check (processed_through >= created_session)
);
comment on table public.paper_limit_orders is 'Simulated limit requests. Fills are evaluated on later delayed closes, never on real-money markets.';
create index paper_limit_orders_user_status_idx on public.paper_limit_orders (user_id, status, created_at, id);

-- Snapshots are a cache for the history UI. Risk checks never trust them: the application reconstructs
-- the baseline from the ledger and closing prices, so a missing or stale snapshot cannot change a fill.
create table public.paper_portfolio_snapshots (
  user_id uuid not null references public.paper_portfolios (user_id) on delete cascade,
  session date not null,
  cash numeric(20,2) not null,
  invested numeric(20,2) not null,
  value numeric(20,2) not null,
  realized numeric(20,2) not null default 0,
  unrealized numeric(20,2) not null default 0,
  daily_pnl numeric(20,2) not null default 0,
  primary key (user_id, session)
);

alter table public.paper_limit_orders enable row level security;
alter table public.paper_portfolio_snapshots enable row level security;
create policy "Read own paper limit orders" on public.paper_limit_orders
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own paper snapshots" on public.paper_portfolio_snapshots
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.paper_limit_orders, public.paper_portfolio_snapshots from anon, authenticated;
grant select on public.paper_limit_orders, public.paper_portfolio_snapshots to authenticated;

-- Validate a candidate against every existing fill and the candidate, in session/request order. The
-- running cash and per-symbol holdings checks also cover later manual orders: a backdated fill cannot
-- make one of those orders oversell or spend cash that is no longer available.
create function private.paper_order_problem(
  p_user_id uuid,
  p_request_id uuid,
  p_requested_at timestamptz,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_price numeric,
  p_fees numeric,
  p_gross numeric,
  p_session date
) returns text
language sql
set search_path = ''
as $$
with events as (
  select o.id, o.request_id, o.requested_at, o.session, o.symbol, o.side,
         o.quantity, o.price, o.fees, o.gross, false as candidate
  from public.paper_orders o
  where o.user_id = p_user_id
  union all
  select p_request_id, p_request_id, p_requested_at, p_session, p_symbol, p_side,
         p_quantity, p_price, p_fees, p_gross, true
),
numbered as (
  select e.*, row_number() over (order by e.session, e.requested_at, e.request_id, e.id) as rn
  from events e
),
running as (
  select n.*,
    (select initial_cash from public.paper_portfolios where user_id = p_user_id)
      + sum(case when n.side = 'buy' then -(n.gross + n.fees) else n.gross - n.fees end)
        over (order by n.rn rows between unbounded preceding and current row) as cash_after,
    sum(case when n.side = 'buy' then n.quantity else -n.quantity end)
      over (partition by n.symbol order by n.rn rows between unbounded preceding and current row) as quantity_after
  from numbered n
),
candidate as (
  select rn from numbered where candidate
),
problems as (
  select r.rn,
    case
      when r.cash_after < 0 then 'Not enough simulated cash for this buy.'
      when r.quantity_after < 0 then 'You do not hold that many simulated shares to sell.'
      when r.side = 'buy' and r.quantity_after * r.price >
        (select max_position_value from public.paper_portfolios where user_id = p_user_id)
        then 'Maximum position size exceeded for ' || r.symbol || '.'
      else null
    end as reason
  from running r cross join candidate c
  where r.rn >= c.rn
)
select reason from problems where reason is not null order by rn limit 1;
$$;

-- Insert one fill while holding the portfolio lock. The JSON result lets the limit-order wrapper mark
-- a rejected request without rolling back unrelated work. All successful fills advance revision once.
create function private.insert_paper_fill(
  p_user_id uuid,
  p_request_id uuid,
  p_requested_at timestamptz,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_price numeric,
  p_fees numeric,
  p_session date,
  p_limit_order_id uuid default null,
  p_expected_revision bigint default null,
  p_daily_pnl numeric default null,
  p_validation_problem text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_portfolio public.paper_portfolios%rowtype;
  v_limit public.paper_limit_orders%rowtype;
  v_request uuid := coalesce(p_request_id, gen_random_uuid());
  v_requested timestamptz := coalesce(p_requested_at, now());
  v_gross numeric;
  v_order uuid;
  v_existing uuid;
  v_existing_limit uuid;
  v_problem text;
  v_cash_effect numeric;
begin
  if p_user_id is null or p_symbol is null or p_symbol !~ '^[A-Z0-9&-]{1,20}$'
    or p_side is null or p_side not in ('buy', 'sell')
    or p_quantity is null or p_quantity < 1 or p_quantity > 1000000
    or p_price is null or p_price <= 0 or p_price > 1000000
    or p_fees is null or p_fees < 0 or p_fees > 1000000 or p_session is null then
    return jsonb_build_object('status', 'rejected', 'reason', 'That simulated order is not valid.');
  end if;

  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'Your paper portfolio is not ready yet.');
  end if;
  -- A retried request returns its original fill, even if the revision has since advanced.
  if p_request_id is not null then
    select o.id, o.limit_order_id into v_existing, v_existing_limit
      from public.paper_orders o where o.user_id = p_user_id and o.request_id = p_request_id;
    if found then
      if p_limit_order_id is not null and v_existing_limit is distinct from p_limit_order_id then
        return jsonb_build_object('status', 'stale');
      end if;
      return jsonb_build_object('status', 'filled', 'order_id', v_existing);
    end if;
  end if;
  if p_expected_revision is not null and v_portfolio.revision <> p_expected_revision then
    return jsonb_build_object('status', 'stale');
  end if;

  if p_limit_order_id is not null then
    select * into v_limit from public.paper_limit_orders
      where id = p_limit_order_id and user_id = p_user_id for update;
    if not found or v_limit.status <> 'pending' or v_limit.processed_through >= p_session
      or v_limit.created_session >= p_session then
      return jsonb_build_object('status', 'stale');
    end if;
    if v_limit.symbol <> p_symbol or v_limit.side <> p_side or v_limit.quantity <> p_quantity then
      return jsonb_build_object('status', 'rejected', 'reason', 'The limit order details changed; retry the check.');
    end if;
    v_request := v_limit.id;
    v_requested := v_limit.created_at;
    if (v_limit.side = 'buy' and p_price > v_limit.limit_price)
      or (v_limit.side = 'sell' and p_price < v_limit.limit_price) then
      return jsonb_build_object('status', 'rejected', 'reason', 'The limit price was not reached at this session.');
    end if;
  end if;

  if (select count(*) from public.paper_orders where user_id = p_user_id) >= 5000 then
    return jsonb_build_object('status', 'rejected', 'reason', 'An account can have up to 5,000 simulated orders.');
  end if;

  p_price := round(p_price, 2);
  p_fees := round(p_fees, 2);
  v_gross := round(p_price * p_quantity, 2);

  if p_validation_problem is not null then
    return jsonb_build_object('status', 'rejected', 'reason', p_validation_problem);
  end if;
  -- A daily-loss breach blocks new buys, not risk-reducing sells. The application supplies this value
  -- after reconstructing the baseline from the ledger and closing prices, even without a snapshot.
  if p_side = 'buy' and p_daily_pnl is not null and p_daily_pnl < -v_portfolio.daily_loss_limit then
    return jsonb_build_object('status', 'rejected', 'reason', 'Daily loss limit reached; new buys are blocked.');
  end if;

  v_problem := private.paper_order_problem(
    p_user_id, v_request, v_requested, p_symbol, p_side, p_quantity, p_price, p_fees, v_gross, p_session
  );
  if v_problem is not null then
    return jsonb_build_object('status', 'rejected', 'reason', v_problem);
  end if;

  insert into public.paper_orders (
    user_id, symbol, side, quantity, price, fees, gross, session,
    request_id, requested_at, order_type, limit_order_id
  ) values (
    p_user_id, p_symbol, p_side, p_quantity, p_price, p_fees, v_gross, p_session,
    v_request, v_requested, case when p_limit_order_id is null then 'market' else 'limit' end, p_limit_order_id
  ) returning id into v_order;

  select coalesce(sum(case when side = 'buy' then -(gross + fees) else gross - fees end), 0)
    into v_cash_effect from public.paper_orders where user_id = p_user_id;
  update public.paper_portfolios
    set cash = initial_cash + v_cash_effect, revision = revision + 1
    where user_id = p_user_id;
  return jsonb_build_object('status', 'filled', 'order_id', v_order);
end;
$$;

-- Replace the original RPC with a backward-compatible signature. Existing seven-argument callers still
-- work; the server can additionally supply idempotency, revision and reconstructed daily-loss values.
drop function public.place_paper_order(uuid, text, text, integer, numeric, numeric, date);
create function public.place_paper_order(
  p_user_id uuid,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_price numeric,
  p_fees numeric,
  p_session date,
  p_request_id uuid default null,
  p_requested_at timestamptz default null,
  p_expected_revision bigint default null,
  p_daily_pnl numeric default null,
  p_validation_problem text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_result jsonb;
  v_reason text;
  v_hint text := 'paper_order';
begin
  v_result := private.insert_paper_fill(
    p_user_id, p_request_id, p_requested_at, p_symbol, p_side, p_quantity, p_price, p_fees, p_session,
    null, p_expected_revision, p_daily_pnl, p_validation_problem
  );
  if v_result->>'status' = 'stale' then
    raise exception 'Paper portfolio changed; retry.' using errcode = 'P0001', hint = 'paper_stale';
  end if;
  if v_result->>'status' <> 'filled' then
    v_reason := coalesce(v_result->>'reason', 'The simulated order was not placed.');
    if v_reason like 'Not enough simulated cash%' then v_hint := 'paper_cash';
    elsif v_reason like 'You do not hold%' then v_hint := 'paper_holdings';
    elsif v_reason like 'An account can have up to 5,000%' then v_hint := 'paper_order_limit';
    elsif v_reason like 'Maximum position size%' then v_hint := 'paper_position_limit';
    elsif v_reason like 'Daily loss limit%' then v_hint := 'paper_daily_loss';
    end if;
    raise exception '%', v_reason using errcode = 'check_violation', hint = v_hint;
  end if;
  return (v_result->>'order_id')::uuid;
end;
$$;

-- Process one eligible limit order at a session. The wrapper and the fill share the same portfolio
-- lock and revision check, so concurrent checks cannot fill the same request twice.
create function public.process_paper_limit_order(
  p_user_id uuid,
  p_limit_order_id uuid,
  p_session date,
  p_price numeric,
  p_fees numeric,
  p_expected_revision bigint,
  p_daily_pnl numeric default null,
  p_validation_problem text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_portfolio public.paper_portfolios%rowtype;
  v_limit public.paper_limit_orders%rowtype;
  v_result jsonb;
begin
  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'error', 'reason', 'Your paper portfolio is not ready yet.'); end if;
  select * into v_limit from public.paper_limit_orders
    where id = p_limit_order_id and user_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'error', 'reason', 'Limit order not found.'); end if;
  -- Return an existing outcome before checking the revision: an identical retry must be idempotent.
  if v_limit.status <> 'pending' then
    return jsonb_build_object('status', v_limit.status, 'reason', v_limit.rejection_reason, 'order_id', v_limit.fill_order_id);
  end if;
  if v_limit.processed_through >= p_session then
    return jsonb_build_object('status', 'pending', 'reason', 'This session was already processed.');
  end if;
  if v_portfolio.revision <> p_expected_revision then return jsonb_build_object('status', 'stale'); end if;

  if p_validation_problem is not null then
    update public.paper_limit_orders set
      status = 'rejected', processed_through = p_session, rejected_session = p_session,
      rejection_reason = p_validation_problem, fill_order_id = null, fill_session = null
      where id = v_limit.id;
    update public.paper_portfolios set revision = revision + 1 where user_id = p_user_id;
    return jsonb_build_object('status', 'rejected', 'reason', p_validation_problem);
  end if;

  v_result := private.insert_paper_fill(
    p_user_id, v_limit.id, v_limit.created_at, v_limit.symbol, v_limit.side, v_limit.quantity,
    p_price, p_fees, p_session, v_limit.id, p_expected_revision, p_daily_pnl, null
  );
  if v_result->>'status' = 'filled' then
    update public.paper_limit_orders set
      status = 'filled', processed_through = p_session, fill_order_id = (v_result->>'order_id')::uuid,
      fill_session = p_session, rejected_session = null, rejection_reason = null
      where id = v_limit.id;
  elsif v_result->>'status' = 'rejected' then
    update public.paper_limit_orders set
      status = 'rejected', processed_through = p_session, rejected_session = p_session,
      rejection_reason = coalesce(v_result->>'reason', 'The simulated order was not valid.')
      where id = v_limit.id;
    update public.paper_portfolios set revision = revision + 1 where user_id = p_user_id;
  end if;
  return v_result;
end;
$$;

-- Advance a pending request over sessions on which it did not fill. The application calls this in
-- session order; no cash, holdings or fill row is changed.
create function public.advance_paper_limit_order(
  p_user_id uuid,
  p_limit_order_id uuid,
  p_session date,
  p_expected_revision bigint
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_portfolio public.paper_portfolios%rowtype;
  v_limit public.paper_limit_orders%rowtype;
begin
  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'error', 'reason', 'Your paper portfolio is not ready yet.'); end if;
  select * into v_limit from public.paper_limit_orders
    where id = p_limit_order_id and user_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'error', 'reason', 'Limit order not found.'); end if;
  if v_limit.status <> 'pending' then
    return jsonb_build_object('status', v_limit.status, 'reason', v_limit.rejection_reason, 'order_id', v_limit.fill_order_id);
  end if;
  if v_limit.processed_through >= p_session then return jsonb_build_object('status', 'pending'); end if;
  if v_portfolio.revision <> p_expected_revision then return jsonb_build_object('status', 'stale'); end if;
  update public.paper_limit_orders set processed_through = p_session where id = v_limit.id;
  update public.paper_portfolios set revision = revision + 1 where user_id = p_user_id;
  return jsonb_build_object('status', 'pending', 'processed_through', p_session);
end;
$$;

create function public.create_paper_limit_order(
  p_user_id uuid,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_limit_price numeric,
  p_created_session date,
  p_expected_revision bigint default null,
  p_request_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_portfolio public.paper_portfolios%rowtype;
  v_limit public.paper_limit_orders%rowtype;
begin
  if p_user_id is null or p_symbol is null or p_symbol !~ '^[A-Z0-9&-]{1,20}$'
    or p_side is null or p_side not in ('buy', 'sell') or p_quantity is null or p_quantity < 1
    or p_quantity > 1000000 or p_limit_price is null or p_limit_price <= 0 or p_limit_price > 1000000
    or p_created_session is null then
    return jsonb_build_object('status', 'rejected', 'reason', 'That simulated limit order is not valid.');
  end if;
  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then return jsonb_build_object('status', 'error', 'reason', 'Your paper portfolio is not ready yet.'); end if;
  if p_request_id is not null then
    select * into v_limit from public.paper_limit_orders where id = p_request_id and user_id = p_user_id;
    if found then
      return jsonb_build_object('status', v_limit.status, 'reason', v_limit.rejection_reason, 'order', to_jsonb(v_limit));
    end if;
  end if;
  if p_expected_revision is not null and v_portfolio.revision <> p_expected_revision then
    return jsonb_build_object('status', 'stale');
  end if;
  if (select count(*) from public.paper_limit_orders where user_id = p_user_id) >= 500 then
    return jsonb_build_object('status', 'rejected', 'reason', 'An account can have up to 500 limit orders.');
  end if;
  insert into public.paper_limit_orders (
    id, user_id, symbol, side, quantity, limit_price, created_session, processed_through
  ) values (
    coalesce(p_request_id, gen_random_uuid()), p_user_id, p_symbol, p_side, p_quantity,
    round(p_limit_price, 2), p_created_session, p_created_session
  ) returning * into v_limit;
  update public.paper_portfolios set revision = revision + 1 where user_id = p_user_id;
  return jsonb_build_object('status', 'pending', 'order', to_jsonb(v_limit));
end;
$$;

create function public.cancel_paper_limit_order(
  p_limit_order_id uuid,
  p_expected_revision bigint default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_portfolio public.paper_portfolios%rowtype;
  v_limit public.paper_limit_orders%rowtype;
begin
  if v_user is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  select * into v_portfolio from public.paper_portfolios where user_id = v_user for update;
  if not found then raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found'; end if;
  if p_expected_revision is not null and v_portfolio.revision <> p_expected_revision then
    raise exception 'Paper portfolio changed; retry.' using errcode = 'P0001', hint = 'paper_stale';
  end if;
  select * into v_limit from public.paper_limit_orders where id = p_limit_order_id and user_id = v_user for update;
  if not found or v_limit.status <> 'pending' then
    raise exception 'Only a pending limit order can be cancelled.' using errcode = 'check_violation', hint = 'paper_limit_state';
  end if;
  update public.paper_limit_orders set status = 'cancelled', cancelled_at = now() where id = v_limit.id;
  update public.paper_portfolios set revision = revision + 1 where user_id = v_user;
end;
$$;

create function public.update_paper_risk_settings(
  p_max_position_value numeric,
  p_daily_loss_limit numeric,
  p_expected_revision bigint default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_portfolio public.paper_portfolios%rowtype;
begin
  if v_user is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if p_max_position_value is null or p_max_position_value <= 0 or p_max_position_value > 1000000000
    or p_daily_loss_limit is null or p_daily_loss_limit <= 0 or p_daily_loss_limit > 1000000000 then
    raise exception 'Enter positive risk limits.' using errcode = 'check_violation', hint = 'paper_risk';
  end if;
  select * into v_portfolio from public.paper_portfolios where user_id = v_user for update;
  if not found then raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found'; end if;
  if p_expected_revision is not null and v_portfolio.revision <> p_expected_revision then
    raise exception 'Paper portfolio changed; retry.' using errcode = 'P0001', hint = 'paper_stale';
  end if;
  update public.paper_portfolios set
    max_position_value = round(p_max_position_value, 2), daily_loss_limit = round(p_daily_loss_limit, 2),
    revision = revision + 1
    where user_id = v_user;
end;
$$;

-- Replace a user's snapshot cache in one locked transaction. The trading revision is deliberately not
-- changed: snapshots are derived data, not another order execution.
create function public.record_paper_snapshots(
  p_user_id uuid,
  p_expected_revision bigint,
  p_snapshots jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_portfolio public.paper_portfolios%rowtype;
begin
  select * into v_portfolio from public.paper_portfolios where user_id = p_user_id for update;
  if not found then raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found'; end if;
  if v_portfolio.revision <> p_expected_revision then
    raise exception 'Paper portfolio changed; retry.' using errcode = 'P0001', hint = 'paper_stale';
  end if;
  delete from public.paper_portfolio_snapshots where user_id = p_user_id;
  insert into public.paper_portfolio_snapshots (user_id, session, cash, invested, value, realized, unrealized, daily_pnl)
  select p_user_id, x.session, x.cash, x.invested, x.value, x.realized, x.unrealized, x.daily_pnl
  from jsonb_to_recordset(p_snapshots) as x(
    session date, cash numeric, invested numeric, value numeric, realized numeric, unrealized numeric, daily_pnl numeric
  );
end;
$$;

-- Reset clears every kind of paper state while preserving the person's risk preferences.
drop function public.reset_paper_portfolio();
create function public.reset_paper_portfolio() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_portfolio public.paper_portfolios%rowtype;
begin
  if v_user is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  select * into v_portfolio from public.paper_portfolios where user_id = v_user for update;
  if not found then raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found'; end if;
  delete from public.paper_limit_orders where user_id = v_user;
  delete from public.paper_portfolio_snapshots where user_id = v_user;
  delete from public.paper_orders where user_id = v_user;
  update public.paper_portfolios set cash = initial_cash, revision = revision + 1 where user_id = v_user;
end;
$$;

revoke execute on function private.paper_order_problem(uuid, uuid, timestamptz, text, text, integer, numeric, numeric, numeric, date) from public, anon, authenticated;
revoke execute on function private.insert_paper_fill(uuid, uuid, timestamptz, text, text, integer, numeric, numeric, date, uuid, bigint, numeric, text) from public, anon, authenticated;
revoke execute on function public.place_paper_order(uuid, text, text, integer, numeric, numeric, date, uuid, timestamptz, bigint, numeric, text) from public, anon, authenticated;
revoke execute on function public.process_paper_limit_order(uuid, uuid, date, numeric, numeric, bigint, numeric, text) from public, anon, authenticated;
revoke execute on function public.advance_paper_limit_order(uuid, uuid, date, bigint) from public, anon, authenticated;
revoke execute on function public.create_paper_limit_order(uuid, text, text, integer, numeric, date, bigint, uuid) from public, anon, authenticated;
revoke execute on function public.cancel_paper_limit_order(uuid, bigint) from public, anon;
revoke execute on function public.update_paper_risk_settings(numeric, numeric, bigint) from public, anon;
revoke execute on function public.record_paper_snapshots(uuid, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.reset_paper_portfolio() from public, anon;

grant execute on function public.place_paper_order(uuid, text, text, integer, numeric, numeric, date, uuid, timestamptz, bigint, numeric, text) to service_role;
grant execute on function public.process_paper_limit_order(uuid, uuid, date, numeric, numeric, bigint, numeric, text) to service_role;
grant execute on function public.advance_paper_limit_order(uuid, uuid, date, bigint) to service_role;
grant execute on function public.create_paper_limit_order(uuid, text, text, integer, numeric, date, bigint, uuid) to service_role;
grant execute on function public.record_paper_snapshots(uuid, bigint, jsonb) to service_role;
grant execute on function public.cancel_paper_limit_order(uuid, bigint) to authenticated;
grant execute on function public.update_paper_risk_settings(numeric, numeric, bigint) to authenticated;
grant execute on function public.reset_paper_portfolio() to authenticated;
