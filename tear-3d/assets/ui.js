/* Organização da página: tela inicial, abas (História, Produção, Circuito, Mais),
   linha do tempo e lugar do controle dos pedais. */
(function () {
  const $ = s => document.querySelector(s);
  const body = document.body;
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const setPanel = open => window.loomUI && window.loomUI.setPanel(open);
  const TITULOS = { historia: 'História', producao: 'Produção', circuito: 'Circuito dos pedais', mais: 'Mais opções' };

  /* ---------- tela inicial ---------- */
  function mostrarInicio() {
    if (window.loomAPI) window.loomAPI.select(null);
    setPanel(false);
    body.classList.add('home-on');
    const iso = document.querySelector('[data-view="iso"]'); if (iso) iso.click();
    setTimeout(() => { const b = $('#go-explorar'); if (b) b.focus(); }, 50);
  }
  function explorar() { body.classList.remove('home-on'); }
  $('#go-explorar').addEventListener('click', explorar);
  $('#go-jogar').addEventListener('click', () => window.Jogo && window.Jogo.iniciar());
  $('#home-btn').addEventListener('click', mostrarInicio);
  window.UI = { mostrarInicio, explorar, abrirAba };

  /* ---------- abas ---------- */
  const tabBtns = [...document.querySelectorAll('.tabs [data-tab]')];
  let abaAtual = null;
  function abrirAba(nome) {
    if (abaAtual === nome && body.classList.contains('panel-open')) { setPanel(false); return; }
    abaAtual = nome;
    document.querySelectorAll('#panel .tab').forEach(t => { t.hidden = t.dataset.tab !== nome; });
    $('#panel-title').textContent = TITULOS[nome] || '';
    $('#panel').scrollTop = 0;
    setPanel(true);
    marcarAbas();
  }
  function marcarAbas() {
    const aberto = body.classList.contains('panel-open');
    tabBtns.forEach(b => b.setAttribute('aria-pressed', String(aberto && b.dataset.tab === abaAtual)));
  }
  tabBtns.forEach(b => b.addEventListener('click', () => abrirAba(b.dataset.tab)));
  new MutationObserver(marcarAbas).observe(body, { attributes: true, attributeFilter: ['class'] });
  document.querySelectorAll('#panel .tab').forEach(t => { t.hidden = true; });

  // atalhos: H história, P produção
  window.addEventListener('keydown', e => {
    if (body.classList.contains('hero-on') || body.classList.contains('home-on')) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (!$('#jogo').hidden) return;
    if (e.key === 'p' || e.key === 'P') abrirAba('producao');
    else if (e.key === 'h' || e.key === 'H') abrirAba('historia');
  });

  /* ---------- peças uma a uma ---------- */
  $('#tour-btn').addEventListener('click', () => {
    const T = window.TEAR; if (!T) return;
    T.setSel(T.selected || T.TOUR[0]);
  });

  /* ---------- linha do tempo ---------- */
  const hist = $('#hist');
  if (hist && window.HISTORIA) {
    hist.innerHTML = window.HISTORIA.map((h, i) => `
      <li>
        <span class="hist-when">${esc(h.quando)}</span>
        <h3>${esc(h.titulo)}</h3>
        <p>${esc(h.texto)}</p>
        <div class="hist-foot">
          <a href="${esc(h.url)}" target="_blank" rel="noopener">Fonte: ${esc(h.fonte)}</a>
          ${h.peca ? `<button class="btn ghost small" data-peca="${esc(h.peca)}">Ver no tear</button>` : ''}
        </div>
      </li>`).join('');
    hist.addEventListener('click', e => {
      const b = e.target.closest('[data-peca]'); if (!b) return;
      if (window.innerWidth < 900) setPanel(false);
      window.TEAR.setSel(b.dataset.peca);
    });
  }

  /* ---------- controle dos pedais: na aba Circuito; no jogo, flutuando no canto ---------- */
  const slot = $('#hw-slot');
  function posicionarPedais() {
    const hud = document.getElementById('hw-status-badge');
    if (!hud || !slot) return;
    const noJogo = body.classList.contains('hero-on');
    if (noJogo && hud.parentElement !== body) body.appendChild(hud);
    else if (!noJogo && hud.parentElement !== slot) slot.appendChild(hud);
    if (!noJogo && hud.classList.contains('min')) { const m = document.getElementById('hw-min'); if (m) m.click(); }
  }
  new MutationObserver(posicionarPedais).observe(body, { attributes: true, attributeFilter: ['class'], childList: true });
  posicionarPedais();

  /* ---------- produção ao vivo: conta o que a pessoa tece ----------
     Ordem do tear: pedal esquerdo → batente → pedal direito → batente → volta ao começo.
     Cada pedal seguido do batente, na ordem, é uma passada (2 por volta completa).
     A ordem é a mesma do guia dos pedais (tear-hardware.js), que manda o evento 'tear:acao'.
     Vale para o ESP32 (USB/Bluetooth), os botões e as teclas. A animação automática não conta. */
  const pv = { passadas: 0, erros: 0, inicio: 0, ultima: 0, proximo: 'pedal_esq' };
  const NOME_PASSO = { pedal_esq: 'pedal esquerdo', batente_1: 'batente', pedal_dir: 'pedal direito', batente_2: 'batente' };
  window.prodVivo = {
    get passadas() { return pv.passadas; },
    cm() { return pv.passadas / ppc(); },
    rotulo() {
      return pv.passadas + (pv.passadas === 1 ? ' passada' : ' passadas') + ' · ' + fmtCm(pv.passadas / ppc());
    },
    zerar
  };
  function num(id, padrao) {
    const el = document.getElementById(id);
    const v = el ? parseFloat(String(el.value).replace(',', '.')) : NaN;
    return v > 0 ? v : padrao;
  }
  const ppc = () => num('p-ppc', 2);
  const comp = () => num('p-L', 60);
  const br = (v, d) => v.toFixed(d).replace('.', ',');
  function fmtCm(cm) { return cm < 100 ? br(cm, cm < 10 && cm % 1 ? 1 : 0) + ' cm' : br(cm / 100, 2) + ' m'; }
  function fmtTempo(min) {
    if (!isFinite(min) || min <= 0) return '–';
    if (min < 1) return Math.max(1, Math.round(min * 60)) + ' s';
    if (min < 60) return Math.round(min) + ' min';
    const h = Math.floor(min / 60), m = Math.round(min - h * 60);
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }

  function aoAcionar(d) {
    const agora = performance.now();
    pv.proximo = d.proximo || pv.proximo;
    let msg;
    if (!d.ok) {
      pv.erros++;
      msg = 'Fora da ordem. Agora é o ' + NOME_PASSO[pv.proximo] + '.';
    } else if (d.passada) {
      pv.passadas++;
      if (!pv.inicio) pv.inicio = agora;
      pv.ultima = agora;
      msg = 'Passada ' + pv.passadas + ' batida! Agora o ' + NOME_PASSO[pv.proximo] + '.';
    } else {
      msg = 'Cala aberta, a naveta passou. Agora o batente.';
    }
    desenharPV(msg, !d.ok, d.ok && d.passada);
  }

  function zerar() {
    pv.passadas = 0; pv.erros = 0; pv.inicio = 0; pv.ultima = 0; pv.proximo = 'pedal_esq';
    if (window.tearHW && window.tearHW.reset) window.tearHW.reset();
    desenharPV('Comece pelo pedal esquerdo.', false, false);
    set('pv-ult', '–');
  }

  const set = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  function desenharPV(msg, erro, contou) {
    const cm = pv.passadas / ppc(), L = comp();
    const pct = Math.min(100, (cm % L) / L * 100);
    const tapetes = Math.floor(cm / L);
    set('pv-pass', String(pv.passadas));
    set('pv-cm', fmtCm(cm));
    set('pv-tap', tapetes ? tapetes + (tapetes === 1 ? ' tapete + ' : ' tapetes + ') + Math.round(pct) + '%' : Math.round(pct) + '% do tapete');
    set('pv-err', String(pv.erros));
    const bar = document.getElementById('pv-bar'); if (bar) bar.style.width = pct.toFixed(1) + '%';
    // ritmo: passadas por minuto desde a primeira passada
    const min = pv.passadas > 1 ? (pv.ultima - pv.inicio) / 60000 : 0;
    const ritmo = min > 0 ? (pv.passadas - 1) / min : 0;
    set('pv-ritmo', ritmo ? br(ritmo, ritmo < 10 ? 1 : 0) + ' por min' : '–');
    const proj = document.getElementById('pv-proj');
    if (proj) {
      proj.hidden = !(ritmo && pv.passadas >= 4);
      if (!proj.hidden) {
        const minTapete = (L * ppc()) / ritmo;
        proj.textContent = 'Nesse ritmo, só tecendo, um tapete de ' + fmtCm(L) + ' leva cerca de ' + fmtTempo(minTapete) +
          ' (' + Math.round(L * ppc()) + ' passadas). Na oficina, contando preparo e acabamento, a artesã faz um a cada 2 h.';
      }
    }
    const m = document.getElementById('pv-msg');
    if (m && msg) { m.textContent = msg; m.dataset.tom = erro ? 'err' : contou ? 'ok' : ''; }
    if (msg) set('pv-ult', erro ? 'a última foi fora' : 'a última foi certa');
    document.querySelectorAll('#pv-ordem li[data-passo]').forEach((li) => {
      li.classList.toggle('vez', li.dataset.passo === pv.proximo);
    });
    const ordem = document.getElementById('pv-ordem');
    if (ordem && contou) { ordem.classList.remove('feito'); void ordem.offsetWidth; ordem.classList.add('feito'); }
  }

  window.addEventListener('tear:acao', (e) => { if (e.detail && e.detail.sensor) aoAcionar(e.detail); });
  const zb = document.getElementById('pv-zerar'); if (zb) zb.addEventListener('click', zerar);
  ['p-ppc', 'p-L'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('input', () => desenharPV('', false, false)); });
  desenharPV('Comece pelo pedal esquerdo.', false, false);
  set('pv-ult', '–');

  /* ---------- início ---------- */
  const params = new URLSearchParams(location.search);
  if (params.has('explorar')) explorar();
  if (params.has('jogar')) {
    const abrirJogo = () => window.Jogo && window.Jogo.iniciar();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', abrirJogo); else setTimeout(abrirJogo, 0);
  }
  if (params.has('explorar') || params.has('jogar')) history.replaceState(null, '', location.pathname);
})();
