-- Cadastro de jogadores com ID automático legível (TEAR-0001, TEAR-0002, ...).
-- Já aplicado no projeto Supabase "raizes-do-tear". A tabela fica fechada (RLS sem políticas);
-- o site só usa as funções abaixo.
create sequence if not exists public.jogador_seq start 1;

create table if not exists public.jogadores (
  id text primary key default ('TEAR-' || lpad(nextval('public.jogador_seq')::text, 4, '0')),
  nome text not null check (char_length(btrim(nome)) between 2 and 80),
  unidade text not null check (char_length(btrim(unidade)) between 2 and 160),
  curso text not null check (char_length(btrim(curso)) between 2 and 100),
  criado_em timestamptz not null default now()
);
alter table public.jogadores enable row level security;

create or replace function public.cadastrar_jogador(p_nome text, p_unidade text, p_curso text)
returns table (id text, nome text, unidade text, curso text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  insert into public.jogadores (nome, unidade, curso)
  values (btrim(p_nome), btrim(p_unidade), btrim(p_curso))
  returning jogadores.id, jogadores.nome, jogadores.unidade, jogadores.curso;
end $$;

-- (melhor/partidas vêm da tabela "partidas" do primeiro desafio de 60 s, que não é mais usado pelo site)
create or replace function public.buscar_jogador(p_id text)
returns table (id text, nome text, unidade text, curso text, melhor int, partidas int)
language sql stable security definer set search_path = '' as $$
  select j.id, j.nome, j.unidade, j.curso,
         coalesce(max(p.pontos), 0)::int, count(p.id)::int
  from public.jogadores j left join public.partidas p on p.jogador_id = j.id
  where j.id = upper(btrim(p_id))
  group by j.id;
$$;

revoke all on function public.cadastrar_jogador(text,text,text) from public;
grant execute on function public.cadastrar_jogador(text,text,text) to anon, authenticated;
revoke all on function public.buscar_jogador(text) from public;
grant execute on function public.buscar_jogador(text) to anon, authenticated;
