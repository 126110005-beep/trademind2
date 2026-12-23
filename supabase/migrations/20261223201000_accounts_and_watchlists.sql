-- Accounts and watchlists.
--
-- Every table has row level security on, and only signed-in people get any rights at all.
-- New projects hand all rights on new tables to "anon" and "authenticated", so take those back first.
-- PostgreSQL itself still lets everyone run a new function, so each one below also revokes that by hand.

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;

-- Helpers that people must not be able to call live here. The API does not expose this schema.
create schema if not exists private;
revoke all on schema private from public;


create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (display_name = btrim(display_name) and char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'One row per account, created by a trigger on auth.users.';

create table public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets watchlist_stocks prove that a list belongs to the person adding to it.
  unique (id, user_id)
);
create unique index watchlists_user_name_key on public.watchlists (user_id, lower(name));

create table public.watchlist_stocks (
  watchlist_id uuid not null,
  user_id uuid not null default auth.uid(),
  symbol text not null check (symbol ~ '^[A-Z0-9&-]{1,20}$'),
  added_at timestamptz not null default now(),
  primary key (watchlist_id, symbol),
  foreign key (watchlist_id, user_id) references public.watchlists (id, user_id) on delete cascade
);
create index watchlist_stocks_user_id_idx on public.watchlist_stocks (user_id);


-- People see and change their own rows, nothing else.

alter table public.profiles enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_stocks enable row level security;

create policy "Read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Change own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Read own watchlists" on public.watchlists
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Create own watchlists" on public.watchlists
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Rename own watchlists" on public.watchlists
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Delete own watchlists" on public.watchlists
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "Read own watchlist stocks" on public.watchlist_stocks
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add to own watchlists" on public.watchlist_stocks
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Remove from own watchlists" on public.watchlist_stocks
  for delete to authenticated using (user_id = (select auth.uid()));

-- Column by column, so ids, owners and dates can only be set by the database.
revoke all on public.profiles, public.watchlists, public.watchlist_stocks from anon, authenticated;
grant select, update (display_name) on public.profiles to authenticated;
grant select, insert (name), update (name), delete on public.watchlists to authenticated;
grant select, insert (watchlist_id, symbol), delete on public.watchlist_stocks to authenticated;


create function private.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger touch_updated_at before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.watchlists
  for each row execute function private.touch_updated_at();


-- Keeps one account from filling the free database.
create function private.limit_watchlists() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Locking the owner's row makes simultaneous requests wait for each other.
  perform 1 from public.profiles where id = new.user_id for update;
  if (select count(*) from public.watchlists where user_id = new.user_id) >= 20 then
    raise exception 'An account can have up to 20 watchlists.' using errcode = 'check_violation', hint = 'watchlist_limit';
  end if;
  return new;
end;
$$;
create trigger limit_watchlists before insert on public.watchlists
  for each row execute function private.limit_watchlists();

create function private.limit_watchlist_stocks() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.watchlists where id = new.watchlist_id and user_id = new.user_id for update;
  if (select count(*) from public.watchlist_stocks where watchlist_id = new.watchlist_id) >= 200 then
    raise exception 'A watchlist can hold up to 200 stocks.' using errcode = 'check_violation', hint = 'stock_limit';
  end if;
  return new;
end;
$$;
create trigger limit_watchlist_stocks before insert on public.watchlist_stocks
  for each row execute function private.limit_watchlist_stocks();


-- Every new account starts with a profile and one empty watchlist.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    -- The name comes from the sign-up form, so trust nothing about it. Fall back to the start of the email address.
    coalesce(
      nullif(btrim(left(btrim(new.raw_user_meta_data ->> 'display_name'), 60)), ''),
      nullif(btrim(left(split_part(new.email, '@', 1), 60)), ''),
      'New member'
    )
  );
  insert into public.watchlists (user_id, name) values (new.id, 'My watchlist');
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();


-- Lets people delete their account without the server holding an admin key. It can only ever remove the caller.
create function public.delete_own_account() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  delete from auth.users where id = (select auth.uid());
end;
$$;
revoke execute on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

revoke execute on all functions in schema private from public, anon, authenticated;
