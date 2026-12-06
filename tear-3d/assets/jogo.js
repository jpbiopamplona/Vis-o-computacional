/* Jogar (extra): 1) quem é você (primeira vez / já joguei) → 2) música e nível → 3) jogo → 4) resultado.
   Toda partida (música ou Ritmo Livre) vai sozinha para o ranking daquela música e nível; "Próxima pessoa" sai da conta
   para o próximo visitante do estande. */
(function () {
  const $ = s => document.querySelector(s);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const primeiroNome = n => String(n || '').trim().split(/\s+/)[0];
  const fmt = n => Number(n || 0).toLocaleString('pt-BR');
  const norm = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const ov = $('#jogo'), card = $('#jogo-card');
  let rodada = 0;

  function fechar() { ov.hidden = true; }
  function abrir() { ov.hidden = false; }

  /* ---------- passo 1: quem é você ---------- */
  function iniciar() {
    if (window.loomAPI) window.loomAPI.select(null);
    if (window.loomUI) window.loomUI.setPanel(false);
    if (window.TearHero && window.TearHero.preload) window.TearHero.preload();
    const j = Conta.atual();
    if (j) telaPronto(j); else telaQuem('novo');
    abrir();
  }

  function telaPronto(j) {
    card.innerHTML = `
      <p class="ov-step">TearHero</p>
      <h2 id="jogo-h">Olá, ${esc(primeiroNome(j.nome))}!</h2>
      <div class="me"><span class="acct-id">${esc(j.id)}</span><b>${esc(j.nome)}</b><span>${esc(j.unidade)}</span></div>
      <p>No TearHero as notas descem em três trilhas: <b>pedal esquerdo</b>, <b>batente</b> e <b>pedal direito</b>. Acione na hora certa pelos pedais ou pelas teclas <b>1 · 2 · 3</b>. Cada acerto tece uma fileira do tecido.</p>
      <div class="ov-row"><button class="btn big" id="j-go">Começar</button></div>
      <div class="ov-row"><button class="btn ghost" id="j-out">Não sou eu</button><button class="btn ghost" id="j-cancel">Voltar</button></div>`;
    $('#j-go').addEventListener('click', jogar);
    $('#j-out').addEventListener('click', () => { Conta.sair(); telaQuem('novo'); });
    $('#j-cancel').addEventListener('click', fechar);
    setTimeout(() => $('#j-go').focus(), 30);
  }

  function telaQuem(aba) {
    const recentes = Conta.recentes ? Conta.recentes() : [];
    card.innerHTML = `
      <p class="ov-step">TearHero</p>
      <h2 id="jogo-h">Quem vai jogar?</h2>
      <div class="seg glass ov-tabs" role="tablist">
        <button role="tab" data-aba="novo" aria-pressed="${aba === 'novo'}">Primeira vez</button>
        <button role="tab" data-aba="id" aria-pressed="${aba === 'id'}">Já joguei${recentes.length ? ` <span class="ov-badge">${recentes.length}</span>` : ''}</button>
      </div>
      <div id="j-body"></div>
      <div class="ov-row"><button class="btn ghost" id="j-cancel">Voltar</button></div>`;
    card.querySelectorAll('[data-aba]').forEach(b => b.addEventListener('click', () => telaQuem(b.dataset.aba)));
    $('#j-cancel').addEventListener('click', fechar);
    if (aba === 'id') formId(recentes); else formNovo();
  }

  function formId(recentes) {
    $('#j-body').innerHTML = `
      ${recentes.length ? `<p class="ov-sub">Jogou neste computador? Toque no seu nome:</p>
      <div class="ov-recentes">${recentes.map(r => `<button type="button" class="ov-rec" data-id="${esc(r.id)}"><b>${esc(r.nome)}</b><small>${esc(r.id)}</small></button>`).join('')}</div>
      <p class="ov-sub">Ou digite seu ID:</p>` : ''}
      <form id="j-fid" autocomplete="off" class="ov-inline">
        <label class="fld"><span>${recentes.length ? 'ID' : 'Seu ID (só o número já serve)'}</span><input class="in id" id="j-id" inputmode="numeric" placeholder="ex.: 12 ou TEAR-0012"></label>
        <button class="btn big" type="submit" id="j-enter">Entrar</button>
      </form>
      <div class="ov-err" id="j-err"></div>`;
    const entrar = async (v, b) => {
      const err = $('#j-err');
      if (!String(v).trim()) { err.textContent = 'Digite seu ID.'; return; }
      if (b) { b.disabled = true; }
      err.textContent = 'Entrando…';
      try { telaPronto(await Conta.entrar(v)); }
      catch (x) { err.textContent = x.message; if (b) b.disabled = false; }
    };
    card.querySelectorAll('.ov-rec').forEach(b => b.addEventListener('click', () => entrar(b.dataset.id, b)));
    $('#j-fid').addEventListener('submit', e => { e.preventDefault(); entrar($('#j-id').value, $('#j-enter')); });
    setTimeout(() => (recentes.length ? card.querySelector('.ov-rec') : $('#j-id')).focus(), 30);
  }

  function formNovo() {
    const cursos = (window.CURSOS_SUGERIDOS || []).slice(0, 6);
    $('#j-body').innerHTML = `
      <form id="j-fnovo" novalidate autocomplete="off">
        <label class="fld"><span>Nome</span><input class="in" id="j-nome" maxlength="80" placeholder="Como quer aparecer no ranking" autocapitalize="words"></label>
        <div class="fld"><span>Unidade</span><div id="j-un"></div></div>
        <div class="fld"><span>Curso <small class="ov-opc">(opcional)</small></span>
          <div class="ov-chips" id="j-chips">${cursos.map(c => `<button type="button" class="ov-chip" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <input class="in" id="j-curso" list="j-cursos" maxlength="100" placeholder="Ou digite o seu"><datalist id="j-cursos"></datalist></div>
        <label class="chk"><input type="checkbox" id="j-ok"><span>Concordo que meu nome, unidade e curso apareçam no ranking.</span></label>
        <div class="ov-err" id="j-err"></div>
        <div class="ov-row"><button class="btn big" type="submit" id="j-send">Gerar meu ID</button></div>
      </form>`;
    const un = window.EscolhaUnidade($('#j-un'), {});
    const curso = $('#j-curso');
    $('#j-cursos').innerHTML = (window.CURSOS_SUGERIDOS || []).map(c => `<option value="${esc(c)}">`).join('');
    const marcarChips = () => card.querySelectorAll('.ov-chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === curso.value.trim())));
    $('#j-chips').addEventListener('click', e => {
      const b = e.target.closest('.ov-chip'); if (!b) return;
      curso.value = curso.value.trim() === b.dataset.c ? '' : b.dataset.c; marcarChips();
    });
    curso.addEventListener('input', marcarChips);
    $('#j-fnovo').addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#j-err'), b = $('#j-send');
      const nome = $('#j-nome').value.trim(), unidade = un.valor(), c = curso.value.trim();
      if (nome.length < 2) { err.textContent = 'Digite seu nome.'; $('#j-nome').focus(); return; }
      if (!unidade) { err.textContent = 'Escolha a unidade (ou "Visitante").'; un.foco(); return; }
      if (!$('#j-ok').checked) { err.textContent = 'Marque a autorização para aparecer no ranking.'; return; }
      b.disabled = true; b.textContent = 'Gerando…'; err.textContent = '';
      try {
        const j = await Conta.cadastrar(nome, unidade, c.length >= 2 ? c : 'Não informado');
        un.confirmarUso();
        card.innerHTML = `
          <p class="ov-step">Cadastro feito</p>
          <h2 id="jogo-h">Seu ID é</h2>
          <div class="big-id">${esc(j.id)}</div>
          <p>Para jogar de novo, é só digitar <b>${esc(String(Number(String(j.id).replace(/\D/g, ''))))}</b> em "Já joguei". Neste computador, seu nome também aparece lá.</p>
          <div class="ov-row"><button class="btn big" id="j-go">Começar</button></div>`;
        $('#j-go').addEventListener('click', jogar);
        $('#j-go').focus();
      } catch (x) { err.textContent = 'Não foi possível cadastrar: ' + x.message; b.disabled = false; b.textContent = 'Gerar meu ID'; }
    });
    setTimeout(() => $('#j-nome').focus(), 30);
  }

  // Com o cartão aberto, o teclado é só dele (o jogo e os pedais virtuais não reagem).
  // Teclas dentro do cartão chegam aos campos (Enter, setas) e param no próprio cartão;
  // teclas fora dele são barradas antes de chegar aos pedais.
  window.addEventListener('keydown', e => {
    if (ov.hidden) return;
    if (e.key === 'Escape') { fechar(); e.stopImmediatePropagation(); return; }
    if (!ov.contains(e.target)) e.stopImmediatePropagation();
  }, true);
  ['keydown', 'keyup'].forEach(t => ov.addEventListener(t, e => e.stopPropagation()));
  ov.addEventListener('click', e => { if (e.target === ov) fechar(); });

  /* ---------- passos 2 e 3: nível e jogo (telas do TearHero) ---------- */
  function jogar() {
    fechar();
    document.body.classList.remove('home-on');
    if (window.TearHero && !window.TearHero.isOpen()) window.TearHero.open();
  }
  // ao sair do jogo, volta para a tela inicial
  window.addEventListener('tearhero:fechou', () => { if (window.UI) window.UI.mostrarInicio(); });

  /* ---------- passo 4: resultado → ranking ---------- */
  function modoAtual() {
    const m = window.tearHW && window.tearHW.mode ? window.tearHW.mode() : 'virtual';
    return m === 'serial' ? 'usb' : m === 'ble' ? 'ble' : m === 'ws' ? 'bridge' : 'virtual';
  }
  function slot(html, r) { if (r && r.rodada !== rodada) return null; const el = $('#th-rank-save'); if (el) el.innerHTML = html; return el; }
  function proximaPessoa() {
    Conta.sair();
    if (window.TearHero) window.TearHero.close();
    setTimeout(iniciar, 0);
  }
  async function salvar(r) {
    const j = Conta.atual();
    if (!j) {
      const el = slot(`<span>Para entrar no ranking, jogue com um ID.</span><button type="button" class="th-btn-secondary" id="th-next">Entrar com ID</button>`, r);
      if (el) el.querySelector('#th-next').addEventListener('click', proximaPessoa);
      return;
    }
    slot(`<span>Salvando no ranking como <b>${esc(j.id)}</b>…</span>`, r);
    const linkRanking = `ranking.html?nivel=${encodeURIComponent(r.dificuldade)}${r.musica ? '&musica=' + encodeURIComponent(r.musica) : ''}`;
    const botoes = `<a class="th-btn-secondary" href="${linkRanking}" target="_blank" rel="noopener">Ver ranking</a>
        <button type="button" class="th-btn-secondary" id="th-next">Próxima pessoa</button>`;
    try {
      const res = await Conta.registrar(r);
      let texto;
      if (res && res.pendente) {
        texto = `<span>Sem internet agora: a partida de ${esc(primeiroNome(j.nome))} ficou guardada neste computador e vai para o ranking quando a conexão voltar.</span>`;
      } else {
        const recorde = res.melhor === res.pontos;
        const onde = r.musicaTitulo ? ` em <b>${esc(r.musicaTitulo)}</b>` : '';
        texto = `<span>${recorde ? '<b>Novo recorde pessoal!</b> ' : ''}${esc(primeiroNome(j.nome))}, você está em <b>${res.posicao}º de ${res.total}</b>${onde} no nível ${esc(r.nivel)}${recorde ? '' : ` (seu melhor: ${fmt(res.melhor)})`}.</span>`;
      }
      const el = slot(texto + botoes, r);
      if (el) el.querySelector('#th-next').addEventListener('click', proximaPessoa);
    } catch (x) {
      const el = slot(`<span>Não foi possível salvar: ${esc(x.message)}</span><button type="button" class="th-btn-secondary" id="th-retry">Tentar de novo</button><button type="button" class="th-btn-secondary" id="th-next">Próxima pessoa</button>`, r);
      if (el) { el.querySelector('#th-retry').addEventListener('click', () => salvar(r)); el.querySelector('#th-next').addEventListener('click', proximaPessoa); }
    }
  }
  // Ritmo Livre
  window.addEventListener('tearhero:fim', e => {
    rodada++;
    salvar(Object.assign({ modo: modoAtual(), rodada, musica: 'ritmo-livre', musicaTitulo: 'Ritmo Livre' }, e.detail));
  });
  // Músicas: também vão para o ranking (por música e nível); o recorde local continua no navegador
  window.addEventListener('tearhero:track-fim', e => {
    rodada++;
    const d = e.detail || {};
    salvar(Object.assign({ modo: modoAtual(), rodada, musica: d.trackId, musicaTitulo: d.title }, d));
  });

  window.Jogo = { iniciar };
})();
