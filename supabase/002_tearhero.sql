-- Ranking do TearHero (sem apagar nada do que já existe).
create table if not exists public.partidas_tearhero (
  id bigint generated always as identity primary key,
  jogador_id text not null references public.jogadores(id) on delete cascade,
  dificuldade text not null check (dificuldade in ('iniciante','artesao','mestre')),
  peca text not null check (char_length(peca) between 1 and 60),
  pontos int not null check (pontos >= 0),
  perfeitos int not null check (perfeitos between 0 and 200),
  bons int not null check (bons between 0 and 200),
  erros int not null check (erros >= 0),
  combo_max int not null check (combo_max >= 0),
  powers int not null check (powers between 0 and 50),
  precisao int not null check (precisao between 0 and 100),
  nota text not null check (nota in ('S','A','B','C')),
  duracao_s int not null check (duracao_s >= 0),
  modo text not null check (modo in ('virtual','usb','bridge')),
  criada_em timestamptz not null default now()
);
create index if not exists partidas_tearhero_jogador_idx on public.partidas_tearhero(jogador_id);
create index if not exists partidas_tearhero_rank_idx on public.partidas_tearhero(dificuldade, pontos desc);
alter table public.partidas_tearhero enable row level security;

-- Registra uma partida. Precisão e nota são calculadas aqui; resultados impossíveis são recusados.
create or replace function public.registrar_tearhero(
  p_jogador text, p_dificuldade text, p_peca text, p_pontos int,
  p_perfeitos int, p_bons int, p_erros int, p_combo_max int, p_powers int,
  p_duracao int, p_modo text)
returns table (pontos int, melhor int, posicao int, total int, precisao int, nota text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := upper(btrim(p_jogador));
  v_acertos int := coalesce(p_perfeitos,0) + coalesce(p_bons,0);
  v_tent int := v_acertos + coalesce(p_erros,0);
  v_prec int; v_nota text;
begin
  if not exists (select 1 from public.jogadores j where j.id = v_id) then
    raise exception 'Jogador % não encontrado', v_id;
  end if;
  -- cada acerto vale no máximo 100 (perfeito) × 4 (combo) × 2 (Tear Power)
  if p_pontos < 0 or p_pontos > (coalesce(p_perfeitos,0) * 100 + coalesce(p_bons,0) * 60) * 8
     or p_combo_max > v_acertos or v_acertos > 200 then
    raise exception 'Resultado fora do possível pelas regras do jogo';
  end if;
  v_prec := case when v_tent > 0 then round(v_acertos * 100.0 / v_tent) else 100 end;
  v_nota := case when v_prec >= 95 then 'S' when v_prec >= 85 then 'A' when v_prec >= 70 then 'B' else 'C' end;
  insert into public.partidas_tearhero (jogador_id, dificuldade, peca, pontos, perfeitos, bons, erros, combo_max, powers, precisao, nota, duracao_s, modo)
  values (v_id, p_dificuldade, left(btrim(p_peca), 60), p_pontos, p_perfeitos, p_bons, p_erros, p_combo_max, p_powers, v_prec, v_nota, p_duracao, p_modo);
  -- posição com o mesmo critério da página de ranking: mais pontos e, no empate, quem chegou antes
  return query
  with best as (
    select distinct on (p.jogador_id) p.jogador_id, p.pontos as m, p.criada_em as t
    from public.partidas_tearhero p
    where p.dificuldade = p_dificuldade
    order by p.jogador_id, p.pontos desc, p.criada_em asc
  ), me as (select b.m, b.t from best b where b.jogador_id = v_id)
  select p_pontos,
         (select me.m from me)::int,
         (select count(*) + 1 from best b, me where b.m > me.m or (b.m = me.m and b.t < me.t))::int,
         (select count(*) from best)::int,
         v_prec, v_nota;
end $$;

-- Ranking por nível: melhor partida de cada pessoa (o ID não é exposto)
create or replace function public.ranking_tearhero(p_dificuldade text default 'iniciante', p_unidade text default null, p_limite int default 50)
returns table (posicao int, nome text, unidade text, curso text, pontos int, precisao int, nota text, combo_max int, perfeitos int, partidas int, quando timestamptz)
language sql stable security definer set search_path = '' as $$
  with best as (
    select distinct on (p.jogador_id) p.jogador_id, p.pontos, p.precisao, p.nota, p.combo_max, p.perfeitos, p.criada_em
    from public.partidas_tearhero p
    where p.dificuldade = coalesce(p_dificuldade, 'iniciante')
    order by p.jogador_id, p.pontos desc, p.criada_em asc
  ), cnt as (
    select jogador_id, count(*)::int n from public.partidas_tearhero
    where dificuldade = coalesce(p_dificuldade, 'iniciante') group by jogador_id
  )
  select (row_number() over (order by b.pontos desc, b.criada_em asc))::int,
         j.nome, j.unidade, j.curso, b.pontos, b.precisao, b.nota, b.combo_max, b.perfeitos, c.n, b.criada_em
  from best b join public.jogadores j on j.id = b.jogador_id join cnt c on c.jogador_id = b.jogador_id
  where p_unidade is null or j.unidade = p_unidade
  order by b.pontos desc, b.criada_em asc
  limit least(greatest(coalesce(p_limite, 50), 1), 200);
$$;

revoke all on function public.registrar_tearhero(text,text,text,int,int,int,int,int,int,int,text) from public;
revoke all on function public.ranking_tearhero(text,text,int) from public;
grant execute on function public.registrar_tearhero(text,text,text,int,int,int,int,int,int,int,text) to anon, authenticated;
grant execute on function public.ranking_tearhero(text,text,int) to anon, authenticated;
