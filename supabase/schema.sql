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

-- ---------- Histórico das correções ----------
-- Guarda o valor antigo e o novo sempre que um lançamento é corrigido ou apagado.
-- Ninguém grava aqui pela API: só o gatilho. Só o admin lê.
-- Contém matrícula: o prazo de guarda tem que ser o mesmo dos lançamentos.
create table if not exists public.producao_historico (
  id            bigint generated always as identity primary key,
  registro_id   bigint not null,
  acao          text not null check (acao in ('corrigido', 'apagado')),
  dia           date not null,
  turno         text not null,
  maquina_id    text not null,
  maquina_nome  text not null,
  hora          text not null,
  meta_antes      integer,
  meta_depois     integer,
  producao_antes  integer,
  producao_depois integer,
  motivos_antes   text[],
  motivos_depois  text[],
  operador_antes  text,
  operador_depois text,
  alterado_em   timestamptz not null default now(),
  alterado_por  uuid
);
create index if not exists producao_historico_registro on public.producao_historico (registro_id, alterado_em);

alter table public.producao_historico enable row level security;
revoke all on public.producao_historico from anon, authenticated;
grant select on public.producao_historico to authenticated;
drop policy if exists historico_ler on public.producao_historico;
create policy historico_ler on public.producao_historico for select to authenticated using (public.eh_admin());

create or replace function public.producao_guardar_historico()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.producao_historico (registro_id, acao, dia, turno, maquina_id, maquina_nome, hora,
      meta_antes, producao_antes, motivos_antes, operador_antes, alterado_por)
    values (old.id, 'apagado', old.dia, old.turno, old.maquina_id, old.maquina_nome, old.hora,
      old.meta, old.producao, old.motivos, old.operador, auth.uid());
  elsif (old.dia, old.turno, old.maquina_id, old.hora, old.meta, old.producao, old.motivos, old.operador)
     is distinct from (new.dia, new.turno, new.maquina_id, new.hora, new.meta, new.producao, new.motivos, new.operador) then
    insert into public.producao_historico (registro_id, acao, dia, turno, maquina_id, maquina_nome, hora,
      meta_antes, meta_depois, producao_antes, producao_depois, motivos_antes, motivos_depois,
      operador_antes, operador_depois, alterado_por)
    values (old.id, 'corrigido', old.dia, old.turno, old.maquina_id, old.maquina_nome, old.hora,
      old.meta, new.meta, old.producao, new.producao, old.motivos, new.motivos,
      old.operador, new.operador, auth.uid());
  end if;
  return null;
end $$;
revoke execute on function public.producao_guardar_historico() from public, anon, authenticated;

drop trigger if exists producao_guardar_historico on public.producao_hora;
create trigger producao_guardar_historico after update or delete on public.producao_hora
  for each row execute function public.producao_guardar_historico();

-- na inclusão, versão, data e autor são sempre do servidor (o navegador não escolhe)
create or replace function public.producao_autor()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.versao := 1;
  new.criado_em := now();
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;
revoke execute on function public.producao_autor() from public, anon, authenticated;

drop trigger if exists producao_autor on public.producao_hora;
create trigger producao_autor before insert on public.producao_hora
  for each row execute function public.producao_autor();

-- ---------- Acesso só para contas liberadas ----------
-- Conta nova (cadastro ou login anônimo) entra como 'pendente' e não vê nada até um admin dar um papel.
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check check (papel in ('admin', 'operador', 'painel', 'pendente'));
alter table public.perfis alter column papel set default 'pendente';

create or replace function public.criar_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome, papel)
  values (new.id, case when coalesce(new.is_anonymous, false) then 'Anônimo' else coalesce(new.raw_user_meta_data ->> 'nome', new.email) end, 'pendente')
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function public.criar_perfil() from anon, authenticated, public;

create or replace function public.tem_acesso()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (select 1 from public.perfis where id = auth.uid() and papel in ('admin', 'operador', 'painel'));
$$;
revoke execute on function public.tem_acesso() from anon, public;
grant execute on function public.tem_acesso() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['maquinas', 'motivos', 'operadores', 'capacidades', 'producao_hora'] loop
    execute format('drop policy if exists %1$s_so_liberados on public.%1$s', t);
    execute format('create policy %1$s_so_liberados on public.%1$s as restrictive for all to authenticated using (public.tem_acesso()) with check (public.tem_acesso())', t);
  end loop;
end $$;
-- conta da produção (tablets e TV): update public.perfis set papel = 'painel' where id = (select id from auth.users where email = 'producao@viveo.com.br');
