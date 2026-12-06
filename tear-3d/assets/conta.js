/* Conta do jogador e ranking (Supabase).
   O site só chama funções do banco (cadastrar_jogador, buscar_jogador, registrar_tearhero, ranking_tearhero,
   musicas_tearhero, unidades_populares); as tabelas ficam fechadas para leitura e escrita direta.
   Se a internet cair no meio do evento, a partida fica numa fila neste computador e é enviada sozinha depois. */
(function () {
  const SUPABASE_URL = 'https://roealtvtbenxgbalbzgq.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_Jq1TZg-eETcLpU6WOzUikw_-euSUV6i';   // chave pública (publishable), segura no navegador
  const KEY = 'tear.jogador';
  const KEY_RECENTES = 'tear.recentes';
  const KEY_FILA = 'tear.pendentes';

  class ErroRede extends Error {}

  async function rpc(fn, args) {
    let r;
    try {
      r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {})
      });
    } catch (e) {
      throw new ErroRede('Sem conexão com a internet.');
    }
    let data = null;
    try { data = await r.json(); } catch (_) {}
    if (!r.ok) {
      const msg = (data && (data.message || data.hint)) || ('Erro ' + r.status);
      const err = r.status >= 500 ? new ErroRede(msg) : new Error(msg);
      err.code = data && data.code;
      throw err;
    }
    return data;
  }
  // função do banco ainda na versão antiga (sem o parâmetro da música)?
  const semFuncao = (e) => e && (e.code === 'PGRST202' || /could not find the function/i.test(e.message || ''));

  const ler = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? padrao : v; } catch (_) { return padrao; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };

  const store = {
    get() { return ler(KEY, null); },
    set(j) { gravar(KEY, j); lembrar(j); },
    clear() { try { localStorage.removeItem(KEY); } catch (_) {} }
  };

  // pessoas que jogaram neste computador (para entrar de novo com um toque)
  function lembrar(j) {
    if (!j || !j.id) return;
    const lista = ler(KEY_RECENTES, []).filter((x) => x.id !== j.id);
    lista.unshift({ id: j.id, nome: j.nome, unidade: j.unidade, curso: j.curso, em: Date.now() });
    gravar(KEY_RECENTES, lista.slice(0, 8));
  }

  // ---------- envio da partida (com fila) ----------
  function argsPartida(j, r) {
    return {
      p_jogador: j.id, p_dificuldade: r.dificuldade, p_peca: r.peca, p_pontos: r.pontos,
      p_perfeitos: r.perfeitos, p_bons: r.bons, p_erros: r.erros, p_combo_max: r.comboMax,
      p_powers: r.powers, p_duracao: r.duracao, p_modo: r.modo,
      p_musica: r.musica || 'ritmo-livre', p_musica_titulo: r.musicaTitulo || null
    };
  }
  async function enviar(args) {
    try {
      const rows = await rpc('registrar_tearhero', args);
      return rows && rows[0];
    } catch (e) {
      if (!semFuncao(e)) throw e;
      const antigo = Object.assign({}, args); delete antigo.p_musica; delete antigo.p_musica_titulo;
      const rows = await rpc('registrar_tearhero', antigo);
      return rows && rows[0];
    }
  }
  let enviandoFila = false;
  async function enviarFila() {
    if (enviandoFila) return;
    const fila = ler(KEY_FILA, []);
    if (!fila.length) return;
    enviandoFila = true;
    const resto = [];
    for (const item of fila) {
      try { await enviar(item); }
      catch (e) { if (e instanceof ErroRede) resto.push(item); /* recusada pelo banco: descarta */ }
    }
    gravar(KEY_FILA, resto.concat(ler(KEY_FILA, []).slice(fila.length)));
    enviandoFila = false;
  }
  window.addEventListener('online', enviarFila);
  setTimeout(enviarFila, 3000);
  setInterval(enviarFila, 60000);

  window.Conta = {
    atual: () => store.get(),
    sair: () => store.clear(),
    recentes: () => ler(KEY_RECENTES, []),
    esquecerRecente(id) { gravar(KEY_RECENTES, ler(KEY_RECENTES, []).filter((x) => x.id !== id)); },
    pendentes: () => ler(KEY_FILA, []).length,
    async cadastrar(nome, unidade, curso) {
      const rows = await rpc('cadastrar_jogador', { p_nome: nome, p_unidade: unidade, p_curso: curso });
      const j = rows && rows[0];
      if (!j) throw new Error('Não foi possível criar o cadastro.');
      store.set(j);
      return j;
    },
    async entrar(id) {
      const limpo = String(id || '').trim().toUpperCase().replace(/\s+/g, '')
        .replace(/^(\d+)$/, (n) => 'TEAR-' + n.padStart(4, '0'))
        .replace(/^TEAR-?(\d+)$/, (_, n) => 'TEAR-' + n.padStart(4, '0'));
      let rows;
      try { rows = await rpc('buscar_jogador', { p_id: limpo }); }
      catch (e) {
        // sem internet: quem já jogou neste computador entra mesmo assim
        const r = ler(KEY_RECENTES, []).find((x) => x.id === limpo);
        if (e instanceof ErroRede && r) { store.set(r); return r; }
        throw e;
      }
      const j = rows && rows[0];
      if (!j) throw new Error('ID não encontrado. Confira o número ou faça o cadastro em "Primeira vez".');
      store.set({ id: j.id, nome: j.nome, unidade: j.unidade, curso: j.curso });
      return j;
    },
    // Partida do TearHero: o banco confere se o resultado é possível e calcula precisão e nota.
    // Sem internet, guarda na fila e devolve { pendente: true }.
    async registrar(r) {
      const j = store.get(); if (!j) throw new Error('Entre com seu ID antes de jogar.');
      const args = argsPartida(j, r);
      try {
        const res = await enviar(args);
        enviarFila();
        return res;
      } catch (e) {
        if (e instanceof ErroRede) {
          gravar(KEY_FILA, ler(KEY_FILA, []).concat([args]));
          return { pendente: true };
        }
        throw e;
      }
    },
    async ranking(dificuldade, unidade, limite, musica) {
      const args = { p_dificuldade: dificuldade || 'iniciante', p_unidade: unidade || null, p_limite: limite || 50 };
      try { return await rpc('ranking_tearhero', Object.assign({ p_musica: musica || null }, args)); }
      catch (e) { if (semFuncao(e) && !musica) return rpc('ranking_tearhero', args); throw e; }
    },
    async musicas() { try { return await rpc('musicas_tearhero', {}); } catch (_) { return []; } },
    async unidadesPopulares(limite) { try { return await rpc('unidades_populares', { p_limite: limite || 8 }); } catch (_) { return []; } }
  };
})();
