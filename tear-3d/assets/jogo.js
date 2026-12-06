/* Jogar (extra): 1) quem é você (já tenho ID / primeira vez) → 2) nível → 3) jogo → 4) resultado.
   O resultado vai sozinho para o ranking do nível jogado; "Próxima pessoa" sai da conta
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
    if (j) telaPronto(j); else telaQuem('id');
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
    $('#j-out').addEventListener('click', () => { Conta.sair(); telaQuem('id'); });
    $('#j-cancel').addEventListener('click', fechar);
    setTimeout(() => $('#j-go').focus(), 30);
  }

  function telaQuem(aba) {
    card.innerHTML = `
      <p class="ov-step">TearHero</p>
      <h2 id="jogo-h">Quem vai jogar?</h2>
      <div class="seg glass ov-tabs" role="tablist">
        <button role="tab" data-aba="id" aria-pressed="${aba === 'id'}">Já tenho ID</button>
        <button role="tab" data-aba="novo" aria-pressed="${aba === 'novo'}">Primeira vez</button>
      </div>
      <div id="j-body"></div>
      <div class="ov-row"><button class="btn ghost" id="j-cancel">Voltar</button></div>`;
    card.querySelectorAll('[data-aba]').forEach(b => b.addEventListener('click', () => telaQuem(b.dataset.aba)));
    $('#j-cancel').addEventListener('click', fechar);
    if (aba === 'id') formId(); else formNovo();
  }

  function formId() {
    $('#j-body').innerHTML = `
      <form id="j-fid" autocomplete="off">
        <label class="fld"><span>Seu ID</span><input class="in id" id="j-id" placeholder="TEAR-0001"></label>
        <div class="ov-err" id="j-err"></div>
        <div class="ov-row"><button class="btn big" type="submit" id="j-enter">Entrar</button></div>
      </form>`;
    $('#j-fid').addEventListener('submit', async e => {
      e.preventDefault();
      const b = $('#j-enter'), err = $('#j-err'), v = $('#j-id').value;
      if (!v.trim()) { err.textContent = 'Digite seu ID.'; return; }
      b.disabled = true; b.textContent = 'Entrando…'; err.textContent = '';
      try { telaPronto(await Conta.entrar(v)); }
      catch (x) { err.textContent = x.message; b.disabled = false; b.textContent = 'Entrar'; }
    });
    setTimeout(() => $('#j-id').focus(), 30);
  }

  function formNovo() {
    const U = window.SENAI_SP;
    $('#j-body').innerHTML = `
      <form id="j-fnovo" novalidate autocomplete="off">
        <label class="fld"><span>Nome</span><input class="in" id="j-nome" maxlength="80" placeholder="Como quer aparecer no ranking"></label>
        <label class="fld"><span>Unidade SENAI</span>
          <input class="in" id="j-filtro" type="search" placeholder="Filtrar: cidade ou nome (ex.: Suzano)" style="margin-bottom:6px">
          <select class="in" id="j-un"></select></label>
        <label class="fld"><span>Curso</span><input class="in" id="j-curso" list="j-cursos" maxlength="100" placeholder="Digite ou escolha"><datalist id="j-cursos"></datalist></label>
        <label class="chk"><input type="checkbox" id="j-ok"><span>Concordo que meu nome, unidade e curso apareçam no ranking.</span></label>
        <div class="ov-err" id="j-err"></div>
        <div class="ov-row"><button class="btn big" type="submit" id="j-send">Gerar meu ID</button></div>
      </form>`;
    const sel = $('#j-un');
    const fill = q => {
      const nq = norm(q || ''), keep = u => !nq || norm(u.nome + ' ' + u.cidade).includes(nq);
      let n = 0, html = '<option value="">Escolha a unidade…</option>';
      [['Faculdades e campi', U.faculdades], ['Escolas SENAI', U.escolas]].forEach(([g, l]) => {
        const it = l.filter(keep); if (!it.length) return;
        html += `<optgroup label="${g}">` + it.map(u => { n++; return `<option value="${esc(u.nome + ' – ' + u.cidade)}">${esc(u.cidade + ' — ' + u.nome)}</option>`; }).join('') + '</optgroup>';
      });
      sel.innerHTML = html; if (n === 1) sel.selectedIndex = 1;
    };
    fill('');
    $('#j-filtro').addEventListener('input', e => fill(e.target.value));
    $('#j-cursos').innerHTML = window.CURSOS_SUGERIDOS.map(c => `<option value="${esc(c)}">`).join('');
    $('#j-fnovo').addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#j-err'), b = $('#j-send');
      const nome = $('#j-nome').value.trim(), unidade = sel.value, curso = $('#j-curso').value.trim();
      if (nome.length < 2) { err.textContent = 'Digite seu nome.'; return; }
      if (!unidade) { err.textContent = 'Escolha sua unidade SENAI.'; return; }
      if (curso.length < 2) { err.textContent = 'Informe o curso.'; return; }
      if (!$('#j-ok').checked) { err.textContent = 'Marque a autorização para aparecer no ranking.'; return; }
      b.disabled = true; b.textContent = 'Gerando…'; err.textContent = '';
      try {
        const j = await Conta.cadastrar(nome, unidade, curso);
        card.innerHTML = `
          <p class="ov-step">Cadastro feito</p>
          <h2 id="jogo-h">Seu ID é</h2>
          <div class="big-id">${esc(j.id)}</div>
          <p>Anote ou tire uma foto: com ele você joga de novo e aparece no ranking.</p>
          <div class="ov-row"><button class="btn big" id="j-go">Começar</button></div>`;
        $('#j-go').addEventListener('click', jogar);
        $('#j-go').focus();
      } catch (x) { err.textContent = 'Não foi possível cadastrar: ' + x.message; b.disabled = false; b.textContent = 'Gerar meu ID'; }
    });
    setTimeout(() => $('#j-nome').focus(), 30);
  }

  // Com o cartão aberto, o teclado é só dele (o jogo e os pedais virtuais não reagem)
  window.addEventListener('keydown', e => {
    if (ov.hidden) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') fechar();
  }, true);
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
    try {
      const res = await Conta.registrar(r);
      const recorde = res.melhor === res.pontos;
      const el = slot(`<span>${recorde ? '<b>Novo recorde pessoal!</b> ' : ''}${esc(primeiroNome(j.nome))}, você está em <b>${res.posicao}º de ${res.total}</b> no nível ${esc(r.nivel)}${recorde ? '' : ` (seu melhor: ${fmt(res.melhor)})`}.</span>
        <a class="th-btn-secondary" href="ranking.html?nivel=${encodeURIComponent(r.dificuldade)}" target="_blank" rel="noopener">Ver ranking</a>
        <button type="button" class="th-btn-secondary" id="th-next">Próxima pessoa</button>`, r);
      if (el) el.querySelector('#th-next').addEventListener('click', proximaPessoa);
    } catch (x) {
      const el = slot(`<span>Não foi possível salvar: ${esc(x.message)}</span><button type="button" class="th-btn-secondary" id="th-retry">Tentar de novo</button><button type="button" class="th-btn-secondary" id="th-next">Próxima pessoa</button>`, r);
      if (el) { el.querySelector('#th-retry').addEventListener('click', () => salvar(r)); el.querySelector('#th-next').addEventListener('click', proximaPessoa); }
    }
  }
  window.addEventListener('tearhero:fim', e => { rodada++; salvar(Object.assign({ modo: modoAtual(), rodada }, e.detail)); });
  // músicas: o recorde fica só neste computador (o motor já escreve a mensagem); aqui só entra o "Próxima pessoa"
  window.addEventListener('tearhero:track-fim', () => {
    rodada++;
    const el = $('#th-rank-save'); if (!el) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'th-btn-secondary'; b.textContent = 'Próxima pessoa';
    b.addEventListener('click', proximaPessoa);
    el.appendChild(b);
  });

  window.Jogo = { iniciar };
})();
