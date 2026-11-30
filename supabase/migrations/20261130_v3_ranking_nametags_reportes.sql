-- El Gran Millón v3: ranking diario, nombres reservados (nametags) y revisión de reportes.
-- Las tablas nuevas no tienen políticas RLS de lectura/escritura: solo se usan a través de las
-- funciones de abajo (SECURITY DEFINER), que validan todo lo que entra.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- utilidades
create or replace function public._mx_today() returns date
language sql stable as $$ select (now() at time zone 'America/Mexico_City')::date $$;

create or replace function public._req_ip() returns text
language sql stable as $$
  select trim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1))
$$;

create or replace function public._name_key(p text) returns text
language sql immutable as $$
  select regexp_replace(translate(lower(trim(coalesce(p, ''))), 'áéíóúüàèìòùäëïöâêîôû', 'aeiouuaeiouaeioaeiou'), '\s+', ' ', 'g')
$$;

-- ---------------------------------------------------------------- nametags
create table if not exists public.nametags (
  name_key   text primary key,
  name       text not null,
  device_id  text not null,
  ip         text,
  claimed_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);
alter table public.nametags enable row level security;

-- Reserva un nombre ligado a IP + dispositivo.
-- 'ok' si quedó a tu nombre, 'taken' si es de otra persona, 'invalid' si el nombre no sirve.
-- Si llegas con el mismo dispositivo o la misma IP, el nombre es tuyo y se actualiza el otro dato.
-- Si cambian los dos, el nombre es de otra persona. Un nombre sin uso en 30 días vuelve a quedar libre.
create or replace function public.claim_nametag(p_name text, p_device text) returns text
language plpgsql security definer set search_path = public as $$
declare
  k text := _name_key(p_name);
  n text := left(trim(coalesce(p_name, '')), 16);
  dev text := left(coalesce(p_device, ''), 64);
  v_ip text := _req_ip();
  r public.nametags%rowtype;
begin
  if length(k) < 2 or length(k) > 16 or length(dev) < 8 then return 'invalid'; end if;
  select * into r from public.nametags where name_key = k for update;
  if not found then
    insert into public.nametags(name_key, name, device_id, ip) values (k, n, dev, nullif(v_ip, ''));
    return 'ok';
  end if;
  if r.device_id = dev or (v_ip <> '' and r.ip = v_ip) or r.last_seen < now() - interval '30 days' then
    update public.nametags set name = n, device_id = dev, ip = coalesce(nullif(v_ip, ''), r.ip), last_seen = now(),
      claimed_at = case when r.device_id = dev or r.ip = v_ip then r.claimed_at else now() end
    where name_key = k;
    return 'ok';
  end if;
  return 'taken';
end $$;

-- ---------------------------------------------------------------- puntajes
create table if not exists public.scores (
  id         bigserial primary key,
  name_key   text not null references public.nametags(name_key) on delete cascade,
  prize      integer not null check (prize between 1 and 1000000),
  mode       text not null default 'coop',
  day        date not null default public._mx_today(),
  created_at timestamptz not null default now()
);
alter table public.scores enable row level security;
create index if not exists scores_day_idx on public.scores(day);
create index if not exists scores_name_day_idx on public.scores(name_key, day);

-- Suma dinero ganado al ranking del día (México). Máximo 60 partidas por nombre y día.
create or replace function public.submit_score(p_name text, p_device text, p_prize integer, p_mode text default 'coop') returns text
language plpgsql security definer set search_path = public as $$
declare
  s text;
  k text := _name_key(p_name);
begin
  if p_prize is null or p_prize < 1 or p_prize > 1000000 then return 'invalid'; end if;
  s := claim_nametag(p_name, p_device);
  if s <> 'ok' then return s; end if;
  if (select count(*) from public.scores where name_key = k and day = _mx_today()) >= 60 then return 'limit'; end if;
  insert into public.scores(name_key, prize, mode) values (k, p_prize, case when p_mode = 'comp' then 'comp' else 'coop' end);
  return 'ok';
end $$;

-- Ranking: 'day' (hoy), 'week' (semana pasada, lunes a domingo), '3m' (últimos 3 meses), 'all' (global).
create or replace function public.leaderboard(p_period text default 'day', p_limit integer default 10)
returns table(name text, total bigint, games bigint)
language sql stable security definer set search_path = public as $$
  with t as (select _mx_today() as d)
  select n.name, sum(s.prize)::bigint as total, count(*)::bigint as games
  from public.scores s join public.nametags n using (name_key), t
  where case p_period
    when 'day'  then s.day = t.d
    when 'week' then s.day between (date_trunc('week', t.d)::date - 7) and (date_trunc('week', t.d)::date - 1)
    when '3m'   then s.day > (t.d - interval '3 months')::date
    else true end
  group by n.name_key, n.name
  order by total desc, games asc
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

-- ¿Este nombre está libre para mí? 'free', 'mine' o 'taken'.
create or replace function public.nametag_status(p_name text, p_device text) returns text
language plpgsql stable security definer set search_path = public as $$
declare r public.nametags%rowtype; v_ip text := _req_ip();
begin
  select * into r from public.nametags where name_key = _name_key(p_name);
  if not found or r.last_seen < now() - interval '30 days' then return 'free'; end if;
  if r.device_id = p_device or (v_ip <> '' and r.ip = v_ip) then return 'mine'; end if;
  return 'taken';
end $$;

-- ---------------------------------------------------------------- reportes y preguntas desactivadas
alter table public.question_reports add column if not exists resolved boolean not null default false;

create table if not exists public.question_flags (
  question_id text primary key,
  disabled    boolean not null default true,
  note        text,
  updated_at  timestamptz not null default now()
);
alter table public.question_flags enable row level security;
drop policy if exists "flags visibles" on public.question_flags;
create policy "flags visibles" on public.question_flags for select to anon, authenticated using (true);

create table if not exists public.admin_secret (
  id       integer primary key default 1 check (id = 1),
  key_hash text not null
);
alter table public.admin_secret enable row level security;

create or replace function public._admin_ok(p_key text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare ok boolean;
begin
  select exists(select 1 from public.admin_secret where key_hash = crypt(coalesce(p_key, ''), key_hash)) into ok;
  if not ok then perform pg_sleep(1); end if; -- frena intentos al azar
  return ok;
end $$;

create or replace function public.admin_reports(p_key text, p_resolved boolean default false)
returns table(question_id text, total bigint, reasons jsonb, notes jsonb, last_at timestamptz, disabled boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not _admin_ok(p_key) then raise exception 'clave incorrecta' using errcode = '28000'; end if;
  return query
    select g.qid, g.n,
      coalesce((select jsonb_object_agg(x.rs, x.c) from (
        select coalesce(q2.reason, '?') as rs, count(*) as c from public.question_reports q2
        where q2.question_id = g.qid and q2.resolved = p_resolved group by 1) x), '{}'::jsonb),
      g.nts, g.lst, coalesce(f.disabled, false)
    from (
      select r.question_id as qid, count(*)::bigint as n,
        coalesce(jsonb_agg(r.note order by r.created_at desc) filter (where r.note is not null and r.note <> ''), '[]'::jsonb) as nts,
        max(r.created_at) as lst
      from public.question_reports r where r.resolved = p_resolved group by r.question_id
    ) g
    left join public.question_flags f on f.question_id = g.qid
    order by g.n desc, g.lst desc;
end $$;

-- Acciones: 'disable' (sacar del juego), 'enable' (volver a usar), 'resolve' (marcar revisado).
create or replace function public.admin_action(p_key text, p_question_id text, p_action text, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not _admin_ok(p_key) then raise exception 'clave incorrecta' using errcode = '28000'; end if;
  if p_action = 'disable' then
    insert into public.question_flags(question_id, disabled, note) values (p_question_id, true, p_note)
    on conflict (question_id) do update set disabled = true, note = coalesce(excluded.note, question_flags.note), updated_at = now();
  elsif p_action = 'enable' then
    update public.question_flags set disabled = false, updated_at = now() where question_id = p_question_id;
  elsif p_action = 'resolve' then
    update public.question_reports set resolved = true where question_id = p_question_id and not resolved;
  else
    return 'invalid';
  end if;
  return 'ok';
end $$;

create or replace function public.admin_check(p_key text) returns boolean
language sql security definer set search_path = public as $$ select public._admin_ok(p_key) $$;

-- ---------------------------------------------------------------- permisos
revoke all on function public._admin_ok(text) from public, anon, authenticated;
revoke all on function public.claim_nametag(text, text) from public;
grant execute on function public.claim_nametag(text, text) to anon, authenticated;
grant execute on function public.submit_score(text, text, integer, text) to anon, authenticated;
grant execute on function public.leaderboard(text, integer) to anon, authenticated;
grant execute on function public.nametag_status(text, text) to anon, authenticated;
grant execute on function public.admin_reports(text, boolean) to anon, authenticated;
grant execute on function public.admin_action(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_check(text) to anon, authenticated;
