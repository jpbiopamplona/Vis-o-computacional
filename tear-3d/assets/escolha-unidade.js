/* Escolha da unidade SENAI em um campo só: digite parte do nome ou da cidade ("simonsen", "brás", "taubaté")
   e toque no resultado. Sem digitar, aparecem as unidades mais escolhidas (no banco e neste computador)
   e a opção para quem não é do SENAI. Usado no TearHero (jogo.js) e em cadastro.html.

   const esc = EscolhaUnidade(elemento, { aoMudar(valor) {} });  esc.valor() → texto salvo no cadastro */
(function () {
  const VISITANTE = 'Visitante – não é do SENAI';
  const KEY_LOCAL = 'tear.unidades';
  const tira = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // nome curto para mostrar: "Faculdade SENAI São Paulo – Campus Roberto Simonsen" → "Campus Roberto Simonsen"
  const curto = (nome) => String(nome)
    .replace(/^Faculdade SENAI São Paulo – /, '')
    .replace(/^Faculdade de Tecnologia SENAI /, 'Faculdade ')
    .replace(/^Escola SENAI /, 'Escola ')
    .replace(/"/g, '');

  let lista = null;
  function unidades() {
    if (lista) return lista;
    const U = window.SENAI_SP || { faculdades: [], escolas: [] };
    lista = [];
    [['faculdade', U.faculdades], ['escola', U.escolas]].forEach(([tipo, l]) => (l || []).forEach((u) => {
      const valor = u.nome + ' – ' + u.cidade;
      lista.push({ valor, nome: u.nome, cidade: u.cidade, tipo, curto: curto(u.nome), busca: tira(u.nome + ' ' + u.cidade + ' ' + tipo) });
    }));
    return lista;
  }
  const porValor = (v) => unidades().find((u) => u.valor === v);

  function buscar(q) {
    const toks = tira(q).split(/[^a-z0-9]+/).filter((t) => t.length > 0);
    if (!toks.length) return [];
    const out = [];
    for (const u of unidades()) {
      const palavras = u.busca.split(/[^a-z0-9]+/);
      let pts = 0, ok = true;
      for (const t of toks) {
        if (!u.busca.includes(t)) { ok = false; break; }
        pts += palavras.some((w) => w.startsWith(t)) ? 3 : 1;
        if (palavras.includes(t)) pts += 1;
      }
      if (ok) out.push({ u, pts: pts + (u.tipo === 'faculdade' ? 0.5 : 0) });
    }
    return out.sort((a, b) => b.pts - a.pts || a.u.curto.localeCompare(b.u.curto)).slice(0, 7).map((x) => x.u);
  }

  // unidades usadas neste computador (o estande costuma receber gente das mesmas unidades)
  const usadasAqui = () => { try { return JSON.parse(localStorage.getItem(KEY_LOCAL) || '{}'); } catch (_) { return {}; } };
  function contarUso(v) {
    if (!v) return;
    const m = usadasAqui(); m[v] = (m[v] || 0) + 1;
    try { localStorage.setItem(KEY_LOCAL, JSON.stringify(m)); } catch (_) {}
  }

  let populares = null;
  async function carregarPopulares() {
    if (populares) return populares;
    let doBanco = [];
    try { doBanco = window.Conta && window.Conta.unidadesPopulares ? await window.Conta.unidadesPopulares(8) : []; } catch (_) {}
    const placar = {};
    (doBanco || []).forEach((r) => { placar[r.unidade] = (placar[r.unidade] || 0) + r.jogadores; });
    Object.entries(usadasAqui()).forEach(([v, n]) => { placar[v] = (placar[v] || 0) + n * 3; });
    populares = Object.entries(placar).filter(([v]) => v !== VISITANTE).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v]) => v);
    return populares;
  }
  function rotulo(v) {
    const u = porValor(v);
    if (u) return { titulo: u.curto, sub: u.cidade };
    if (v === VISITANTE) return { titulo: 'Visitante', sub: 'não sou do SENAI' };
    const partes = String(v).split(' – ');
    return { titulo: curto(partes[0]), sub: partes[1] || '' };
  }

  window.EscolhaUnidade = function (el, opts) {
    opts = opts || {};
    let valor = '';
    let ativo = -1;
    el.classList.add('eu');
    el.innerHTML = `
      <div class="eu-sel" hidden><span class="eu-ok">✓</span><span class="eu-nome"></span><button type="button" class="eu-trocar">trocar</button></div>
      <div class="eu-busca">
        <input class="in" type="search" autocomplete="off" spellcheck="false" placeholder="Digite o nome ou a cidade (ex.: Simonsen, Brás, Taubaté)" aria-label="Buscar unidade SENAI">
        <div class="eu-lista" role="listbox"></div>
      </div>`;
    const sel = el.querySelector('.eu-sel'), busca = el.querySelector('.eu-busca');
    const input = el.querySelector('input'), caixa = el.querySelector('.eu-lista');

    function escolher(v) {
      valor = v;
      const r = rotulo(v);
      el.querySelector('.eu-nome').innerHTML = `<b>${esc(r.titulo)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}`;
      sel.hidden = false; busca.hidden = true;
      if (opts.aoMudar) opts.aoMudar(v);
    }
    function trocar() {
      valor = ''; sel.hidden = true; busca.hidden = false; input.value = '';
      desenhar(); input.focus();
      if (opts.aoMudar) opts.aoMudar('');
    }
    function item(v, extra) {
      const r = rotulo(v);
      return `<button type="button" class="eu-item${extra || ''}" role="option" data-v="${esc(v)}"><b>${esc(r.titulo)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</button>`;
    }
    async function desenhar() {
      const q = input.value.trim();
      ativo = -1;
      if (!q) {
        const pop = await carregarPopulares();
        if (input.value.trim()) return;  // a pessoa começou a digitar enquanto carregava
        caixa.innerHTML = (pop.length ? `<p class="eu-dica">Mais escolhidas</p>` + pop.map((v) => item(v)).join('') : '') +
          item(VISITANTE, ' eu-visitante');
        return;
      }
      const res = buscar(q);
      caixa.innerHTML = res.length
        ? res.map((u) => item(u.valor)).join('')
        : `<p class="eu-dica">Nenhuma unidade com "${esc(q)}".</p>` +
          (q.length >= 3 ? `<button type="button" class="eu-item eu-livre" data-v="${esc(q)}"><b>Usar "${esc(q)}"</b><small>escrever a unidade como está</small></button>` : '') +
          item(VISITANTE, ' eu-visitante');
    }
    function marcar() {
      const itens = [...caixa.querySelectorAll('.eu-item')];
      itens.forEach((b, i) => b.classList.toggle('on', i === ativo));
      if (itens[ativo]) itens[ativo].scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('input', desenhar);
    input.addEventListener('keydown', (e) => {
      const itens = caixa.querySelectorAll('.eu-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); ativo = Math.min(itens.length - 1, ativo + 1); marcar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ativo = Math.max(0, ativo - 1); marcar(); }
      else if (e.key === 'Enter') {
        const alvo = itens[ativo >= 0 ? ativo : 0];
        if (alvo && input.value.trim()) { e.preventDefault(); escolher(alvo.dataset.v); }
      }
    });
    caixa.addEventListener('click', (e) => { const b = e.target.closest('.eu-item'); if (b) escolher(b.dataset.v); });
    el.querySelector('.eu-trocar').addEventListener('click', trocar);
    desenhar();

    return {
      valor: () => valor,
      definir: (v) => (v ? escolher(v) : trocar()),
      foco: () => (valor ? el.querySelector('.eu-trocar').focus() : input.focus()),
      confirmarUso: () => contarUso(valor)
    };
  };
  window.EscolhaUnidade.VISITANTE = VISITANTE;
  window.EscolhaUnidade.buscar = buscar;
})();
