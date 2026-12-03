/**
 * TEAR HERO – Engine Rítmica, Overlay Glassmorphism e Integração 3D/ESP32
 *
 * Controlado pelos sensores físicos do ESP32 (pedal_esq, batente, pedal_dir)
 * via window.loomHardwareInput e totalmente compatível com modo virtual
 * (mouse e teclado 1/A, 2/S, 3/D, Espaço, Esc).
 */
(function () {
  const LANES = [
    { id: 'pedal_esq', label: 'Esq', keyHint: '1 / A', icon: '◀', color: '#3498db', glow: '#74c0fc', hitSound: 'hit_left' },
    { id: 'batente',   label: 'Bat', keyHint: '2 / S', icon: '▼', color: '#2ecc71', glow: '#69f0ae', hitSound: 'hit_center' },
    { id: 'pedal_dir', label: 'Dir', keyHint: '3 / D', icon: '▶', color: '#f39c12', glow: '#ffd166', hitSound: 'hit_right' }
  ];

  const SENSOR_TO_LANE = {
    pedal_esq: 0,
    batente: 1,
    pedal_dir: 2
  };

  const DIFFICULTIES = [
    {
      id: 'iniciante',
      name: 'Iniciante',
      badge: 'Fácil',
      bpm: 88,
      travelMs: 1900,
      perfectMs: 90,
      goodMs: 175,
      minSameLaneMs: 360,
      minAnyLaneMs: 250,
      desc: 'Notas bem espaçadas e transições suaves entre as 3 trilhas.'
    },
    {
      id: 'artesao',
      name: 'Artesão',
      badge: 'Médio',
      bpm: 112,
      travelMs: 1450,
      perfectMs: 75,
      goodMs: 145,
      minSameLaneMs: 260,
      minAnyLaneMs: 190,
      desc: 'Alternâncias rápidas, duplas consecutivas e padrões sincopados.'
    },
    {
      id: 'mestre',
      name: 'Mestre',
      badge: 'Difícil',
      bpm: 138,
      travelMs: 1150,
      perfectMs: 60,
      goodMs: 120,
      minSameLaneMs: 220,
      minAnyLaneMs: 165,
      desc: 'Sequências intensas, escadas 1-2-3-2-1 e rajadas no limite!'
    }
  ];

  // Bibliotecas de motivos musicais estilo Guitar Hero: pares [deslocamentoEmBatidas, trilha]
  const MOTIFS = {
    iniciante: [
      { beats: 4, steps: [[0, 0], [1, 1], [2, 2], [3, 1]] },
      { beats: 4, steps: [[0, 0], [1, 0], [2, 2], [3, 2]] },
      { beats: 4, steps: [[0, 1], [1, 0], [2, 1], [3, 2]] },
      { beats: 4, steps: [[0, 2], [1, 1], [2, 0], [3, 1]] },
      { beats: 4, steps: [[0, 0], [1, 2], [2, 1], [3, 1]] },
      { beats: 4, steps: [[0, 1], [1.5, 2], [2.5, 0], [3.5, 1]] }
    ],
    artesao: [
      { beats: 4, steps: [[0, 0], [0.5, 1], [1, 2], [2, 1], [2.5, 0], [3, 1]] },
      { beats: 4, steps: [[0, 0], [0.5, 0], [1.25, 1], [2, 2], [2.5, 2], [3.25, 1]] },
      { beats: 4, steps: [[0, 1], [0.5, 2], [1, 0], [1.5, 1], [2.25, 2], [3, 0], [3.5, 1]] },
      { beats: 4, steps: [[0, 2], [0.5, 1], [1, 0], [1.5, 1], [2, 2], [3, 1], [3.5, 2]] },
      { beats: 4, steps: [[0, 0], [1, 2], [1.5, 1], [2, 0], [2.5, 2], [3, 1], [3.5, 1]] },
      { beats: 4, steps: [[0, 1], [0.5, 1], [1, 0], [1.75, 2], [2.5, 1], [3, 0], [3.5, 2]] }
    ],
    mestre: [
      { beats: 4, steps: [[0, 0], [0.5, 1], [1, 2], [1.5, 1], [2, 0], [2.5, 1], [3, 2], [3.5, 2]] },
      { beats: 4, steps: [[0, 0], [0.5, 2], [1, 0], [1.5, 2], [2, 1], [2.5, 0], [3, 1], [3.5, 2]] },
      { beats: 4, steps: [[0, 1], [0.5, 0], [1, 1], [1.5, 2], [2, 2], [2.5, 1], [3, 0], [3.5, 1]] },
      { beats: 4, steps: [[0, 2], [0.5, 2], [1, 1], [1.5, 0], [2, 0], [2.5, 1], [3, 2], [3.5, 0]] },
      { beats: 4, steps: [[0, 0], [0.5, 1], [1, 0], [1.5, 2], [2, 1], [2.5, 2], [3, 0], [3.5, 1]] },
      { beats: 4, steps: [[0, 1], [0.5, 2], [1, 1], [1.5, 0], [2, 2], [2.5, 1], [3, 0], [3.5, 2]] }
    ]
  };

  const CHORD_WINDOW_MS = 120;
  const START_GRACE_MS = 380;

  let root = null;
  let heroBtn = null;

  // Estado geral da aplicação TearHero
  let state = 'IDLE'; // IDLE | SELECT_TEMPLATE | SELECT_DIFFICULTY | COUNTDOWN | PLAYING | PAUSED | RESULTS
  let templates = [];
  let selectedTemplateIdx = 0;
  let selectedDiffIdx = 0;
  let autoPower = true;

  // Snapshot do estado do tear 3D antes de entrar no TearHero
  let prevLoomState = { playing: true, hardwareActive: false };

  // Referências de DOM em cache
  const dom = {};

  // Estado da partida ativa
  let weaver = null;
  let clothHandle = null;
  let run = null;
  let rafId = null;
  let lastFrameTs = 0;
  let countdownTimers = [];
  let confettiPieces = [];

  // Rastreamento de chord físico (pedal_esq + pedal_dir)
  const lastPedalPressTs = { 0: -9999, 2: -9999 };
  let strayMissBackup = null;

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function formatNumber(n) {
    return Math.round(n).toLocaleString('pt-BR');
  }

  function getActiveTemplate() {
    return templates[selectedTemplateIdx] || templates[0];
  }

  function getActiveDiff() {
    return DIFFICULTIES[selectedDiffIdx] || DIFFICULTIES[0];
  }

  function getBaseMultiplier(combo) {
    if (combo >= 30) return 4;
    if (combo >= 20) return 3;
    if (combo >= 10) return 2;
    return 1;
  }

  function getEffectiveMultiplier() {
    if (!run) return 1;
    return getBaseMultiplier(run.combo) * (run.powerActive ? 2 : 1);
  }

  function computeRank(accuracy) {
    if (accuracy >= 95) return 'S';
    if (accuracy >= 85) return 'A';
    if (accuracy >= 70) return 'B';
    return 'C';
  }

  // =========================================================================
  // CONSTRUÇÃO DA INTERFACE OVERLAY (#tear-hero-root)
  // =========================================================================
  function buildMarkup() {
    root = document.getElementById('tear-hero-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'tear-hero-root';
      document.body.appendChild(root);
    }

    root.innerHTML = `
      <!-- Topbar compacta do modo TearHero -->
      <div class="th-topbar">
        <div class="th-brand-pill glass">
          <span class="th-brand-title"><span class="th-brand-dot"></span>TearHero</span>
          <span class="th-context-chip" id="th-context-chip">Selecione uma peça</span>
        </div>
        <div class="th-top-actions glass">
          <button type="button" class="th-top-btn" id="th-auto-top-btn" aria-pressed="true" title="Ativar Tear Power automaticamente ao chegar em 100%">⚡ Auto 100%</button>
          <button type="button" class="th-top-btn" id="th-mute-btn" aria-pressed="false" title="Ativar/Desativar áudio">🔊 Som</button>
          <button type="button" class="th-top-btn" id="th-pause-btn" hidden>⏸ Pausar</button>
          <button type="button" class="th-top-btn th-exit" id="th-exit-btn">✕ Sair</button>
        </div>
      </div>

      <!-- TELA 1: SELEÇÃO DE TEMPLATE -->
      <section class="th-screen th-modal-screen" id="th-screen-template" aria-label="Escolha o tecido">
        <div class="th-modal-card glass">
          <div class="th-kicker">Etapa 1 de 2 • Catálogo de Peças</div>
          <h2 class="th-modal-title">Escolha o que vai tecer</h2>
          <p class="th-modal-sub">Use os pedais do tear para navegar e acione o batente para confirmar.</p>

          <div class="th-carousel">
            <button type="button" class="th-nav-arrow" id="th-tpl-prev" aria-label="Peça anterior">◀</button>
            <div class="th-tpl-card" id="th-tpl-card" role="button" tabindex="0" aria-label="Confirmar peça selecionada">
              <div class="th-tpl-thumb-wrap" id="th-tpl-thumb"></div>
              <div>
                <span class="th-tpl-cat" id="th-tpl-cat">Tecido Artesanal</span>
                <h3 class="th-tpl-name" id="th-tpl-name">Tecido SENAI</h3>
                <p class="th-tpl-desc" id="th-tpl-desc"></p>
                <div class="th-tpl-meta">
                  <div class="th-swatches" id="th-tpl-swatches"></div>
                  <span class="th-tpl-rows" id="th-tpl-rows">64 fileiras</span>
                </div>
              </div>
            </div>
            <button type="button" class="th-nav-arrow" id="th-tpl-next" aria-label="Próxima peça">▶</button>
          </div>

          <div class="th-catalog-note">
            <span id="th-tpl-counter">Peça 1 de 1</span>
            <span>Catálogo pronto para novas peças coloridas</span>
          </div>

          <div class="th-modal-actions">
            <button type="button" class="th-btn-secondary" id="th-tpl-exit">← Voltar ao Tear 3D</button>
            <button type="button" class="th-btn-primary" id="th-tpl-confirm">Escolher Ritmo ▼</button>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq [1/A]: Anterior</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente [2/S]: Confirmar</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir [3/D]: Próximo</span>
          </div>
        </div>
      </section>

      <!-- TELA 2: SELEÇÃO DE DIFICULDADE -->
      <section class="th-screen th-modal-screen" id="th-screen-difficulty" aria-label="Escolha a dificuldade">
        <div class="th-modal-card glass">
          <div class="th-kicker">Etapa 2 de 2 • Ritmo e Velocidade</div>
          <h2 class="th-modal-title">Escolha o nível de desafio</h2>
          <p class="th-modal-sub">Peça selecionada: <strong id="th-diff-tpl-name">Tecido SENAI</strong>. Quanto maior o ritmo, mais intensa a sequência!</p>

          <div class="th-diff-grid" id="th-diff-grid"></div>

          <div class="th-option-row">
            <label>
              <input type="checkbox" id="th-auto-power-chk" checked>
              Auto-ativar Tear Power em 100%
            </label>
            <span class="th-option-hint">Ou pise os 2 pedais / Espaço ≥ 50%</span>
          </div>

          <div class="th-modal-actions">
            <button type="button" class="th-btn-secondary" id="th-diff-back">← Trocar peça</button>
            <button type="button" class="th-btn-primary" id="th-diff-start">Começar a Tecer! ▼</button>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq [1/A]: Anterior</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente [2/S]: Iniciar</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir [3/D]: Próximo</span>
          </div>
        </div>
      </section>

      <!-- TELA 3: GAMEPLAY (COUNTDOWN + PLAYING) -->
      <section class="th-screen th-play-screen" id="th-screen-play" aria-label="Pista rítmica TearHero">
        <div class="th-left-column">
          <div class="th-hud-card glass" id="th-hud-card">
            <div class="th-hud-top">
              <div class="th-score-block">
                <span class="th-stat-label">Pontuação</span>
                <span class="th-score-val" id="th-score-val">0</span>
              </div>
              <div class="th-combo-block">
                <div class="th-combo-num">
                  <span class="th-stat-label">Combo</span>
                  <div class="th-combo-val" id="th-combo-val">0</div>
                </div>
                <div class="th-mult-badge" id="th-mult-badge">1×</div>
              </div>
            </div>

            <div class="th-power-row">
              <div class="th-power-head">
                <span>⚡ TEAR POWER</span>
                <span class="th-power-status" id="th-power-pct">0%</span>
              </div>
              <button type="button" class="th-power-bar-btn" id="th-power-btn" title="Ativar Tear Power (2 pedais simultâneos ou Espaço a partir de 50%)">
                <span class="th-power-fill" id="th-power-fill"></span>
                <span class="th-power-marker" aria-hidden="true"></span>
                <span class="th-power-cta" id="th-power-cta">Acerte notas para carregar</span>
              </button>
            </div>
          </div>

          <div class="th-highway-shell" id="th-highway-shell">
            <canvas id="th-highway-canvas"></canvas>
            <div class="th-countdown-overlay" id="th-countdown-overlay">
              <div class="th-countdown-num" id="th-countdown-num">3</div>
              <div class="th-countdown-tip">Prepare os pedais e o batente!</div>
            </div>
          </div>
        </div>

        <!-- Mini-Preview 2D do Tecido (acima do #hw-status-badge) -->
        <aside class="th-preview-card glass" aria-label="Prévia do tecido em produção">
          <div class="th-preview-head">
            <span class="th-preview-title" id="th-preview-title">Tecido SENAI</span>
            <span class="th-preview-pct" id="th-preview-pct">0%</span>
          </div>
          <div class="th-preview-canvas-wrap">
            <canvas id="th-preview-canvas" width="256" height="256"></canvas>
          </div>
          <div class="th-progress-track">
            <div class="th-progress-fill" id="th-progress-fill"></div>
          </div>
          <div class="th-preview-foot">
            <span id="th-preview-rows">0 / 64 fileiras</span>
            <span id="th-preview-acc">100% precisão</span>
          </div>
        </aside>
      </section>

      <!-- TELA 4: PAUSA -->
      <section class="th-screen th-pause-screen" id="th-screen-pause" aria-label="Jogo pausado">
        <div class="th-pause-card glass">
          <div class="th-kicker">Jogo Pausado</div>
          <h2 class="th-modal-title">Descanso na tecelagem</h2>
          <p class="th-modal-sub">Seu progresso nesta peça está preservado.</p>
          <div class="th-pause-actions">
            <button type="button" class="th-btn-primary" id="th-resume-btn">▶ Continuar [Batente / Esc]</button>
            <button type="button" class="th-btn-secondary" id="th-restart-btn">↻ Reiniciar peça [Pedal Esq]</button>
            <button type="button" class="th-btn-secondary" id="th-pause-exit-btn">✕ Sair do TearHero [Pedal Dir]</button>
          </div>
        </div>
      </section>

      <!-- TELA 5: RESULTADOS (PEÇA CONCLUÍDA 100%) -->
      <section class="th-screen th-results-screen" id="th-screen-results" aria-label="Peça concluída">
        <canvas id="th-confetti-canvas"></canvas>
        <div class="th-results-card glass">
          <div class="th-results-grid">
            <div class="th-finished-wrap">
              <canvas id="th-finished-canvas" width="640" height="640"></canvas>
              <button type="button" class="th-btn-secondary th-download-btn" id="th-download-btn">⬇ Baixar imagem da peça (.png)</button>
            </div>

            <div>
              <div class="th-results-header">
                <div>
                  <div class="th-kicker">Peça Concluída • 100% Tecida!</div>
                  <h2 class="th-modal-title" id="th-res-title">Tecido SENAI</h2>
                  <p class="th-modal-sub" id="th-res-sub" style="margin-bottom:0">Nível Iniciante</p>
                </div>
                <div class="th-rank-badge rank-S" id="th-res-rank" title="Classificação final">S</div>
              </div>

              <div class="th-stats-grid">
                <div class="th-stat-box">
                  <span class="th-stat-label">Pontuação</span>
                  <b id="th-res-score">0</b>
                </div>
                <div class="th-stat-box">
                  <span class="th-stat-label">Precisão</span>
                  <b id="th-res-acc">100%</b>
                </div>
                <div class="th-stat-box">
                  <span class="th-stat-label">Maior Combo</span>
                  <b id="th-res-maxcombo">0</b>
                </div>
                <div class="th-stat-box">
                  <span class="th-stat-label">Tear Powers</span>
                  <b id="th-res-powers">0</b>
                </div>
              </div>

              <div class="th-hit-breakdown">
                <span class="th-hit-chip perfect" id="th-res-perfect">Perfeitos: 0</span>
                <span class="th-hit-chip good" id="th-res-good">Bons: 0</span>
                <span class="th-hit-chip miss" id="th-res-miss">Erros: 0</span>
              </div>

              <div class="th-rank-save" id="th-rank-save" aria-live="polite"></div>

              <div class="th-results-actions">
                <button type="button" class="th-btn-secondary" id="th-res-templates">◀ Peças</button>
                <button type="button" class="th-btn-primary" id="th-res-replay">▼ Jogar Novamente</button>
                <button type="button" class="th-btn-secondary" id="th-res-diff">▶ Dificuldade</button>
              </div>
            </div>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq: Voltar às Peças</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente: Jogar Novamente</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir: Trocar Dificuldade</span>
          </div>
        </div>
      </section>
    `;

    // Cache de referências DOM
    const ids = [
      'th-context-chip', 'th-auto-top-btn', 'th-mute-btn', 'th-pause-btn', 'th-exit-btn',
      'th-screen-template', 'th-screen-difficulty', 'th-screen-play', 'th-screen-pause', 'th-screen-results',
      'th-tpl-prev', 'th-tpl-next', 'th-tpl-card', 'th-tpl-thumb', 'th-tpl-cat', 'th-tpl-name',
      'th-tpl-desc', 'th-tpl-swatches', 'th-tpl-rows', 'th-tpl-counter', 'th-tpl-exit', 'th-tpl-confirm',
      'th-diff-tpl-name', 'th-diff-grid', 'th-auto-power-chk', 'th-diff-back', 'th-diff-start',
      'th-hud-card', 'th-score-val', 'th-combo-val', 'th-mult-badge',
      'th-power-pct', 'th-power-btn', 'th-power-fill', 'th-power-cta',
      'th-highway-shell', 'th-highway-canvas', 'th-countdown-overlay', 'th-countdown-num',
      'th-preview-title', 'th-preview-pct', 'th-preview-canvas', 'th-progress-fill', 'th-preview-rows', 'th-preview-acc',
      'th-resume-btn', 'th-restart-btn', 'th-pause-exit-btn',
      'th-confetti-canvas', 'th-finished-canvas', 'th-download-btn',
      'th-res-title', 'th-res-sub', 'th-res-rank', 'th-res-score', 'th-res-acc',
      'th-res-maxcombo', 'th-res-powers', 'th-res-perfect', 'th-res-good', 'th-res-miss',
      'th-res-templates', 'th-res-replay', 'th-res-diff'
    ];
    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });

    renderDifficultyCards();
    bindUIEvents();
  }

  function renderDifficultyCards() {
    dom['th-diff-grid'].innerHTML = DIFFICULTIES.map((d, idx) => `
      <button type="button" class="th-diff-card${idx === selectedDiffIdx ? ' selected' : ''}" data-diff="${d.id}" data-idx="${idx}">
        <span class="th-diff-badge">${d.badge}</span>
        <span class="th-diff-name">${d.name}</span>
        <span class="th-diff-bpm">${d.bpm} BPM</span>
        <span class="th-diff-desc">${d.desc}</span>
      </button>
    `).join('');

    dom['th-diff-grid'].querySelectorAll('.th-diff-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.TearHeroAudio) window.TearHeroAudio.unlock();
        const idx = Number(btn.dataset.idx);
        if (idx === selectedDiffIdx) {
          confirmDifficulty();
        } else {
          selectedDiffIdx = idx;
          updateDifficultySelection();
          playSfx('ui_move');
        }
      });
    });
  }

  function updateDifficultySelection() {
    dom['th-diff-grid'].querySelectorAll('.th-diff-card').forEach((btn) => {
      btn.classList.toggle('selected', Number(btn.dataset.idx) === selectedDiffIdx);
    });
    const tpl = getActiveTemplate();
    const diff = getActiveDiff();
    if (state === 'SELECT_DIFFICULTY') {
      dom['th-context-chip'].textContent = `${tpl.name} • ${diff.name}`;
    }
  }

  function renderTemplateCarousel() {
    templates = window.TearHeroTemplates ? window.TearHeroTemplates.getAll() : [];
    if (!templates.length) return;
    selectedTemplateIdx = ((selectedTemplateIdx % templates.length) + templates.length) % templates.length;
    const tpl = templates[selectedTemplateIdx];

    dom['th-tpl-cat'].textContent = tpl.categoryLabel || 'Tecido';
    dom['th-tpl-cat'].style.background = tpl.badgeColor || '#e30613';
    dom['th-tpl-name'].textContent = tpl.name;
    dom['th-tpl-desc'].textContent = tpl.description;
    dom['th-tpl-rows'].textContent = `${tpl.totalRows} fileiras`;
    dom['th-tpl-counter'].textContent = `Peça ${selectedTemplateIdx + 1} de ${templates.length}`;

    dom['th-tpl-swatches'].innerHTML = (tpl.palette || []).slice(0, 6).map((hex) =>
      `<span class="th-swatch" style="background:${hex}" title="${hex}"></span>`
    ).join('');

    const thumbWrap = dom['th-tpl-thumb'];
    thumbWrap.innerHTML = '';
    if (window.TearHeroTemplates) {
      thumbWrap.appendChild(window.TearHeroTemplates.renderPreviewThumbnail(tpl, 240, 240));
    }

    dom['th-tpl-card'].classList.remove('bump');
    void dom['th-tpl-card'].offsetWidth;
    dom['th-tpl-card'].classList.add('bump');
  }

  function playSfx(name, opts) {
    if (window.TearHeroAudio) window.TearHeroAudio.play(name, opts);
  }

  function syncAutoPowerUI() {
    dom['th-auto-power-chk'].checked = autoPower;
    dom['th-auto-top-btn'].setAttribute('aria-pressed', String(autoPower));
    dom['th-auto-top-btn'].textContent = autoPower ? '⚡ Auto 100%' : '⚡ Manual';
  }

  function syncMuteUI() {
    const isMuted = window.TearHeroAudio ? window.TearHeroAudio.isMuted() : false;
    dom['th-mute-btn'].setAttribute('aria-pressed', String(isMuted));
    dom['th-mute-btn'].textContent = isMuted ? '🔇 Mudo' : '🔊 Som';
  }

  function bindUIEvents() {
    dom['th-exit-btn'].addEventListener('click', close);
    dom['th-tpl-exit'].addEventListener('click', close);
    dom['th-pause-exit-btn'].addEventListener('click', close);

    dom['th-mute-btn'].addEventListener('click', () => {
      if (window.TearHeroAudio) {
        window.TearHeroAudio.unlock();
        window.TearHeroAudio.toggleMute();
      }
      syncMuteUI();
    });

    dom['th-auto-top-btn'].addEventListener('click', () => {
      autoPower = !autoPower;
      syncAutoPowerUI();
      playSfx('ui_move');
    });

    dom['th-auto-power-chk'].addEventListener('change', (e) => {
      autoPower = Boolean(e.target.checked);
      syncAutoPowerUI();
    });

    dom['th-pause-btn'].addEventListener('click', () => {
      if (state === 'PLAYING') pauseRun();
      else if (state === 'PAUSED') resumeRun();
    });

    // Seleção de template
    dom['th-tpl-prev'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      stepTemplate(-1);
    });
    dom['th-tpl-next'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      stepTemplate(1);
    });
    dom['th-tpl-confirm'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      confirmTemplate();
    });
    dom['th-tpl-card'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      confirmTemplate();
    });
    dom['th-tpl-card'].addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        confirmTemplate();
      }
    });

    // Seleção de dificuldade
    dom['th-diff-back'].addEventListener('click', () => {
      playSfx('ui_move');
      setScreen('SELECT_TEMPLATE');
    });
    dom['th-diff-start'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      confirmDifficulty();
    });

    // Tear Power manual via clique na barra
    dom['th-power-btn'].addEventListener('click', () => {
      if (state === 'PLAYING') activateTearPower();
    });

    // Clique / toque direto nos receptores da pista rítmica
    dom['th-highway-canvas'].addEventListener('pointerdown', (e) => {
      if (state !== 'PLAYING') return;
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      const rect = dom['th-highway-canvas'].getBoundingClientRect();
      const rx = (e.clientX - rect.left) / rect.width;
      const laneIdx = rx < 0.36 ? 0 : rx > 0.64 ? 2 : 1;
      const sensor = LANES[laneIdx].id;
      if (window.loomHardwareInput) {
        window.loomHardwareInput.emit(sensor, 'press');
        setTimeout(() => {
          if (window.loomHardwareInput) window.loomHardwareInput.emit(sensor, 'release');
        }, 120);
      } else {
        handleGameplaySensorPress(laneIdx, performance.now(), {});
      }
    });

    // Pausa
    dom['th-resume-btn'].addEventListener('click', resumeRun);
    dom['th-restart-btn'].addEventListener('click', () => {
      playSfx('ui_confirm');
      startCountdown();
    });

    // Resultados
    dom['th-res-templates'].addEventListener('click', () => {
      playSfx('ui_move');
      setScreen('SELECT_TEMPLATE');
    });
    dom['th-res-replay'].addEventListener('click', () => {
      playSfx('ui_confirm');
      startCountdown();
    });
    dom['th-res-diff'].addEventListener('click', () => {
      playSfx('ui_move');
      setScreen('SELECT_DIFFICULTY');
    });
    dom['th-download-btn'].addEventListener('click', downloadFinishedPiece);
  }

  // =========================================================================
  // MÁQUINA DE ESTADOS & TRANSIÇÕES DE TELA
  // =========================================================================
  function clearCountdownTimers() {
    countdownTimers.forEach((id) => clearTimeout(id));
    countdownTimers = [];
  }

  function setScreen(nextState) {
    state = nextState;
    clearCountdownTimers();

    const showTemplate = state === 'SELECT_TEMPLATE';
    const showDiff = state === 'SELECT_DIFFICULTY';
    const showPlay = state === 'COUNTDOWN' || state === 'PLAYING' || state === 'PAUSED';
    const showPause = state === 'PAUSED';
    const showResults = state === 'RESULTS';

    dom['th-screen-template'].classList.toggle('active', showTemplate);
    dom['th-screen-difficulty'].classList.toggle('active', showDiff);
    dom['th-screen-play'].classList.toggle('active', showPlay);
    dom['th-screen-pause'].classList.toggle('active', showPause);
    dom['th-screen-results'].classList.toggle('active', showResults);

    dom['th-pause-btn'].hidden = !(state === 'PLAYING' || state === 'PAUSED');
    dom['th-pause-btn'].textContent = state === 'PAUSED' ? '▶ Retomar' : '⏸ Pausar';

    if (showTemplate) {
      if (window.TearHeroAudio) window.TearHeroAudio.stopGroove();
      renderTemplateCarousel();
      dom['th-context-chip'].textContent = '1/2 • Escolha a peça';
      updateHwGuide('Pedal Esq/Dir navegam • Batente confirma');
    } else if (showDiff) {
      if (window.TearHeroAudio) window.TearHeroAudio.stopGroove();
      const tpl = getActiveTemplate();
      dom['th-diff-tpl-name'].textContent = tpl.name;
      updateDifficultySelection();
      updateHwGuide('Pedal Esq/Dir escolhem ritmo • Batente inicia');
    } else if (state === 'PLAYING') {
      const tpl = getActiveTemplate();
      const diff = getActiveDiff();
      dom['th-context-chip'].textContent = `${tpl.name} • ${diff.name} (${diff.bpm} BPM)`;
      updateHwGuide('TearHero: 1/A Esq • 2/S Batente • 3/D Dir');
    } else if (state === 'PAUSED') {
      dom['th-context-chip'].textContent = 'Pausado';
      updateHwGuide('Pausado — Batente continua • Pedal Esq reinicia');
    } else if (showResults) {
      dom['th-context-chip'].textContent = 'Peça Concluída!';
      updateHwGuide('Esq: Peças • Batente: Jogar de novo • Dir: Nível');
    }
  }

  function updateHwGuide(msg) {
    if (window.loomHardwareInput && window.loomHardwareInput.setGuide) {
      window.loomHardwareInput.setGuide(msg, '#74c0fc');
    }
  }

  function pulseArrow(el) {
    if (!el) return;
    el.classList.add('pulse');
    setTimeout(() => el.classList.remove('pulse'), 170);
  }

  function stepTemplate(dir) {
    if (!templates.length) return;
    pulseArrow(dir < 0 ? dom['th-tpl-prev'] : dom['th-tpl-next']);
    selectedTemplateIdx = (selectedTemplateIdx + dir + templates.length) % templates.length;
    renderTemplateCarousel();
    playSfx('ui_move');
  }

  function confirmTemplate() {
    if (!templates.length) return;
    playSfx('ui_confirm');
    setScreen('SELECT_DIFFICULTY');
  }

  function stepDifficulty(dir) {
    selectedDiffIdx = (selectedDiffIdx + dir + DIFFICULTIES.length) % DIFFICULTIES.length;
    updateDifficultySelection();
    playSfx('ui_move');
  }

  function confirmDifficulty() {
    playSfx('ui_confirm');
    startCountdown();
  }

  // =========================================================================
  // GERADOR DE PADRÕES LIVRES ESTILO GUITAR HERO
  // =========================================================================
  function createRunState() {
    const tpl = getActiveTemplate();
    const diff = getActiveDiff();

    weaver = window.TearHeroTemplates.createWeaveRenderer(tpl);
    if (window.loomHardware && window.loomHardware.setClothTextureCanvas) {
      clothHandle = window.loomHardware.setClothTextureCanvas(weaver.getCanvas());
      if (clothHandle) clothHandle.markClothDirty();
    }

    const beatMs = 60000 / diff.bpm;
    run = {
      template: tpl,
      diff,
      beatMs,
      songTime: 0,
      playClockOrigin: 0,
      pausedAt: 0,
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfects: 0,
      goods: 0,
      misses: 0,
      tearPower: 0,
      powerActive: false,
      powersUsed: 0,
      lastBaseMult: 1,
      notes: [],
      nextNoteId: 1,
      nextPhraseId: 1,
      motifCounter: 0,
      genCursorMs: 1400, // 1.4s inicial para a primeira nota descer suavemente
      lastLaneTime: [-9999, -9999, -9999],
      lastAnyNoteTime: -9999,
      phraseStats: Object.create(null),
      // Efeitos visuais na pista
      particles: [],
      shockwaves: [],
      callouts: [],
      lanePressGlow: [0, 0, 0],
      laneHeld: [false, false, false],
      laneShake: [0, 0, 0],
      laneErrorFlash: [0, 0, 0],
      highwayPulse: 0
    };

    ensureNotesAhead(6500);
    updateHUD();
    syncPreviewCanvas();
  }

  function ensureNotesAhead(targetMs) {
    if (!run) return;
    const diff = run.diff;
    const pool = MOTIFS[diff.id] || MOTIFS.artesao;
    const beatMs = run.beatMs;

    while (run.genCursorMs < targetMs) {
      const idx = run.motifCounter % pool.length;
      const motif = pool[idx];
      const mirror = (Math.floor(run.motifCounter / pool.length) % 2) === 1;
      const isPowerBlock = run.motifCounter > 0 && (run.motifCounter % 3 === 2);
      const phraseId = isPowerBlock ? run.nextPhraseId++ : 0;

      let phraseCount = 0;
      const baseTime = run.genCursorMs;

      for (let i = 0; i < motif.steps.length; i++) {
        const beatOffset = motif.steps[i][0];
        let lane = motif.steps[i][1];
        if (mirror) lane = 2 - lane;

        let t = baseTime + beatOffset * beatMs;

        // Proteção contra o debounce físico de 50ms do ESP32 (mesma trilha >= 220ms)
        if (t - run.lastLaneTime[lane] < diff.minSameLaneMs) {
          // Alterna para uma trilha vizinha livre em vez de descartar o ritmo
          const altLanes = [0, 1, 2].filter((l) => l !== lane && (t - run.lastLaneTime[l] >= diff.minSameLaneMs));
          if (altLanes.length) {
            lane = altLanes[(run.motifCounter + i) % altLanes.length];
          } else {
            continue;
          }
        }
        if (t - run.lastAnyNoteTime < diff.minAnyLaneMs) {
          continue;
        }

        const inPhrase = isPowerBlock && phraseCount < 6;
        run.notes.push({
          id: run.nextNoteId++,
          time: t,
          lane,
          hit: false,
          missed: false,
          phraseId: inPhrase ? phraseId : 0
        });
        if (inPhrase) phraseCount++;

        run.lastLaneTime[lane] = t;
        run.lastAnyNoteTime = t;
      }

      if (isPowerBlock && phraseCount > 0) {
        run.phraseStats[phraseId] = { total: phraseCount, hits: 0, failed: false };
      }

      run.genCursorMs += motif.beats * beatMs;
      run.motifCounter++;
    }
  }

  // =========================================================================
  // CONTAGEM REGRESSIVA, LOOP PRINCIPAL, PAUSA E ENCERRAMENTO
  // =========================================================================
  function startCountdown() {
    createRunState();
    setScreen('COUNTDOWN');
    resizeHighwayCanvas();
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }

    const overlay = dom['th-countdown-overlay'];
    const numEl = dom['th-countdown-num'];
    overlay.classList.add('show');

    const steps = ['3', '2', '1', 'TECER!'];
    const stepMs = 620;

    steps.forEach((label, idx) => {
      const tid = setTimeout(() => {
        if (state !== 'COUNTDOWN') return;
        numEl.textContent = label;
        numEl.classList.toggle('go', label === 'TECER!');
        numEl.style.animation = 'none';
        void numEl.offsetWidth;
        numEl.style.animation = '';
        playSfx(label === 'TECER!' ? 'countdown_go' : 'countdown_tick');
      }, idx * stepMs);
      countdownTimers.push(tid);
    });

    const startTid = setTimeout(() => {
      if (state !== 'COUNTDOWN') return;
      overlay.classList.remove('show');
      setScreen('PLAYING');
      lastFrameTs = performance.now();
      if (run) run.playClockOrigin = lastFrameTs - run.songTime;
      if (window.TearHeroAudio) {
        window.TearHeroAudio.startGroove(run.diff.bpm);
      }
    }, steps.length * stepMs);
    countdownTimers.push(startTid);

    ensureLoopRunning();
  }

  function pauseRun() {
    if (state !== 'PLAYING') return;
    if (run) run.pausedAt = performance.now();
    if (window.TearHeroAudio) window.TearHeroAudio.stopGroove();
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }
    setScreen('PAUSED');
  }

  function resumeRun() {
    if (state !== 'PAUSED' || !run) return;
    playSfx('ui_confirm');
    const now = performance.now();
    if (run.pausedAt > 0) {
      run.playClockOrigin += (now - run.pausedAt);
      run.pausedAt = 0;
    }
    setScreen('PLAYING');
    lastFrameTs = now;
    if (window.TearHeroAudio) {
      window.TearHeroAudio.startGroove(run.diff.bpm);
      window.TearHeroAudio.setPowerMode(run.powerActive);
    }
    if (run.powerActive && window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(true);
    }
    ensureLoopRunning();
  }

  function finishRun() {
    if (!run) return;
    run.powerActive = false;
    if (window.TearHeroAudio) {
      window.TearHeroAudio.stopGroove();
      window.TearHeroAudio.play('victory');
    }
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }

    const totalAttempts = run.perfects + run.goods + run.misses;
    const accuracy = totalAttempts > 0 ? Math.round(((run.perfects + run.goods) / totalAttempts) * 100) : 100;
    const rank = computeRank(accuracy);

    dom['th-res-title'].textContent = run.template.name;
    dom['th-res-sub'].textContent = `Nível ${run.diff.name} (${run.diff.bpm} BPM)`;
    dom['th-res-rank'].textContent = rank;
    dom['th-res-rank'].className = `th-rank-badge rank-${rank}`;
    dom['th-res-score'].textContent = formatNumber(run.score);
    dom['th-res-acc'].textContent = `${accuracy}%`;
    dom['th-res-maxcombo'].textContent = `${run.maxCombo}×`;
    dom['th-res-powers'].textContent = String(run.powersUsed);
    dom['th-res-perfect'].textContent = `Perfeitos: ${run.perfects}`;
    dom['th-res-good'].textContent = `Bons: ${run.goods}`;
    dom['th-res-miss'].textContent = `Erros: ${run.misses}`;

    // Renderiza a peça finalizada com acabamento artesanal (franjas) no canvas de resultados
    if (weaver && dom['th-finished-canvas']) {
      weaver.drawFinishedMockup(dom['th-finished-canvas']);
    }

    spawnConfetti();
    setScreen('RESULTS');
    ensureLoopRunning();

    // Avisa a página (conta e ranking) que a peça foi concluída
    try {
      window.dispatchEvent(new CustomEvent('tearhero:fim', { detail: {
        dificuldade: run.diff.id, nivel: run.diff.name, peca: run.template.name,
        pontos: run.score, perfeitos: run.perfects,
        bons: run.goods, erros: run.misses, comboMax: run.maxCombo, powers: run.powersUsed,
        precisao: accuracy, nota: rank, duracao: Math.max(5, Math.round((run.songTime || 0) / 1000))
      } }));
    } catch (err) {
      console.error('[TEAR HERO FIM]', err);
    }
  }

  function downloadFinishedPiece() {
    const canvas = dom['th-finished-canvas'];
    if (!canvas || !run) return;
    try {
      const link = document.createElement('a');
      link.download = `tear-hero-${run.template.id || 'peca'}.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      playSfx('ui_confirm');
    } catch (err) {
      console.error('[TEAR HERO DOWNLOAD]', err);
    }
  }

  // =========================================================================
  // PONTUAÇÃO, TEAR POWER & ACERTO / ERRO
  // =========================================================================
  function activateTearPower() {
    if (!run || run.powerActive || run.tearPower < 50) return false;
    run.powerActive = true;
    run.powersUsed++;
    run.highwayPulse = 1.0;

    playSfx('tear_power');
    if (window.TearHeroAudio) window.TearHeroAudio.setPowerMode(true);
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(true);
    }

    spawnCallout(`TEAR POWER ${getEffectiveMultiplier()}×!`, '#fde047', 1.35);
    spawnPowerBurst();
    updateHUD(true);
    return true;
  }

  function deactivateTearPower() {
    if (!run || !run.powerActive) return;
    run.powerActive = false;
    run.tearPower = 0;
    if (window.TearHeroAudio) window.TearHeroAudio.setPowerMode(false);
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }
    updateHUD();
  }

  function registerHit(note, quality) {
    if (!run) return;
    note.hit = true;
    const lane = LANES[note.lane];

    run.combo++;
    if (run.combo > run.maxCombo) run.maxCombo = run.combo;
    if (quality === 'perfect') run.perfects++;
    else run.goods++;

    const newBaseMult = getBaseMultiplier(run.combo);
    const multUp = newBaseMult > run.lastBaseMult;
    run.lastBaseMult = newBaseMult;

    const effMult = getEffectiveMultiplier();
    const basePts = quality === 'perfect' ? 100 : 60;
    const gainedPts = basePts * effMult;
    run.score += gainedPts;

    // Carrega Tear Power quando não está em Overdrive
    if (!run.powerActive) {
      run.tearPower = Math.min(100, run.tearPower + (quality === 'perfect' ? 4.0 : 2.5));
    }

    // Verifica conclusão de frase dourada de Tear Power
    if (note.phraseId && run.phraseStats[note.phraseId]) {
      const ps = run.phraseStats[note.phraseId];
      ps.hits++;
      if (!ps.failed && ps.hits >= ps.total) {
        if (!run.powerActive) {
          run.tearPower = Math.min(100, run.tearPower + 15);
        }
        spawnCallout('FRASE DE ENERGIA! +15%', '#ffd166', 1.15);
        playSfx('combo_up');
      }
    }

    // Áudio do acerto
    playSfx(lane.hitSound, { power: run.powerActive });
    if (quality === 'perfect') {
      playSfx('hit_perfect');
    }
    if (multUp) {
      playSfx('combo_up');
      spawnCallout(`COMBO ${run.combo}×!`, '#69f0ae', 1.2);
    }

    // Feedback visual na pista
    run.lanePressGlow[note.lane] = 1.0;
    run.highwayPulse = Math.max(run.highwayPulse, quality === 'perfect' ? 0.55 : 0.3);
    spawnHitEffects(note.lane, quality, gainedPts);

    // Animação do Tear 3D e tecelagem da próxima fileira colorida
    if (window.loomHardware && window.loomHardware.triggerHeroWeaveStep) {
      window.loomHardware.triggerHeroWeaveStep(lane.id, lane.color, run.powerActive);
    }

    let completed = false;
    if (weaver) {
      const res = weaver.weaveNextRow({ quality });
      completed = res.completed;
      if (clothHandle) clothHandle.markClothDirty();
      syncPreviewCanvas();
    }

    // Auto-ativação do Tear Power ao atingir 100% (quando habilitado)
    if (!completed && autoPower && !run.powerActive && run.tearPower >= 100) {
      activateTearPower();
    } else {
      updateHUD(multUp);
    }

    if (completed) {
      finishRun();
    }
  }

  function registerMiss(laneIdx, noteObj, allowChordBackup) {
    if (!run) return;

    if (allowChordBackup) {
      strayMissBackup = {
        ts: performance.now(),
        lane: laneIdx,
        combo: run.combo,
        lastBaseMult: run.lastBaseMult,
        misses: run.misses
      };
    }

    run.misses++;
    run.combo = 0;
    run.lastBaseMult = 1;

    if (noteObj && noteObj.phraseId && run.phraseStats[noteObj.phraseId]) {
      run.phraseStats[noteObj.phraseId].failed = true;
    }

    run.laneShake[laneIdx] = 1.0;
    run.laneErrorFlash[laneIdx] = 1.0;
    playSfx('miss');
    spawnCallout('ERROU', '#ff7675', 0.96);

    if (weaver) {
      weaver.registerMiss();
      if (clothHandle) clothHandle.markClothDirty();
      syncPreviewCanvas();
    }
    updateHUD();
  }

  function refundRecentStrayMiss(now) {
    if (!run || !strayMissBackup) return;
    if (now - strayMissBackup.ts <= CHORD_WINDOW_MS) {
      run.combo = strayMissBackup.combo;
      run.lastBaseMult = strayMissBackup.lastBaseMult;
      run.misses = strayMissBackup.misses;
      run.laneShake[strayMissBackup.lane] = 0;
      run.laneErrorFlash[strayMissBackup.lane] = 0;
    }
    strayMissBackup = null;
  }

  function handleGameplaySensorPress(laneIdx, now, hwStateSnapshot) {
    if (!run || state !== 'PLAYING') return;

    run.laneHeld[laneIdx] = true;
    run.lanePressGlow[laneIdx] = Math.max(run.lanePressGlow[laneIdx], 0.72);

    // Detecção de combo físico para Tear Power: pedal_esq (0) + pedal_dir (2) em janela de 120ms
    if (laneIdx === 0 || laneIdx === 2) {
      const otherLane = laneIdx === 0 ? 2 : 0;
      const otherSensor = otherLane === 0 ? 'pedal_esq' : 'pedal_dir';
      const otherPressedRecently = (now - lastPedalPressTs[otherLane]) <= CHORD_WINDOW_MS;
      const otherHeld = Boolean(hwStateSnapshot && hwStateSnapshot[otherSensor]);

      lastPedalPressTs[laneIdx] = now;

      if ((otherPressedRecently || otherHeld) && !run.powerActive && run.tearPower >= 50) {
        refundRecentStrayMiss(now);
        activateTearPower();
        return;
      }
    }

    // Busca nota mais próxima dentro da janela de acerto da trilha (tempo exato sem depender de FPS)
    const liveSongTime = run.playClockOrigin ? Math.max(run.songTime, now - run.playClockOrigin) : run.songTime;
    const goodWin = run.diff.goodMs;
    const perfWin = run.diff.perfectMs;
    let bestNote = null;
    let bestErr = Infinity;

    for (let i = 0; i < run.notes.length; i++) {
      const n = run.notes[i];
      if (n.hit || n.missed || n.lane !== laneIdx) continue;
      const err = Math.abs(n.time - liveSongTime);
      if (err <= goodWin && err < bestErr) {
        bestErr = err;
        bestNote = n;
      }
      if (n.time > liveSongTime + goodWin + 100) break;
    }

    if (bestNote) {
      strayMissBackup = null;
      const quality = bestErr <= perfWin ? 'perfect' : 'good';
      registerHit(bestNote, quality);
    } else if (liveSongTime > START_GRACE_MS) {
      registerMiss(laneIdx, null, laneIdx === 0 || laneIdx === 2);
    }
  }

  // =========================================================================
  // INTERCEPTOR DE SENSORES (ESP32 + VIRTUAL) E TECLADO DO TEARHERO
  // =========================================================================
  function onHardwareSensorEvent(evt) {
    if (!evt || state === 'IDLE') return;
    if (window.TearHeroAudio) window.TearHeroAudio.unlock();

    const laneIdx = SENSOR_TO_LANE[evt.sensor];
    if (laneIdx === undefined) return;

    if (evt.action === 'release') {
      if (run) run.laneHeld[laneIdx] = false;
      return;
    }

    if (evt.action !== 'press') return;

    switch (state) {
      case 'SELECT_TEMPLATE':
        if (evt.sensor === 'pedal_esq') stepTemplate(-1);
        else if (evt.sensor === 'pedal_dir') stepTemplate(1);
        else if (evt.sensor === 'batente') confirmTemplate();
        break;
      case 'SELECT_DIFFICULTY':
        if (evt.sensor === 'pedal_esq') stepDifficulty(-1);
        else if (evt.sensor === 'pedal_dir') stepDifficulty(1);
        else if (evt.sensor === 'batente') confirmDifficulty();
        break;
      case 'PLAYING':
        handleGameplaySensorPress(laneIdx, evt.timestamp || performance.now(), evt.state);
        break;
      case 'PAUSED':
        if (evt.sensor === 'batente') resumeRun();
        else if (evt.sensor === 'pedal_esq') { playSfx('ui_confirm'); startCountdown(); }
        else if (evt.sensor === 'pedal_dir') close();
        break;
      case 'RESULTS':
        if (evt.sensor === 'pedal_esq') { playSfx('ui_move'); setScreen('SELECT_TEMPLATE'); }
        else if (evt.sensor === 'batente') { playSfx('ui_confirm'); startCountdown(); }
        else if (evt.sensor === 'pedal_dir') { playSfx('ui_move'); setScreen('SELECT_DIFFICULTY'); }
        break;
      default:
        break;
    }
  }

  function onHeroKeyDown(e) {
    if (state === 'IDLE') return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    // Enter/Espaço num botão ou link com foco aciona o próprio botão, não o atalho do jogo
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest && e.target.closest('button, a')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      if (state === 'PLAYING') pauseRun();
      else if (state === 'PAUSED') resumeRun();
      else if (state === 'SELECT_DIFFICULTY') { playSfx('ui_move'); setScreen('SELECT_TEMPLATE'); }
      else close();
      return;
    }

    if (e.key === ' ' || e.code === 'Space') {
      if (state === 'PLAYING') {
        e.preventDefault();
        if (window.TearHeroAudio) window.TearHeroAudio.unlock();
        activateTearPower();
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      if (state === 'SELECT_TEMPLATE') { e.preventDefault(); stepTemplate(-1); }
      else if (state === 'SELECT_DIFFICULTY') { e.preventDefault(); stepDifficulty(-1); }
    } else if (e.key === 'ArrowRight') {
      if (state === 'SELECT_TEMPLATE') { e.preventDefault(); stepTemplate(1); }
      else if (state === 'SELECT_DIFFICULTY') { e.preventDefault(); stepDifficulty(1); }
    } else if (e.key === 'Enter') {
      if (state === 'SELECT_TEMPLATE') { e.preventDefault(); confirmTemplate(); }
      else if (state === 'SELECT_DIFFICULTY') { e.preventDefault(); confirmDifficulty(); }
      else if (state === 'RESULTS') { e.preventDefault(); playSfx('ui_confirm'); startCountdown(); }
    }
  }

  // =========================================================================
  // ATUALIZAÇÃO DE HUD & MINI-PREVIEW 2D
  // =========================================================================
  function updateHUD(popMult) {
    if (!run) return;
    dom['th-score-val'].textContent = formatNumber(run.score);
    dom['th-combo-val'].textContent = String(run.combo);

    const baseMult = getBaseMultiplier(run.combo);
    const effMult = getEffectiveMultiplier();
    const badge = dom['th-mult-badge'];
    badge.textContent = `${effMult}×`;
    badge.className = 'th-mult-badge';
    if (run.powerActive) {
      badge.classList.add('overdrive');
    } else if (baseMult >= 4) {
      badge.classList.add('m4');
    } else if (baseMult === 3) {
      badge.classList.add('m3');
    } else if (baseMult === 2) {
      badge.classList.add('m2');
    }
    if (popMult) {
      badge.classList.remove('pop');
      void badge.offsetWidth;
      badge.classList.add('pop');
    }

    const pPct = Math.round(run.tearPower);
    dom['th-power-pct'].textContent = `${pPct}%`;
    dom['th-power-fill'].style.width = `${pPct}%`;

    const pBtn = dom['th-power-btn'];
    const pCta = dom['th-power-cta'];
    pBtn.classList.toggle('ready', !run.powerActive && run.tearPower >= 50);
    pBtn.classList.toggle('active', run.powerActive);

    if (run.powerActive) {
      pCta.textContent = `OVERDRIVE ATIVO! (${effMult}× PONTOS)`;
    } else if (run.tearPower >= 50) {
      pCta.textContent = 'PRONTO! Pise os 2 pedais ou Espaço';
    } else {
      pCta.textContent = 'Acerte notas para carregar (mín. 50%)';
    }

    dom['th-hud-card'].classList.toggle('overdrive', run.powerActive);
    dom['th-highway-shell'].classList.toggle('overdrive', run.powerActive);
  }

  function syncPreviewCanvas() {
    if (!weaver || !run) return;
    const pCanvas = dom['th-preview-canvas'];
    const ctx = pCanvas.getContext('2d');
    const src = weaver.getCanvas();
    ctx.clearRect(0, 0, pCanvas.width, pCanvas.height);
    ctx.drawImage(src, 0, 0, pCanvas.width, pCanvas.height);

    const progress = weaver.getProgress();
    const pct = Math.round(progress * 100);

    // Linha luminosa da naveta marcando o avanço da tecelagem no preview 2D
    if (progress > 0 && progress < 1) {
      const fy = Math.round(progress * pCanvas.height);
      ctx.save();
      ctx.fillStyle = run.powerActive ? 'rgba(253, 224, 71, 0.92)' : 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(0, fy - 1, pCanvas.width, 2.5);
      ctx.restore();
    }

    dom['th-preview-title'].textContent = run.template.name;
    dom['th-preview-pct'].textContent = `${pct}%`;
    dom['th-progress-fill'].style.width = `${pct}%`;
    dom['th-preview-rows'].textContent = `${weaver.getRowsWoven()} / ${weaver.getTotalRows()} fileiras`;

    const attempts = run.perfects + run.goods + run.misses;
    const acc = attempts > 0 ? Math.round(((run.perfects + run.goods) / attempts) * 100) : 100;
    dom['th-preview-acc'].textContent = `${acc}% precisão`;
  }

  // =========================================================================
  // EFEITOS VISUAIS & RENDERIZAÇÃO 60FPS DA PISTA RÍTMICA (CANVAS 2D)
  // =========================================================================
  let hwWidth = 420;
  let hwHeight = 520;

  function resizeHighwayCanvas() {
    const canvas = dom['th-highway-canvas'];
    const shell = dom['th-highway-shell'];
    if (!canvas || !shell) return;
    const rect = shell.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    hwWidth = rect.width;
    hwHeight = rect.height;
    canvas.width = Math.round(hwWidth * dpr);
    canvas.height = Math.round(hwHeight * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getHighwayMetrics() {
    const topY = 22;
    const hitY = hwHeight - 78;
    const botY = hwHeight - 6;
    const topW = hwWidth * 0.44;
    const hitW = hwWidth * 0.86;
    const botW = hwWidth * 0.93;
    return { topY, hitY, botY, topW, hitW, botW };
  }

  function projectLanePoint(laneIdx, u, m) {
    let y, wAtY;
    if (u <= 1) {
      const clampedU = Math.max(0, u);
      const p = Math.pow(clampedU, 1.62);
      y = m.topY + (m.hitY - m.topY) * p;
      wAtY = m.topW + (m.hitW - m.topW) * p;
    } else {
      const extra = Math.min(0.12, u - 1);
      y = m.hitY + extra * 110;
      wAtY = m.hitW + extra * 36;
    }
    const laneW = wAtY / 3;
    const x = hwWidth * 0.5 + (laneIdx - 1) * laneW;
    const scale = wAtY / m.hitW;
    return { x, y, laneW, scale };
  }

  function spawnHitEffects(laneIdx, quality, pts) {
    if (!run) return;
    const m = getHighwayMetrics();
    const pos = projectLanePoint(laneIdx, 1, m);
    const lane = LANES[laneIdx];
    const rainbow = ['#fde047', '#f59e0b', '#ec4899', '#38bdf8', '#69f0ae'];

    // Anel de impacto (Shockwave)
    run.shockwaves.push({
      x: pos.x,
      y: pos.y,
      r: 18,
      maxR: quality === 'perfect' ? 66 : 48,
      alpha: 0.95,
      color: run.powerActive ? '#fde047' : lane.glow
    });

    // Explosão de partículas (fios e faíscas)
    const count = quality === 'perfect' ? (run.powerActive ? 24 : 18) : 9;
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * (0.1 + Math.random() * 0.8);
      const spd = 95 + Math.random() * 210;
      run.particles.push({
        x: pos.x + (Math.random() - 0.5) * 18,
        y: pos.y + (Math.random() - 0.5) * 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 2.2 + Math.random() * 3.4,
        life: 0.42 + Math.random() * 0.34,
        maxLife: 0.76,
        color: run.powerActive ? rainbow[i % rainbow.length] : (i % 3 === 0 ? '#ffffff' : lane.glow)
      });
    }

    const label = quality === 'perfect' ? `PERFEITO! +${pts}` : `BOM! +${pts}`;
    const col = run.powerActive ? '#fde047' : (quality === 'perfect' ? '#69f0ae' : '#74c0fc');
    spawnCallout(label, col, quality === 'perfect' ? 1.08 : 0.94);
  }

  function spawnPowerBurst() {
    if (!run) return;
    const m = getHighwayMetrics();
    const colors = ['#fde047', '#f59e0b', '#ec4899', '#38bdf8'];
    for (let i = 0; i < 36; i++) {
      const laneIdx = i % 3;
      const pos = projectLanePoint(laneIdx, 1, m);
      run.particles.push({
        x: pos.x + (Math.random() - 0.5) * 40,
        y: pos.y,
        vx: (Math.random() - 0.5) * 260,
        vy: -140 - Math.random() * 260,
        size: 3 + Math.random() * 4,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.1,
        color: colors[i % colors.length]
      });
    }
  }

  function spawnCallout(text, color, scale) {
    if (!run) return;
    // Mantém pilha limpa para não poluir a visão
    if (run.callouts.length > 3) run.callouts.shift();
    run.callouts.push({
      text,
      color: color || '#ffffff',
      scale: scale || 1,
      age: 0,
      dur: 0.72,
      yOffset: run.callouts.length * -26
    });
  }

  function renderHighway(dt, now) {
    const canvas = dom['th-highway-canvas'];
    if (!canvas || !run) return;
    const ctx = canvas.getContext('2d');
    const m = getHighwayMetrics();
    const cx = hwWidth * 0.5;

    ctx.clearRect(0, 0, hwWidth, hwHeight);

    // 1. Trapézio da pista (Highway)
    const tl = cx - m.topW * 0.5;
    const tr = cx + m.topW * 0.5;
    const bl = cx - m.botW * 0.5;
    const br = cx + m.botW * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tl, m.topY);
    ctx.lineTo(tr, m.topY);
    ctx.lineTo(br, m.botY);
    ctx.lineTo(bl, m.botY);
    ctx.closePath();

    const bgGrad = ctx.createLinearGradient(0, m.topY, 0, m.botY);
    if (run.powerActive) {
      bgGrad.addColorStop(0, 'rgba(32, 16, 46, 0.78)');
      bgGrad.addColorStop(0.55, 'rgba(26, 20, 42, 0.88)');
      bgGrad.addColorStop(1, 'rgba(42, 22, 34, 0.94)');
    } else {
      bgGrad.addColorStop(0, 'rgba(13, 19, 27, 0.62)');
      bgGrad.addColorStop(0.65, 'rgba(16, 23, 33, 0.84)');
      bgGrad.addColorStop(1, 'rgba(12, 18, 26, 0.94)');
    }
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.clip();

    // 2. Brilho vertical sutil na coluna de cada trilha ao pressionar
    for (let i = 0; i < 3; i++) {
      const glow = Math.max(run.lanePressGlow[i], run.laneHeld[i] ? 0.35 : 0);
      if (glow > 0.01) {
        const t0 = tl + (m.topW / 3) * i;
        const t1 = tl + (m.topW / 3) * (i + 1);
        const b0 = bl + (m.botW / 3) * i;
        const b1 = bl + (m.botW / 3) * (i + 1);
        const lg = ctx.createLinearGradient(0, m.topY, 0, m.hitY);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, LANES[i].color + Math.round(glow * 70).toString(16).padStart(2, '0'));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(t0, m.topY);
        ctx.lineTo(t1, m.topY);
        ctx.lineTo(b1, m.botY);
        ctx.lineTo(b0, m.botY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Linhas horizontais de batida (Beat Grid) descendo em perspectiva
    const beatMs = run.beatMs;
    const travel = run.diff.travelMs;
    const firstBeat = Math.floor(run.songTime / beatMs);
    const lastBeat = Math.ceil((run.songTime + travel) / beatMs);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const bt = b * beatMs;
      const u = 1 - (bt - run.songTime) / travel;
      if (u < 0 || u > 1.08) continue;
      const p = Math.pow(u, 1.62);
      const y = m.topY + (m.hitY - m.topY) * p;
      const wAtY = m.topW + (m.hitW - m.topW) * p;
      const isBar = (b % 4 === 0);
      ctx.strokeStyle = run.powerActive
        ? (isBar ? 'rgba(253, 224, 71, 0.34)' : 'rgba(236, 72, 153, 0.16)')
        : (isBar ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)');
      ctx.lineWidth = isBar ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(cx - wAtY * 0.5, y);
      ctx.lineTo(cx + wAtY * 0.5, y);
      ctx.stroke();
    }

    // 4. Divisórias das 3 trilhas em perspectiva
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.2;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(tl + (m.topW / 3) * i, m.topY);
      ctx.lineTo(bl + (m.botW / 3) * i, m.botY);
      ctx.stroke();
    }

    // 5. Efeito Overdrive (raios energéticos subindo nas laterais)
    if (run.powerActive) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.012);
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.35 + pulse * 0.35).toFixed(2)})`;
      ctx.lineWidth = 3;
      [0, 1].forEach((side) => {
        ctx.beginPath();
        for (let s = 0; s <= 12; s++) {
          const t = s / 12;
          const baseX = side === 0 ? (tl + (bl - tl) * t + 6) : (tr + (br - tr) * t - 6);
          const jitter = Math.sin(now * 0.025 + s * 1.6 + side * 3) * 4.5;
          const py = m.topY + (m.botY - m.topY) * t;
          if (s === 0) ctx.moveTo(baseX + jitter, py);
          else ctx.lineTo(baseX + jitter, py);
        }
        ctx.stroke();
      });
    }

    ctx.restore();

    // 6. Trilhos laterais luminosos do trapézio
    ctx.save();
    ctx.strokeStyle = run.powerActive ? '#fde047' : 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = run.powerActive ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(tl, m.topY);
    ctx.lineTo(bl, m.botY);
    ctx.moveTo(tr, m.topY);
    ctx.lineTo(br, m.botY);
    ctx.stroke();
    ctx.restore();

    // 7. Linha de Acerto (Hit Line)
    ctx.save();
    const hitL = cx - m.hitW * 0.5;
    const hitR = cx + m.hitW * 0.5;
    ctx.strokeStyle = run.powerActive
      ? 'rgba(253, 224, 71, 0.85)'
      : `rgba(255, 255, 255, ${(0.42 + run.highwayPulse * 0.4).toFixed(2)})`;
    ctx.lineWidth = run.powerActive ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(hitL, m.hitY);
    ctx.lineTo(hitR, m.hitY);
    ctx.stroke();
    ctx.restore();

    // 8. Receptores das 3 trilhas na linha inferior
    const baseMult = getBaseMultiplier(run.combo);
    for (let i = 0; i < 3; i++) {
      const lane = LANES[i];
      const pos = projectLanePoint(i, 1, m);
      const shakeX = run.laneShake[i] > 0 ? Math.sin(now * 0.085) * 7 * run.laneShake[i] : 0;
      const rx = pos.x + shakeX;
      const ry = pos.y;
      const r = Math.min(28, pos.laneW * 0.34);

      ctx.save();

      // Aura de energia em combo alto (3x/4x) ou Tear Power
      if (baseMult >= 3 || run.powerActive) {
        const auraR = r + 7 + Math.sin(now * 0.012 + i) * 3.5;
        const ag = ctx.createRadialGradient(rx, ry, r * 0.4, rx, ry, auraR + 10);
        ag.addColorStop(0, run.powerActive ? 'rgba(253, 224, 71, 0.42)' : lane.glow + '55');
        ag.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(rx, ry, auraR + 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // Corpo do receptor
      const pressedScale = run.laneHeld[i] ? 0.92 : (1 + run.lanePressGlow[i] * 0.14);
      ctx.translate(rx, ry);
      ctx.scale(pressedScale, pressedScale * 0.72); // Leve achatamento em perspectiva

      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = run.lanePressGlow[i] > 0.25 ? lane.color + 'cc' : 'rgba(14, 20, 28, 0.82)';
      ctx.fill();

      ctx.lineWidth = 3.2;
      if (run.laneErrorFlash[i] > 0.1) {
        ctx.strokeStyle = '#ff6b6b';
      } else if (run.powerActive) {
        ctx.strokeStyle = '#fde047';
      } else {
        ctx.strokeStyle = run.lanePressGlow[i] > 0.2 ? '#ffffff' : lane.color;
      }
      ctx.stroke();

      // Ícone central do receptor
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(r * 0.9)}px "Archivo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lane.icon, 0, 1);

      ctx.restore();

      // Rótulos sob os receptores (Esq / Bat / Dir + atalhos)
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(240, 245, 250, 0.92)';
      ctx.font = '700 12.5px "Archivo", sans-serif';
      ctx.fillText(lane.label, rx, m.hitY + 34);
      ctx.fillStyle = lane.glow;
      ctx.font = '600 10.5px "Archivo", sans-serif';
      ctx.fillText(`[${lane.keyHint}]`, rx, m.hitY + 49);
      ctx.restore();
    }

    // 9. Notas rítmicas descendo na pista
    for (let i = 0; i < run.notes.length; i++) {
      const note = run.notes[i];
      if (note.hit) continue;
      const dtNote = note.time - run.songTime;
      if (dtNote > travel) break;
      if (dtNote < -120) continue;

      const u = 1 - dtNote / travel;
      if (u < 0) continue;

      const pos = projectLanePoint(note.lane, u, m);
      const lane = LANES[note.lane];
      const r = Math.min(25, pos.laneW * 0.31);
      const isPowerNote = Boolean(note.phraseId);
      const pastFade = dtNote < 0 ? Math.max(0, 1 + dtNote / 120) : 1;
      const fadeAlpha = (note.missed ? 0.45 : Math.min(1, u * 4.5)) * pastFade;

      ctx.save();
      ctx.globalAlpha = fadeAlpha;
      ctx.translate(pos.x, pos.y);
      ctx.scale(1, 0.72); // Disco em perspectiva 3D-feel

      // Halo estrelado dourado para notas de Frase de Tear Power
      if (isPowerNote && !note.missed) {
        const starGlow = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.65);
        starGlow.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
        starGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = starGlow;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
        ctx.fill();
      }

      // Base / sombra 3D da nota
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.arc(0, 4.5, r, 0, Math.PI * 2);
      ctx.fill();

      // Corpo da nota com gradiente vibrante
      const ng = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
      if (note.missed) {
        ng.addColorStop(0, '#999');
        ng.addColorStop(1, '#444');
      } else if (run.powerActive) {
        ng.addColorStop(0, '#ffffff');
        ng.addColorStop(0.45, '#fde047');
        ng.addColorStop(1, '#ec4899');
      } else {
        ng.addColorStop(0, '#ffffff');
        ng.addColorStop(0.35, lane.glow);
        ng.addColorStop(1, lane.color);
      }
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Contorno de alto contraste
      ctx.lineWidth = isPowerNote ? 3.2 : 2.2;
      ctx.strokeStyle = isPowerNote ? '#fde047' : '#ffffff';
      ctx.stroke();

      // Ícone da trilha (ou estrela para frase de energia)
      ctx.fillStyle = '#0e1319';
      ctx.font = `800 ${Math.max(10, Math.round(r * 0.92))}px "Archivo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isPowerNote ? '★' : lane.icon, 0, 1);

      ctx.restore();
    }

    // 10. Shockwaves (anéis de impacto)
    for (let i = run.shockwaves.length - 1; i >= 0; i--) {
      const sw = run.shockwaves[i];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 14);
      sw.alpha -= dt * 2.8;
      if (sw.alpha <= 0.02) {
        run.shockwaves.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = sw.alpha;
      ctx.translate(sw.x, sw.y);
      ctx.scale(1, 0.72);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 11. Partículas luminosas (fios e faíscas)
    for (let i = run.particles.length - 1; i >= 0; i--) {
      const pt = run.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        run.particles.splice(i, 1);
        continue;
      }
      pt.vy += 380 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;

      ctx.save();
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 12. Partículas contínuas sutis durante Overdrive (Tear Power)
    if (run.powerActive && Math.random() < 0.45) {
      run.particles.push({
        x: cx + (Math.random() - 0.5) * m.hitW * 0.85,
        y: m.hitY,
        vx: (Math.random() - 0.5) * 36,
        vy: -90 - Math.random() * 110,
        size: 2 + Math.random() * 2.5,
        life: 0.55,
        maxLife: 0.55,
        color: Math.random() > 0.45 ? '#fde047' : '#f472b6'
      });
    }

    // 13. Textos flutuantes animados (PERFEITO! / BOM! / ERROU / COMBO / TEAR POWER)
    for (let i = run.callouts.length - 1; i >= 0; i--) {
      const c = run.callouts[i];
      c.age += dt;
      if (c.age >= c.dur) {
        run.callouts.splice(i, 1);
        continue;
      }
      const prog = c.age / c.dur;
      const pop = prog < 0.16 ? (0.65 + (prog / 0.16) * 0.5) : (1.15 - (prog - 0.16) * 0.18);
      const alpha = prog > 0.65 ? Math.max(0, 1 - (prog - 0.65) / 0.35) : 1;
      const cy = m.hitY - 58 + c.yOffset - prog * 28;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.scale(pop * c.scale, pop * c.scale);
      ctx.font = '800 20px "Archivo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10, 14, 20, 0.82)';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  // =========================================================================
  // CONFETES NA TELA DE RESULTADOS
  // =========================================================================
  function spawnConfetti() {
    const canvas = dom['th-confetti-canvas'];
    if (!canvas) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const palette = ['#005CA9', '#E30613', '#F59E0B', '#10B981', '#EC4899', '#38BDF8', '#FDE047'];
    confettiPieces = [];
    for (let i = 0; i < 120; i++) {
      confettiPieces.push({
        x: Math.random() * canvas.width,
        y: -20 - Math.random() * canvas.height * 0.6,
        vx: (Math.random() - 0.5) * 90,
        vy: 90 + Math.random() * 170,
        w: 7 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 7,
        color: palette[i % palette.length]
      });
    }
  }

  function renderConfetti(dt) {
    const canvas = dom['th-confetti-canvas'];
    if (!canvas || !confettiPieces.length) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < confettiPieces.length; i++) {
      const p = confettiPieces[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.y > canvas.height + 24) {
        p.y = -18;
        p.x = Math.random() * canvas.width;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      ctx.restore();
    }
  }

  // =========================================================================
  // LOOP PRINCIPAL (requestAnimationFrame)
  // =========================================================================
  function ensureLoopRunning() {
    if (rafId) return;
    lastFrameTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function tick(now) {
    rafId = null;
    if (state === 'IDLE') return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
    lastFrameTs = now;

    if (state === 'PLAYING' && run) {
      const prevSong = run.songTime;
      run.songTime = Math.max(prevSong, now - run.playClockOrigin);
      const songDt = (run.songTime - prevSong) / 1000;
      ensureNotesAhead(run.songTime + 5200);

      // Drena barra de Tear Power durante Overdrive (~9.5s para carga 100%)
      if (run.powerActive) {
        run.tearPower = Math.max(0, run.tearPower - songDt * 10.5);
        if (run.tearPower <= 0.1) {
          deactivateTearPower();
        } else {
          dom['th-power-pct'].textContent = `${Math.round(run.tearPower)}%`;
          dom['th-power-fill'].style.width = `${run.tearPower.toFixed(1)}%`;
        }
      }

      // Detecta notas que passaram da janela sem acerto
      const missLimit = run.diff.goodMs;
      for (let i = 0; i < run.notes.length; i++) {
        const n = run.notes[i];
        if (n.hit || n.missed) continue;
        if (run.songTime - n.time > missLimit) {
          n.missed = true;
          registerMiss(n.lane, n, false);
        } else if (n.time > run.songTime) {
          break;
        }
      }

      // Limpeza periódica de notas muito antigas da memória
      if (run.notes.length > 120) {
        let cut = 0;
        while (cut < run.notes.length && (run.notes[cut].hit || run.notes[cut].missed) && (run.songTime - run.notes[cut].time > 900)) {
          cut++;
        }
        if (cut > 20) run.notes.splice(0, cut);
      }
    }

    // Decaimento suave das animações dos receptores
    if (run && (state === 'COUNTDOWN' || state === 'PLAYING' || state === 'PAUSED')) {
      for (let i = 0; i < 3; i++) {
        run.lanePressGlow[i] = Math.max(0, run.lanePressGlow[i] - dt * 3.8);
        run.laneShake[i] = Math.max(0, run.laneShake[i] - dt * 6.5);
        run.laneErrorFlash[i] = Math.max(0, run.laneErrorFlash[i] - dt * 4.5);
      }
      run.highwayPulse = Math.max(0, run.highwayPulse - dt * 2.4);
      renderHighway(dt, now);
    }

    if (state === 'RESULTS') {
      renderConfetti(dt);
    }

    if (state === 'COUNTDOWN' || state === 'PLAYING' || state === 'RESULTS') {
      rafId = requestAnimationFrame(tick);
    }
  }

  // =========================================================================
  // CICLO DE VIDA (ABRIR / FECHAR TEARHERO SEM VAZAMENTOS)
  // =========================================================================
  function open() {
    if (state !== 'IDLE') return;
    if (!root) buildMarkup();

    if (window.TearHeroAudio) window.TearHeroAudio.unlock();

    // Fecha painel lateral se estiver aberto
    if (document.body.classList.contains('panel-open')) {
      const panelClose = document.getElementById('panel-close');
      if (panelClose) panelClose.click();
    }

    // Salva estado do tear 3D antes do jogo
    if (window.loomHardware) {
      prevLoomState = {
        playing: Boolean(window.loomHardware.playing),
        hardwareActive: Boolean(window.loomHardware.hardwareActive)
      };
      window.loomHardware.playing = false;
      window.loomHardware.hardwareActive = false;
      if (window.loomHardware.setHeroCamera) {
        window.loomHardware.setHeroCamera(true);
      }
    }

    // Intercepta eventos dos sensores ESP32 e modo virtual
    if (window.loomHardwareInput && window.loomHardwareInput.setInterceptor) {
      window.loomHardwareInput.setInterceptor(onHardwareSensorEvent);
    }

    document.body.classList.add('hero-on');
    root.classList.add('open');
    if (heroBtn) heroBtn.setAttribute('aria-pressed', 'true');

    syncAutoPowerUI();
    syncMuteUI();
    playSfx('ui_confirm');
    setScreen('SELECT_TEMPLATE');
  }

  function close() {
    if (state === 'IDLE') return;
    clearCountdownTimers();
    stopLoop();
    confettiPieces = [];
    strayMissBackup = null;

    if (window.TearHeroAudio) {
      window.TearHeroAudio.stopGroove();
    }

    // Libera interceptor de sensores
    if (window.loomHardwareInput && window.loomHardwareInput.setInterceptor) {
      window.loomHardwareInput.setInterceptor(null);
    }

    // Restaura tecido original, câmera, iluminação e estado de animação do tear 3D
    if (window.loomHardware) {
      if (window.loomHardware.restoreDefaultCloth) window.loomHardware.restoreDefaultCloth();
      if (window.loomHardware.setHeroCamera) window.loomHardware.setHeroCamera(false);
      window.loomHardware.hardwareActive = prevLoomState.hardwareActive;
      window.loomHardware.playing = prevLoomState.playing;
    }

    clothHandle = null;
    weaver = null;
    run = null;
    state = 'IDLE';

    if (root) root.classList.remove('open');
    document.body.classList.remove('hero-on');
    if (heroBtn) heroBtn.setAttribute('aria-pressed', 'false');
  }

  function toggle() {
    if (state === 'IDLE') open();
    else close();
  }

  function init() {
    if (document.body.classList.contains('m')) return; // Escopo desktop apenas
    heroBtn = document.getElementById('hero-btn');
    buildMarkup();

    if (heroBtn) {
      heroBtn.addEventListener('click', toggle);
    }

    window.addEventListener('keydown', onHeroKeyDown);
    window.addEventListener('resize', () => {
      if (state === 'COUNTDOWN' || state === 'PLAYING' || state === 'PAUSED') {
        resizeHighwayCanvas();
      } else if (state === 'RESULTS' && dom['th-confetti-canvas']) {
        dom['th-confetti-canvas'].width = window.innerWidth;
        dom['th-confetti-canvas'].height = window.innerHeight;
      }
    });
  }

  window.TearHero = {
    open,
    close,
    toggle,
    isOpen: () => state !== 'IDLE',
    getState: () => state,
    getRunInfo: () => run ? {
      state,
      songTime: run.playClockOrigin && state === 'PLAYING' ? Math.max(run.songTime, performance.now() - run.playClockOrigin) : run.songTime,
      score: run.score,
      combo: run.combo,
      maxCombo: run.maxCombo,
      perfects: run.perfects,
      goods: run.goods,
      misses: run.misses,
      tearPower: run.tearPower,
      powerActive: run.powerActive,
      powersUsed: run.powersUsed,
      progress: weaver ? weaver.getProgress() : 0,
      upcoming: run.notes.filter((n) => !n.hit && !n.missed).slice(0, 6).map((n) => ({ id: n.id, time: n.time, lane: n.lane, phraseId: n.phraseId }))
    } : null
  };

  let initialized = false;
  function safeInit() {
    if (initialized) return;
    if (!document.body) return;
    initialized = true;
    init();
  }

  if (document.body && (document.getElementById('hero-btn') || document.getElementById('tear-hero-root'))) {
    safeInit();
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeInit);
  } else {
    safeInit();
  }
})();
