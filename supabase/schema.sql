-- =====================================================================
-- Hora a Hora · banco no Supabase
-- Rode este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem problema (ele não apaga dados).
-- =====================================================================

-- ---------- Perfis: quem é admin e quem é operador ----------
create table if not exists public.perfis (
  id    uuid primary key references auth.users (id) on delete cascade,
  nome  text,
  papel text not null default 'operador' check (papel in ('admin', 'operador', 'painel'))
);

-- todo usuário novo do Supabase Auth ganha um perfil de operador
create or replace function public.criar_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- entrada operacional (login anônimo, sem e-mail nem senha) ganha o perfil painel
  if coalesce(new.is_anonymous, false) then
    insert into public.perfis (id, nome, papel) values (new.id, 'Entrada operacional', 'painel')
    on conflict (id) do nothing;
  else
    insert into public.perfis (id, nome) values (new.id, coalesce(new.raw_user_meta_data ->> 'nome', new.email))
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.criar_perfil();

-- usuários que já existiam antes deste script
insert into public.perfis (id, nome)
  select id, email from auth.users on conflict (id) do nothing;

create or replace function public.eh_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'admin');
$$;

-- ---------- Cadastros ----------
create table if not exists public.maquinas (
  id          text primary key,
  nome        text not null,
  meta_padrao numeric not null default 0,
  turnos      jsonb not null default '["A","B","C"]',
  inicio      jsonb not null default '{}',
  horarios    jsonb not null default '{}',
  metas       jsonb not null default '{}',
  taxa        numeric,
  ativa       boolean not null default true,
  linha       text,
  atualizado_em timestamptz not null default now()
);
alter table public.maquinas add column if not exists linha text;

create table if not exists public.motivos (
  id    text primary key,
  nome  text not null,
  ativo boolean not null default true
);

create table if not exists public.operadores (
  nome text primary key
);

-- capacidade do turno, vinda da planilha da semana
create table if not exists public.capacidades (
  dia        date not null,
  turno      text not null check (turno in ('A', 'B', 'C')),
  maquina    text not null,          -- código da máquina, ex: QUA1 (sem espaços, maiúsculo)
  capacidade numeric not null,
  primary key (dia, turno, maquina)
);

-- ---------- Produção hora a hora ----------
-- A chave única (dia, turno, máquina, hora) garante que reenviar o quadro
-- nunca duplica: o site faz upsert e a linha existente é atualizada.
create table if not exists public.producao_hora (
  id            bigint generated always as identity primary key,
  dia           date not null,
  turno         text not null check (turno in ('A', 'B', 'C')),
  maquina_id    text not null,
  maquina_nome  text not null,
  hora          text not null,        -- 'HH:MM', fim do período da linha
  meta          integer,
  producao      integer not null check (producao >= 0),
  motivos       text[] not null default '{}' check (cardinality(motivos) <= 3),
  operador      text not null,
  versao        integer not null default 1,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  constraint producao_hora_unica unique (dia, turno, maquina_id, hora)
);
create index if not exists producao_hora_atualizado on public.producao_hora (atualizado_em desc);

-- a cada atualização: versão + 1, data e quem alterou
create or replace function public.producao_versionar()
returns trigger language plpgsql set search_path = public as $$
begin
  new.versao := old.versao + 1;
  new.criado_em := old.criado_em;
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;

drop trigger if exists producao_versionar on public.producao_hora;
create trigger producao_versionar before update on public.producao_hora
  for each row execute function public.producao_versionar();

-- ---------- Segurança (RLS) ----------
-- Todos os usuários logados leem tudo e lançam produção.
-- Só admin mexe em máquinas, taxas, metas, capacidade e motivos, e só admin apaga produção.
alter table public.perfis        enable row level security;
alter table public.maquinas      enable row level security;
alter table public.motivos       enable row level security;
alter table public.operadores    enable row level security;
alter table public.capacidades   enable row level security;
alter table public.producao_hora enable row level security;

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated
  using (id = auth.uid() or public.eh_admin());
drop policy if exists perfis_admin on public.perfis;
create policy perfis_admin on public.perfis for update to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

do $$
declare t text;
begin
  foreach t in array array['maquinas', 'motivos', 'capacidades'] loop
    execute format('drop policy if exists %1$s_ler on public.%1$s', t);
    execute format('create policy %1$s_ler on public.%1$s for select to authenticated using (true)', t);
    execute format('drop policy if exists %1$s_admin on public.%1$s', t);
    execute format('create policy %1$s_admin on public.%1$s for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t);
  end loop;
end $$;

drop policy if exists operadores_ler on public.operadores;
create policy operadores_ler on public.operadores for select to authenticated using (true);
drop policy if exists operadores_incluir on public.operadores;
create policy operadores_incluir on public.operadores for insert to authenticated with check (true);

drop policy if exists producao_ler on public.producao_hora;
create policy producao_ler on public.producao_hora for select to authenticated using (true);
drop policy if exists producao_incluir on public.producao_hora;
create policy producao_incluir on public.producao_hora for insert to authenticated with check (true);
drop policy if exists producao_alterar on public.producao_hora;
create policy producao_alterar on public.producao_hora for update to authenticated using (true) with check (true);
drop policy if exists producao_apagar on public.producao_hora;
create policy producao_apagar on public.producao_hora for delete to authenticated using (public.eh_admin());

-- Funções SECURITY DEFINER não ficam expostas via API
revoke execute on function public.criar_perfil() from anon, authenticated, public;
revoke execute on function public.eh_admin() from anon, public;
grant execute on function public.eh_admin() to authenticated;

-- perfil painel (TV): vê Quadro e Produções por máquina; nas tabelas tem o mesmo acesso do operador
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check check (papel in ('admin', 'operador', 'painel'));
-- update public.perfis set papel = 'painel' where id = (select id from auth.users where email = 'EMAIL-DA-TV');

-- ---------- Depois de criar o seu usuário, rode esta linha trocando o e-mail ----------
-- update public.perfis set papel = 'admin' where id = (select id from auth.users where email = 'SEU-EMAIL-AQUI');
