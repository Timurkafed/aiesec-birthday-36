-- AIESEC Awards · 36 — голосование за номинации (Supabase / Postgres)
-- Запускается один раз: Supabase → SQL Editor → вставить → Run.
-- Перед запуском замените ЗАМЕНИТЕ-НА-СВОЙ-ПАРОЛЬ в самом низу на пароль организатора.
--
-- Таблицы закрыты (RLS без политик): посетители не могут читать чужие голоса.
-- Страница работает только через функции ниже:
--   ab36_status()                       — открыто ли голосование, сколько бюллетеней, нужен ли код
--   ab36_vote(voter, name, code, picks) — сохранить/обновить свой бюллетень
--   ab36_my(voter)                      — получить свой бюллетень (чтобы изменить голос)
--   ab36_results(key)                   — итоги (только с паролем организатора)
--   ab36_admin(key, open, code, closes) — открыть/закрыть голосование, задать код, срок
--   ab36_delete(key, voter)             — удалить бюллетень (дубли, шутки)

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.ab36_settings (
  id          int primary key default 1 check (id = 1),
  open        boolean not null default true,
  closes_at   timestamptz,
  code        text,             -- кодовое слово для голосования; null = без кода
  admin_hash  text not null
);

create table if not exists public.ab36_ballots (
  voter_id    uuid primary key,
  voter_name  text not null,
  picks       jsonb not null default '{}'::jsonb,  -- { "director": { "n": "Имя", "w": "почему" }, ... }
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  edits       int not null default 0
);

alter table public.ab36_settings enable row level security;
alter table public.ab36_ballots  enable row level security;
revoke all on public.ab36_settings from anon, authenticated;
revoke all on public.ab36_ballots  from anon, authenticated;

-- нормализация имени: регистр, ё/е, лишние пробелы
create or replace function public.ab36_norm(t text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(translate(btrim(coalesce(t, '')), 'Ёё', 'Ее'), '\s+', ' ', 'g'))
$$;

create or replace function public.ab36_is_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select s.open and (s.closes_at is null or now() < s.closes_at) from public.ab36_settings s where s.id = 1
$$;

create or replace function public.ab36_check(p_key text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.ab36_settings s
                 where s.id = 1 and s.admin_hash = extensions.crypt(coalesce(p_key, ''), s.admin_hash)) then
    perform pg_sleep(1);
    raise exception 'bad_key' using errcode = '28000';
  end if;
end $$;

create or replace function public.ab36_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open',      public.ab36_is_open(),
    'closes_at', s.closes_at,
    'needs_code', s.code is not null and s.code <> '',
    'ballots',   (select count(*) from public.ab36_ballots)
  ) from public.ab36_settings s where s.id = 1
$$;

create or replace function public.ab36_vote(p_voter uuid, p_name text, p_code text, p_picks jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.ab36_settings;
  clean jsonb := '{}'::jsonb;
  k text; v jsonb; n text; w text;
begin
  select * into s from public.ab36_settings where id = 1;
  if not public.ab36_is_open() then raise exception 'closed' using errcode = 'P0001'; end if;
  if s.code is not null and s.code <> '' and public.ab36_norm(p_code) <> public.ab36_norm(s.code) then
    raise exception 'bad_code' using errcode = 'P0001';
  end if;
  if p_voter is null or length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'no_name' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_picks) <> 'object' then raise exception 'bad_picks' using errcode = 'P0001'; end if;

  for k, v in select * from jsonb_each(p_picks) loop
    exit when (select count(*) from jsonb_object_keys(clean)) >= 40;
    continue when k !~ '^[a-z0-9_-]{1,32}$' or jsonb_typeof(v) <> 'object';
    n := left(btrim(regexp_replace(coalesce(v->>'n', ''), '\s+', ' ', 'g')), 80);
    w := left(btrim(coalesce(v->>'w', '')), 280);
    continue when length(n) < 2;
    clean := clean || jsonb_build_object(k, jsonb_build_object('n', n, 'w', w));
  end loop;

  if clean = '{}'::jsonb then raise exception 'empty' using errcode = 'P0001'; end if;

  insert into public.ab36_ballots as b (voter_id, voter_name, picks)
  values (p_voter, left(btrim(p_name), 80), clean)
  on conflict (voter_id) do update
    set voter_name = excluded.voter_name, picks = excluded.picks, updated_at = now(), edits = b.edits + 1;

  return jsonb_build_object('ok', true, 'ballots', (select count(*) from public.ab36_ballots));
end $$;

create or replace function public.ab36_my(p_voter uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', b.voter_name, 'picks', b.picks, 'updated_at', b.updated_at)
  from public.ab36_ballots b where b.voter_id = p_voter
$$;

create or replace function public.ab36_results(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.ab36_check(p_key);
  with p as (
    select b.voter_id, e.key as nom, btrim(e.value->>'n') as nm, nullif(btrim(e.value->>'w'), '') as why
    from public.ab36_ballots b, jsonb_each(b.picks) e
  ), g as (
    select nom, public.ab36_norm(nm) as k,
           (array_agg(nm order by (left(nm, 1) <> lower(left(nm, 1))) desc, nm))[1] as name,  -- с заглавной буквы, если есть
           count(*) as votes,
           coalesce(jsonb_agg(why) filter (where why is not null), '[]'::jsonb) as why
    from p group by nom, public.ab36_norm(nm)
  ), n as (
    select nom, jsonb_agg(jsonb_build_object('name', name, 'votes', votes, 'why', why) order by votes desc, name) as list,
           sum(votes) as total
    from g group by nom
  )
  select jsonb_build_object(
    'ballots', (select count(*) from public.ab36_ballots),
    'status',  public.ab36_status(),
    'code',    (select s.code from public.ab36_settings s where s.id = 1),
    'noms',    coalesce((select jsonb_object_agg(nom, jsonb_build_object('total', total, 'list', list)) from n), '{}'::jsonb),
    'voters',  coalesce((select jsonb_agg(jsonb_build_object('id', voter_id, 'name', voter_name, 'n', (select count(*) from jsonb_object_keys(picks)), 'at', updated_at, 'edits', edits) order by updated_at desc) from public.ab36_ballots), '[]'::jsonb)
  ) into r;
  return r;
end $$;

create or replace function public.ab36_admin(p_key text, p_open boolean default null, p_code text default null, p_closes_at timestamptz default null, p_clear_closes boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.ab36_check(p_key);
  update public.ab36_settings set
    open      = coalesce(p_open, open),
    code      = case when p_code is null then code when btrim(p_code) = '' then null else btrim(p_code) end,
    closes_at = case when p_clear_closes then null else coalesce(p_closes_at, closes_at) end
  where id = 1;
  return public.ab36_status();
end $$;

create or replace function public.ab36_delete(p_key text, p_voter uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.ab36_check(p_key);
  delete from public.ab36_ballots where voter_id = p_voter;
  return public.ab36_status();
end $$;

revoke all on function public.ab36_norm(text), public.ab36_is_open(), public.ab36_check(text) from public, anon, authenticated;
grant execute on function public.ab36_norm(text) to anon, authenticated;
grant execute on function public.ab36_status(), public.ab36_vote(uuid, text, text, jsonb), public.ab36_my(uuid),
  public.ab36_results(text), public.ab36_admin(text, boolean, text, timestamptz, boolean), public.ab36_delete(text, uuid)
  to anon, authenticated;

-- пароль организатора (хранится только хэш)
insert into public.ab36_settings (id, open, closes_at, admin_hash)
values (1, true, '2026-12-19T20:30:00+05:00', extensions.crypt('ЗАМЕНИТЕ-НА-СВОЙ-ПАРОЛЬ', extensions.gen_salt('bf')))
on conflict (id) do nothing;
