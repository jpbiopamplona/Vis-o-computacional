-- Ranking por música + unidades mais escolhidas. Não apaga nenhuma partida nem jogador.

-- 1) Cada partida guarda a música jogada; músicas inteiras passam de 200 notas
alter table public.partidas_tearhero add column if not exists musica text not null default 'ritmo-livre';
alter table public.partidas_tearhero add column if not exists musica_titulo text;
alter table public.partidas_tearhero drop constraint if exists partidas_tearhero_perfeitos_check;
alter table public.partidas_tearhero drop constraint if exists partidas_tearhero_bons_check;
alter table public.partidas_tearhero drop constraint if exists partidas_tearhero_powers_check;
alter table public.partidas_tearhero add constraint partidas_tearhero_perfeitos_check check (perfeitos between 0 and 2000);
alter table public.partidas_tearhero add constraint partidas_tearhero_bons_check check (bons between 0 and 2000);
alter table public.partidas_tearhero add constraint partidas_tearhero_powers_check check (powers between 0 and 500);
alter table public.partidas_tearhero add constraint partidas_tearhero_musica_check check (char_length(musica) between 1 and 80);
create index if not exists partidas_tearhero_musica_idx on public.partidas_tearhero(dificuldade, musica, pontos desc);

-- 2) Registrar partida (agora com a música). A posição é dentro do mesmo nível e da mesma música.
drop function if exists public.registrar_tearhero(text,text,text,int,int,int,int,int,int,int,text);
create function public.registrar_tearhero(
  p_jogador text, p_dificuldade text, p_peca text, p_pontos int,
  p_perfeitos int, p_bons int, p_erros int, p_combo_max int, p_powers int,
  p_duracao int, p_modo text, p_musica text default 'ritmo-livre', p_musica_titulo text default null)
returns table (pontos int, melhor int, posicao int, total int, precisao int, nota text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := upper(btrim(p_jogador));
  v_mus text := coalesce(nullif(left(btrim(p_musica), 80), ''), 'ritmo-livre');
  v_acertos int := coalesce(p_perfeitos,0) + coalesce(p_bons,0);
  v_tent int := v_acertos + coalesce(p_erros,0);
  v_prec int; v_nota text;
begin
  if not exists (select 1 from public.jogadores j where j.id = v_id) then
    raise exception 'Jogador % não encontrado', v_id;
  end if;
  -- cada acerto vale no máximo 100 × 4 (combo) × 2 (Tear Power); notas longas somam até 45 pts/s × 8
  if p_pontos < 0
     or p_pontos > (coalesce(p_perfeitos,0) * 100 + coalesce(p_bons,0) * 60) * 8 + greatest(coalesce(p_duracao,0),0) * 360
     or p_combo_max > v_acertos or v_acertos > 2000 then
    raise exception 'Resultado fora do possível pelas regras do jogo';
  end if;
  v_prec := case when v_tent > 0 then round(v_acertos * 100.0 / v_tent) else 100 end;
  v_nota := case when v_prec >= 95 then 'S' when v_prec >= 85 then 'A' when v_prec >= 70 then 'B' else 'C' end;
  insert into public.partidas_tearhero (jogador_id, dificuldade, peca, pontos, perfeitos, bons, erros, combo_max, powers,
                                        precisao, nota, duracao_s, modo, musica, musica_titulo)
  values (v_id, p_dificuldade, left(btrim(p_peca), 60), p_pontos, p_perfeitos, p_bons, p_erros, p_combo_max, p_powers,
          v_prec, v_nota, p_duracao, p_modo, v_mus, left(btrim(coalesce(p_musica_titulo, '')), 120));
  return query
  with best as (
    select distinct on (p.jogador_id) p.jogador_id, p.pontos as m, p.criada_em as t
    from public.partidas_tearhero p
    where p.dificuldade = p_dificuldade and p.musica = v_mus
    order by p.jogador_id, p.pontos desc, p.criada_em asc
  ), me as (select b.m, b.t from best b where b.jogador_id = v_id)
  select p_pontos,
         (select me.m from me)::int,
         (select count(*) + 1 from best b, me where b.m > me.m or (b.m = me.m and b.t < me.t))::int,
         (select count(*) from best)::int,
         v_prec, v_nota;
end $$;

-- 3) Ranking por nível; com p_musica, só aquela música; sem, a melhor partida de cada pessoa em qualquer música
drop function if exists public.ranking_tearhero(text,text,int);
create function public.ranking_tearhero(p_dificuldade text default 'iniciante', p_unidade text default null,
                                        p_limite int default 50, p_musica text default null)
returns table (posicao int, nome text, unidade text, curso text, pontos int, precisao int, nota text, combo_max int,
               perfeitos int, partidas int, quando timestamptz, musica text, musica_titulo text)
language sql stable security definer set search_path = '' as $$
  with base as (
    select * from public.partidas_tearhero p
    where p.dificuldade = coalesce(p_dificuldade, 'iniciante')
      and (p_musica is null or p.musica = p_musica)
  ), best as (
    select distinct on (b.jogador_id) b.jogador_id, b.pontos, b.precisao, b.nota, b.combo_max, b.perfeitos, b.criada_em,
           b.musica, b.musica_titulo
    from base b
    order by b.jogador_id, b.pontos desc, b.criada_em asc
  ), cnt as (select jogador_id, count(*)::int n from base group by jogador_id)
  select (row_number() over (order by b.pontos desc, b.criada_em asc))::int,
         j.nome, j.unidade, j.curso, b.pontos, b.precisao, b.nota, b.combo_max, b.perfeitos, c.n, b.criada_em,
         b.musica, b.musica_titulo
  from best b join public.jogadores j on j.id = b.jogador_id join cnt c on c.jogador_id = b.jogador_id
  where p_unidade is null or j.unidade = p_unidade
  order by b.pontos desc, b.criada_em asc
  limit least(greatest(coalesce(p_limite, 50), 1), 200);
$$;

-- 4) Músicas que já têm partidas (filtro da página de ranking)
create or replace function public.musicas_tearhero()
returns table (musica text, musica_titulo text, partidas int)
language sql stable security definer set search_path = '' as $$
  select p.musica, max(nullif(p.musica_titulo, '')), count(*)::int
  from public.partidas_tearhero p group by p.musica order by count(*) desc;
$$;

-- 5) Unidades mais escolhidas no cadastro (atalhos na hora de escolher a unidade)
create or replace function public.unidades_populares(p_limite int default 8)
returns table (unidade text, jogadores int)
language sql stable security definer set search_path = '' as $$
  select j.unidade, count(*)::int from public.jogadores j
  group by j.unidade order by count(*) desc, j.unidade
  limit least(greatest(coalesce(p_limite, 8), 1), 30);
$$;

-- 6) buscar_jogador lia a tabela antiga (partidas); agora lê as partidas do TearHero
create or replace function public.buscar_jogador(p_id text)
returns table (id text, nome text, unidade text, curso text, melhor integer, partidas integer)
language sql stable security definer set search_path = '' as $$
  select j.id, j.nome, j.unidade, j.curso, coalesce(max(p.pontos), 0)::int, count(p.id)::int
  from public.jogadores j left join public.partidas_tearhero p on p.jogador_id = j.id
  where j.id = upper(btrim(p_id))
  group by j.id;
$$;

revoke all on function public.registrar_tearhero(text,text,text,int,int,int,int,int,int,int,text,text,text) from public;
revoke all on function public.ranking_tearhero(text,text,int,text) from public;
revoke all on function public.musicas_tearhero() from public;
revoke all on function public.unidades_populares(int) from public;
grant execute on function public.registrar_tearhero(text,text,text,int,int,int,int,int,int,int,text,text,text) to anon, authenticated;
grant execute on function public.ranking_tearhero(text,text,int,text) to anon, authenticated;
grant execute on function public.musicas_tearhero() to anon, authenticated;
grant execute on function public.unidades_populares(int) to anon, authenticated;
