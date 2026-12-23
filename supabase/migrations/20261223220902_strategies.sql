-- Saved trading strategies.
--
-- The rules are one JSON document, checked by the website each time it is read or written. The database makes
-- sure that it belongs to one person, stays small and cannot be seen by anyone else.

create table public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  rules jsonb not null check (jsonb_typeof(rules) = 'object' and octet_length(rules::text) <= 16000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.strategies.rules is 'Matches src/lib/strategy/schema.ts.';
create unique index strategies_user_name_key on public.strategies (user_id, lower(name));

alter table public.strategies enable row level security;

create policy "Read own strategies" on public.strategies
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Create own strategies" on public.strategies
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Change own strategies" on public.strategies
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Delete own strategies" on public.strategies
  for delete to authenticated using (user_id = (select auth.uid()));

-- Column by column, so ids, owners and dates can only be set by the database.
revoke all on public.strategies from anon, authenticated;
grant select, insert (name, rules), update (name, rules), delete on public.strategies to authenticated;

create trigger touch_updated_at before update on public.strategies
  for each row execute function private.touch_updated_at();

-- Keeps one account from filling the free database.
create function private.limit_strategies() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Locking the owner's row makes simultaneous requests wait for each other.
  perform 1 from public.profiles where id = new.user_id for update;
  if (select count(*) from public.strategies where user_id = new.user_id) >= 50 then
    raise exception 'An account can have up to 50 strategies.' using errcode = 'check_violation', hint = 'strategy_limit';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_strategies() from public, anon, authenticated;
create trigger limit_strategies before insert on public.strategies
  for each row execute function private.limit_strategies();
