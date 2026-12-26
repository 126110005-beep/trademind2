-- Phase 4: simulated portfolios, their order ledger, and in-app price alerts.
--
-- Orders are never sent to a broker. The ledger is append-only: positions are calculated from it,
-- and the two security-definer functions below are the only way to change cash or add an order.

create table public.paper_portfolios (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  initial_cash numeric(20,2) not null default 100000 check (initial_cash > 0),
  cash numeric(20,2) not null default 100000 check (cash >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.paper_portfolios is 'One simulated cash account per person. No real money or broker is involved.';

create table public.paper_orders (
  id uuid primary key default gen_random_uuid(),
  sequence bigint generated always as identity unique,
  user_id uuid not null default auth.uid() references public.paper_portfolios (user_id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9&-]{1,20}$'),
  side text not null check (side in ('buy', 'sell')),
  quantity integer not null check (quantity between 1 and 1000000),
  price numeric(14,2) not null check (price > 0 and price <= 1000000),
  fees numeric(14,2) not null check (fees >= 0 and fees <= 1000000),
  gross numeric(20,2) not null check (gross > 0 and gross = round(quantity * price, 2)),
  session date not null,
  created_at timestamptz not null default now()
);
comment on column public.paper_orders.fees is 'Estimated transaction charges; the execution price already includes any slippage.';
comment on column public.paper_orders.session is 'The market session whose closing price was used for this simulated fill.';
create index paper_orders_user_symbol_idx on public.paper_orders (user_id, symbol, sequence);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9&-]{1,20}$'),
  direction text not null check (direction in ('above', 'below')),
  target_price numeric(14,2) not null check (target_price > 0 and target_price <= 1000000),
  enabled boolean not null default true,
  triggered_at timestamptz,
  triggered_price numeric(14,2),
  triggered_session date,
  created_at timestamptz not null default now(),
  check (triggered_at is null or (triggered_price is not null and triggered_session is not null))
);
comment on table public.alerts is 'In-app alerts evaluated against delayed daily closes when the alerts page checks them.';
create index alerts_user_active_idx on public.alerts (user_id, enabled, triggered_at);

-- Existing accounts get a portfolio too. The trigger covers accounts created after this migration.
insert into public.paper_portfolios (user_id)
select id from public.profiles
on conflict (user_id) do nothing;

create function private.create_paper_portfolio() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.paper_portfolios (user_id) values (new.id);
  return new;
end;
$$;
revoke execute on function private.create_paper_portfolio() from public, anon, authenticated;
create trigger paper_portfolio_for_profile after insert on public.profiles
  for each row execute function private.create_paper_portfolio();

create trigger touch_paper_portfolio_updated_at before update on public.paper_portfolios
  for each row execute function private.touch_updated_at();

alter table public.paper_portfolios enable row level security;
alter table public.paper_orders enable row level security;
alter table public.alerts enable row level security;

create policy "Read own paper portfolio" on public.paper_portfolios
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Read own paper orders" on public.paper_orders
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Read own alerts" on public.alerts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Create own alerts" on public.alerts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Change own alerts" on public.alerts
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Delete own alerts" on public.alerts
  for delete to authenticated using (user_id = (select auth.uid()));

-- Column privileges keep ids, owners, order values and trigger timestamps under the server's control.
revoke all on public.paper_portfolios, public.paper_orders, public.alerts from anon, authenticated;
grant select on public.paper_portfolios, public.paper_orders to authenticated;
grant select, insert (symbol, direction, target_price), update (enabled, triggered_at, triggered_price, triggered_session), delete on public.alerts to authenticated;

-- Lock the portfolio while checking cash and holdings. Two simultaneous orders therefore cannot
-- both spend the same cash or sell the same shares. Only the server's service role can execute
-- this function: a signed-in browser must not be able to choose its own fill price or session.
create function public.place_paper_order(
  p_user_id uuid,
  p_symbol text,
  p_side text,
  p_quantity integer,
  p_price numeric,
  p_fees numeric,
  p_session date
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := p_user_id;
  v_portfolio public.paper_portfolios%rowtype;
  v_gross numeric;
  v_held integer;
  v_order uuid;
begin
  if v_user is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  if p_side is null or p_side not in ('buy', 'sell') or p_quantity is null or p_quantity < 1 or p_quantity > 1000000 then
    raise exception 'That simulated order is not valid.' using errcode = 'check_violation', hint = 'paper_order';
  end if;
  if p_symbol is null or p_symbol !~ '^[A-Z0-9&-]{1,20}$' or p_price is null or p_price <= 0 or p_price > 1000000
    or p_fees is null or p_fees < 0 or p_fees > 1000000 or p_session is null then
    raise exception 'That simulated order is not valid.' using errcode = 'check_violation', hint = 'paper_order';
  end if;

  select * into v_portfolio from public.paper_portfolios where user_id = v_user for update;
  if not found then
    raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found';
  end if;
  if (select count(*) from public.paper_orders where user_id = v_user) >= 5000 then
    raise exception 'An account can have up to 5,000 simulated orders.' using errcode = 'check_violation', hint = 'paper_order_limit';
  end if;

  p_price := round(p_price, 2);
  p_fees := round(p_fees, 2);
  v_gross := round(p_price * p_quantity, 2);

  if p_side = 'buy' then
    if v_portfolio.cash < v_gross + p_fees then
      raise exception 'Not enough simulated cash for this buy.' using errcode = 'check_violation', hint = 'paper_cash';
    end if;
    update public.paper_portfolios set cash = cash - (v_gross + p_fees) where user_id = v_user;
  else
    select coalesce(sum(case when side = 'buy' then quantity else -quantity end), 0)::integer
      into v_held from public.paper_orders where user_id = v_user and symbol = p_symbol;
    if v_held < p_quantity then
      raise exception 'You do not hold that many simulated shares to sell.' using errcode = 'check_violation', hint = 'paper_holdings';
    end if;
    if p_fees > v_gross or v_portfolio.cash + v_gross - p_fees < 0 then
      raise exception 'That simulated sell is not valid.' using errcode = 'check_violation', hint = 'paper_order';
    end if;
    update public.paper_portfolios set cash = cash + v_gross - p_fees where user_id = v_user;
  end if;

  insert into public.paper_orders (user_id, symbol, side, quantity, price, fees, gross, session)
  values (v_user, p_symbol, p_side, p_quantity, p_price, p_fees, v_gross, p_session)
  returning id into v_order;
  return v_order;
end;
$$;
revoke execute on function public.place_paper_order(uuid, text, text, integer, numeric, numeric, date) from public, anon, authenticated;
grant execute on function public.place_paper_order(uuid, text, text, integer, numeric, numeric, date) to service_role;

create function public.reset_paper_portfolio() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_portfolio public.paper_portfolios%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  -- Serialize with place_paper_order before changing either the ledger or the cash balance.
  select * into v_portfolio from public.paper_portfolios where user_id = v_user for update;
  if not found then
    raise exception 'Your paper portfolio is not ready yet.' using errcode = 'no_data_found';
  end if;
  delete from public.paper_orders where user_id = v_user;
  update public.paper_portfolios set cash = initial_cash where user_id = v_user;
end;
$$;
revoke execute on function public.reset_paper_portfolio() from public, anon, authenticated;
grant execute on function public.reset_paper_portfolio() to authenticated;

-- A small account quota keeps the free database from being filled by alerts.
create function private.limit_alerts() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles where id = new.user_id for update;
  if (select count(*) from public.alerts where user_id = new.user_id) >= 100 then
    raise exception 'An account can have up to 100 alerts.' using errcode = 'check_violation', hint = 'alert_limit';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_alerts() from public, anon, authenticated;
create trigger limit_alerts before insert on public.alerts
  for each row execute function private.limit_alerts();
