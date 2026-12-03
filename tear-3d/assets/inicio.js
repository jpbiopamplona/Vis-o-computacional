/* Tela de início (conta do jogador) e ligação do TearHero com o ranking.
   - Ao abrir o site: entrar com o ID, criar cadastro ou só explorar.
   - Ao terminar uma peça no TearHero, o resultado vai para o ranking do nível jogado. */
(function () {
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const primeiroNome = n => String(n || '').trim().split(/\s+/)[0];
  const fmt = n => Number(n || 0).toLocaleString('pt-BR');

  const start = $('#start'), card = $('#start-card'), acct = $('#acct');
  let pendente = null;            // resultado esperando login para ser salvo
  let depoisDeEntrar = null;      // ação a executar depois do login
  let rodada = 0;                 // evita que um salvamento lento sobrescreva o resultado de uma partida mais nova

  const COMO = `<div class="rules"><b>TearHero:</b> as notas descem em três trilhas, uma para cada parte do tear:
    <b>pedal esquerdo</b>, <b>batente</b> e <b>pedal direito</b>. Acione na hora certa, pelos pedais do ESP32 ou pelas teclas
    <b>1 · 2 · 3</b> (ou A · S · D). Cada acerto tece uma fileira da peça; quando ela fica pronta, sua pontuação entra no ranking do nível que você escolheu.</div>`;

  function abrirJogo() {
    closeStart();
    if (window.TearHero && !window.TearHero.isOpen()) window.TearHero.open();
  }

  /* ---------- conta na barra superior ---------- */
  function renderAcct() {
    if (!acct) return;
    const j = Conta.atual();
    acct.innerHTML = j
      ? `<span class="acct-id">${esc(j.id)}</span><span class="acct-nome">${esc(primeiroNome(j.nome))}</span>
         <button class="btn" id="acct-go">Jogar TearHero</button><a class="btn ghost" href="ranking.html">Ranking</a>`
      : `<button class="btn" id="acct-go">Entrar e jogar</button><a class="btn ghost" href="ranking.html">Ranking</a>`;
    $('#acct-go').addEventListener('click', () => (Conta.atual() ? abrirJogo() : openStart()));
  }

  /* ---------- tela de início ---------- */
  function openStart(msg) {
    const j = Conta.atual();
    if (j) {
      card.innerHTML = `
        <h2 id="start-h">Olá, ${esc(primeiroNome(j.nome))}!</h2>
        <div class="me"><span class="acct-id">${esc(j.id)}</span><b>${esc(j.nome)}</b><span>${esc(j.unidade)}</span><span>${esc(j.curso)}</span></div>
        ${COMO}
        <div class="ov-row"><button class="btn" id="st-go">Jogar TearHero</button></div>
        <div class="ov-row"><a class="btn ghost" href="ranking.html">Ver ranking</a><button class="btn ghost" id="st-skip">Só explorar o tear</button></div>
        <button class="ov-link" id="st-out">Não é você? Trocar de conta</button>`;
      $('#st-go').addEventListener('click', abrirJogo);
      $('#st-out').addEventListener('click', () => { Conta.sair(); renderAcct(); openStart(); });
    } else {
      card.innerHTML = `
        <h2 id="start-h">Raízes do Tear</h2>
        <p>${pendente ? 'Entre com seu ID para salvar este resultado no ranking.' : 'Entre com seu ID para jogar o TearHero e aparecer no ranking. Se ainda não tem, o cadastro leva 30 segundos.'}</p>
        ${pendente ? '' : COMO}
        <form id="st-form" autocomplete="off">
          <label class="fld" style="margin-top:0"><span>Já tenho ID</span>
            <input class="in id" id="st-id" placeholder="TEAR-0001" aria-describedby="st-err"></label>
          <div class="ov-err" id="st-err">${esc(msg || '')}</div>
          <div class="ov-row"><button class="btn" type="submit" id="st-enter">Entrar</button></div>
        </form>
        <div class="ov-sep">ou</div>
        <div class="ov-row"><a class="btn ghost" href="cadastro.html?volta=jogo" ${pendente ? 'target="_blank" rel="noopener"' : ''}>Criar cadastro e gerar meu ID</a></div>
        <div class="ov-row"><button class="btn ghost" id="st-skip">${pendente ? 'Agora não' : 'Só explorar o tear'}</button></div>`;
      $('#st-form').addEventListener('submit', async e => {
        e.preventDefault();
        const b = $('#st-enter'), err = $('#st-err'), v = $('#st-id').value;
        if (!v.trim()) { err.textContent = 'Digite seu ID.'; return; }
        b.disabled = true; b.textContent = 'Entrando…'; err.textContent = '';
        try {
          await Conta.entrar(v); renderAcct();
          const next = depoisDeEntrar || (pendente ? () => salvar(pendente) : null); depoisDeEntrar = null;
          if (next) { closeStart(); next(); } else openStart();
        } catch (x) { err.textContent = x.message; b.disabled = false; b.textContent = 'Entrar'; }
      });
      setTimeout(() => { const i = $('#st-id'); if (i) i.focus(); }, 50);
    }
    $('#st-skip').addEventListener('click', () => {
      if (!pendente) { try { sessionStorage.setItem('tear.explorar', '1'); } catch (_) {} }
      depoisDeEntrar = null; closeStart();
    });
    start.hidden = false;
  }
  function closeStart() { start.hidden = true; }
  start.addEventListener('click', e => { if (e.target === start) closeStart(); });

  // Com a tela de início aberta, o teclado é só dela (o jogo e os pedais virtuais não reagem)
  window.addEventListener('keydown', e => {
    if (start.hidden) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') closeStart();
  }, true);

  /* ---------- resultado do TearHero → ranking ---------- */
  function modoAtual() {
    const m = window.tearHW && window.tearHW.mode ? window.tearHW.mode() : 'virtual';
    return m === 'serial' ? 'usb' : m === 'ws' ? 'bridge' : 'virtual';
  }

  function slot(html, r) { if (r && r.rodada !== rodada) return null; const el = $('#th-rank-save'); if (el) el.innerHTML = html; return el; }

  async function salvar(r) {
    const j = Conta.atual();
    if (!j) {
      pendente = r;
      const el = slot(`<span>Quer este resultado no ranking?</span><button type="button" class="th-btn-secondary" id="th-rank-login">Entrar com meu ID</button>`, r);
      const b = el && el.querySelector('#th-rank-login');
      if (b) b.addEventListener('click', () => { depoisDeEntrar = () => salvar(pendente); openStart(); });
      return;
    }
    pendente = null;
    slot(`<span>Salvando no ranking como <b>${esc(j.id)}</b>…</span>`, r);
    try {
      const res = await Conta.registrar(r);
      const recorde = res.melhor === res.pontos;
      slot(`<span>${recorde ? '<b>Novo recorde pessoal!</b> ' : ''}${esc(primeiroNome(j.nome))}, você está em <b>${res.posicao}º de ${res.total}</b> no nível ${esc(r.nivel)}${recorde ? '' : ` (seu melhor: ${fmt(res.melhor)})`}.</span>
        <a class="th-btn-secondary" href="ranking.html?nivel=${encodeURIComponent(r.dificuldade)}">Ver ranking</a>`, r);
    } catch (x) {
      const el = slot(`<span>Não foi possível salvar: ${esc(x.message)}</span><button type="button" class="th-btn-secondary" id="th-rank-retry">Tentar de novo</button>`, r);
      const b = el && el.querySelector('#th-rank-retry');
      if (b) b.addEventListener('click', () => salvar(r));
    }
  }
  window.addEventListener('tearhero:fim', e => { rodada++; salvar(Object.assign({ modo: modoAtual(), rodada }, e.detail)); });

  // Cadastro feito em outra aba: a conta aparece aqui também (e salva o resultado que estava esperando)
  window.addEventListener('storage', e => {
    if (e.key !== 'tear.jogador') return;
    renderAcct();
    if (Conta.atual() && pendente) { closeStart(); salvar(pendente); }
    else if (!start.hidden) openStart();
  });

  /* ---------- início ---------- */
  const mb = $('#menu-desafio');
  if (mb) mb.addEventListener('click', () => { const b = $('#panel-close'); if (b) b.click(); Conta.atual() ? abrirJogo() : openStart(); });
  renderAcct();
  const params = new URLSearchParams(location.search);
  let explorar = false; try { explorar = sessionStorage.getItem('tear.explorar') === '1'; } catch (_) {}
  const celular = window.matchMedia('(max-width: 900px)').matches;
  if (params.has('jogar') || (!explorar && !celular)) openStart();
  if (params.has('jogar')) history.replaceState(null, '', location.pathname);
})();
