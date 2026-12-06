/**
 * TEAR HERO – Engine Rítmica, Overlay Glassmorphism e Integração 3D/ESP32
 *
 * Controlado pelos sensores físicos do ESP32 (pedal_esq, batente, pedal_dir)
 * via window.loomHardwareInput e totalmente compatível com modo virtual
 * (mouse e teclado 1/A, 2/S, 3/D, Espaço, Esc).
 *
 * Suporta:
 * - Fluxo em 3 etapas: Peça -> Música (ou Ritmo Livre) -> Dificuldade
 * - Relógio único sincronizado via AudioContext.currentTime (sem drift)
 * - Notas longas (Sustain) em perspectiva com pontuação contínua e tolerância de 150ms
 * - Prévia de refrão em loop suave (hover + pedais) com debounce 250ms e fade 300ms
 * - SFX estilo Guitar Hero (guitarra limpa nos acertos + ducking no erro)
 */
(function () {
  // Configurações centrais de jogabilidade física (fáceis de ajustar/reverter)
  const ENABLE_SUSTAIN_NOTES = false;
  const LEAD_TIME_SCALE = 1.3; // +30% no tempo visual de descida (travelMs / leadTimeMs)
  const MIN_NOTE_GAP_MS = 350;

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

  // Dificuldades para o modo Ritmo Livre (músicas reais usam TearHeroTracks.DIFFICULTY_PROFILES)
  const DIFFICULTIES = [
    {
      id: 'iniciante',
      name: 'Iniciante',
      badge: 'Fácil',
      bpm: 64,
      travelMs: 2700,
      perfectMs: 100,
      goodMs: 200,
      minSameLaneMs: 360,
      minAnyLaneMs: 250,
      desc: 'Bem devagar, na ordem do tear: pedal, batente, pedal, batente.'
    },
    {
      id: 'artesao',
      name: 'Artesão',
      badge: 'Médio',
      bpm: 80,
      travelMs: 2200,
      perfectMs: 85,
      goodMs: 165,
      minSameLaneMs: 260,
      minAnyLaneMs: 190,
      desc: 'Ritmo de trabalho na ordem do tear, com algumas pausas e contratempos.'
    },
    {
      id: 'mestre',
      name: 'Mestre',
      badge: 'Difícil',
      bpm: 100,
      travelMs: 1750,
      perfectMs: 70,
      goodMs: 135,
      minSameLaneMs: 220,
      minAnyLaneMs: 165,
      desc: 'Tecelã experiente: o ciclo do tear mais rápido, com colcheias.'
    }
  ];

  // Ciclo do tear nas trilhas: 0 = pedal esquerdo, 1 = batente, 2 = pedal direito
  const LOOM_CYCLE = [0, 1, 2, 1];

  // Bibliotecas de motivos musicais (Modo Ritmo Livre)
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
  const SUSTAIN_END_TOLERANCE_MS = 150;
  const SUSTAIN_PTS_PER_SEC = 45;
  const SUSTAIN_POWER_PER_SEC = 2.2;

  let root = null;
  let heroBtn = null;

  // Estado geral da aplicação TearHero
  // IDLE | SELECT_TEMPLATE | SELECT_TRACK | SELECT_DIFFICULTY | COUNTDOWN | PLAYING | PAUSED | RESULTS
  let state = 'IDLE';
  let templates = [];
  let tracks = [];
  let tracksLoaded = false;
  let selectedTemplateIdx = 0;
  let selectedTrackIdx = 0;
  let hoveredTrackIdx = -1;
  let selectedDiffIdx = 0;
  let autoPower = true;

  // Estado da prévia de áudio e cache de capas indisponíveis
  let previewStatus = { playing: false, trackId: null, loading: false, error: false };
  const failedCoverUrls = new Set();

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
  let countdownSessionId = 0;
  let confettiPieces = [];

  // Rastreamento de ponteiros ativos no canvas da pista (suporte real a sustain mouse/toque)
  const activeCanvasPointers = new Map();

  // Rastreamento de chord físico (pedal_esq + pedal_dir)
  const lastPedalPressTs = { 0: -9999, 2: -9999 };
  let strayMissBackup = null;

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function escHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function formatNumber(n) {
    return Math.round(n).toLocaleString('pt-BR');
  }

  function getActiveTemplate() {
    return templates[selectedTemplateIdx] || templates[0];
  }

  function getActiveTrack() {
    if (tracks.length) {
      return tracks[selectedTrackIdx] || tracks[0];
    }
    return window.TearHeroTracks
      ? window.TearHeroTracks.FREE_MODE_TRACK
      : { id: 'ritmo-livre', title: 'Ritmo Livre', artist: 'Modo Clássico', accentColor: '#10b981', isFreeMode: true };
  }

  function getDisplayedTrack() {
    if (hoveredTrackIdx >= 0 && tracks[hoveredTrackIdx]) {
      return tracks[hoveredTrackIdx];
    }
    return getActiveTrack();
  }

  function getActiveDiff() {
    const base = DIFFICULTIES[selectedDiffIdx] || DIFFICULTIES[0];
    const track = getActiveTrack();
    const resolved = (track && !track.isFreeMode && window.TearHeroTracks && window.TearHeroTracks.DIFFICULTY_PROFILES[base.id])
      ? Object.assign({}, base, window.TearHeroTracks.DIFFICULTY_PROFILES[base.id], { bpm: track.bpm || base.bpm })
      : Object.assign({}, base);
    resolved.travelMs = Math.round((resolved.travelMs || 2200) * LEAD_TIME_SCALE);
    return resolved;
  }

  function prepareChartResult(built) {
    if (!built || !Array.isArray(built.notes)) return built;

    const filteredNotes = [];
    const phraseStats = Object.create(null);
    let lastAcceptedTime = -Infinity;
    let sustainCount = 0;

    for (let i = 0; i < built.notes.length; i++) {
      const src = built.notes[i];
      if (MIN_NOTE_GAP_MS > 0 && (src.time - lastAcceptedTime) < MIN_NOTE_GAP_MS) {
        continue;
      }

      const keepSustain = Boolean(ENABLE_SUSTAIN_NOTES && src.isSustain && src.duration > 0);
      const duration = keepSustain ? src.duration : 0;
      const note = Object.assign({}, src, {
        id: filteredNotes.length + 1,
        lane: LOOM_CYCLE[filteredNotes.length % LOOM_CYCLE.length],
        duration,
        endTime: src.time + duration,
        isSustain: keepSustain
      });

      if (keepSustain) sustainCount++;
      if (note.phraseId) {
        if (!phraseStats[note.phraseId]) {
          phraseStats[note.phraseId] = { total: 0, hits: 0, failed: false };
        }
        phraseStats[note.phraseId].total++;
      }

      filteredNotes.push(note);
      lastAcceptedTime = note.time;
    }

    return Object.assign({}, built, {
      notes: filteredNotes,
      phraseStats,
      stats: {
        total: filteredNotes.length,
        sustains: sustainCount,
        phrases: Object.keys(phraseStats).length
      }
    });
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

  function getLiveSongTimeMs(nowPerf) {
    if (!run) return 0;
    if (!run.isFreeMode && window.TearHeroAudio && (window.TearHeroAudio.isTrackPlaying() || window.TearHeroAudio.isTrackPaused())) {
      return window.TearHeroAudio.getTrackTimeMs(true);
    }
    const now = nowPerf || performance.now();
    return run.playClockOrigin ? Math.max(run.songTime, now - run.playClockOrigin) : run.songTime;
  }

  // Helper de capa de álbum com fallback procedural elegante (sem imagem quebrada)
  function buildCoverMarkup(track, showTag) {
    const accent = (track && track.accentColor) || '#3498db';
    const initials = window.TearHeroTracks ? window.TearHeroTracks.getTrackInitials(track) : '♪';
    const tagText = track && track.isFreeMode ? 'CLÁSSICO' : 'GUITARRA';
    const hasValidCover = Boolean(track && track.cover && !track.isFreeMode && !failedCoverUrls.has(track.cover));

    const imgHtml = hasValidCover
      ? `<img src="${escHtml(track.cover)}" alt="Capa de ${escHtml(track.title)}" loading="lazy" data-cover-url="${escHtml(track.cover)}">`
      : '';

    return `
      <div class="th-cover-fallback" style="--track-accent:${escHtml(accent)}">
        <span class="th-cover-fallback-icon">${escHtml(initials)}</span>
        ${showTag ? `<span class="th-cover-fallback-tag">${tagText}</span>` : ''}
      </div>
      ${imgHtml}
    `;
  }

  function attachCoverErrorHandlers(container) {
    if (!container) return;
    container.querySelectorAll('img[data-cover-url]').forEach((img) => {
      img.addEventListener('error', () => {
        const url = img.getAttribute('data-cover-url');
        if (url) failedCoverUrls.add(url);
        img.remove();
      }, { once: true });
    });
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
          <div class="th-kicker">Catálogo de Peças</div>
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
            <button type="button" class="th-btn-primary" id="th-tpl-confirm">Escolher Música ▼</button>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq [1/A]: Anterior</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente [2/S]: Confirmar</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir [3/D]: Próximo</span>
          </div>
        </div>
      </section>

      <!-- TELA 2: SELEÇÃO DE MÚSICA (PAINEL DIVIDIDO) -->
      <section class="th-screen th-modal-screen" id="th-screen-track" aria-label="Escolha a música">
        <div class="th-modal-card th-track-modal glass">
          <div class="th-kicker">Repertório Musical</div>
          <h2 class="th-modal-title">Escolha a música para tecer</h2>
          <p class="th-modal-sub">Peça selecionada: <strong id="th-track-tpl-name">Tecido SENAI</strong>. Passe o cursor ou use os pedais para ouvir a prévia do refrão.</p>

          <div class="th-track-split">
            <!-- Card de Destaque à Esquerda -->
            <div class="th-track-spotlight" id="th-track-spotlight">
              <div class="th-spotlight-cover" id="th-spotlight-cover"></div>
              <h3 class="th-spotlight-title" id="th-spotlight-title">Carregando…</h3>
              <p class="th-spotlight-artist" id="th-spotlight-artist"></p>
              <div class="th-spotlight-meta" id="th-spotlight-meta"></div>
              <div class="th-spotlight-record" id="th-spotlight-record"></div>
              <div class="th-preview-pill" id="th-preview-pill">
                <span class="th-eq" id="th-spotlight-eq" aria-hidden="true"><i></i><i></i><i></i></span>
                <span id="th-preview-pill-text">Prévia do refrão</span>
              </div>
            </div>

            <!-- Lista Rolável à Direita -->
            <div class="th-track-list-wrap">
              <div class="th-track-list-head">
                <span>Catálogo</span>
                <span id="th-track-count">0 faixas</span>
              </div>
              <div class="th-track-list" id="th-track-list" role="listbox" aria-label="Lista de músicas"></div>
            </div>
          </div>

          <div class="th-modal-actions">
            <button type="button" class="th-btn-secondary" id="th-track-back">← Trocar peça</button>
            <button type="button" class="th-btn-primary" id="th-track-confirm">Escolher Dificuldade ▼</button>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq [1/A]: Anterior</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente [2/S]: Confirmar</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir [3/D]: Próximo</span>
          </div>
        </div>
      </section>

      <!-- TELA 3: SELEÇÃO DE DIFICULDADE -->
      <section class="th-screen th-modal-screen" id="th-screen-difficulty" aria-label="Escolha a dificuldade">
        <div class="th-modal-card glass">
          <div class="th-kicker">Ritmo e Velocidade</div>
          <h2 class="th-modal-title">Escolha o nível de desafio</h2>
          <p class="th-modal-sub">Peça: <strong id="th-diff-tpl-name">Tecido SENAI</strong>. Quanto maior o nível, maior a velocidade e densidade das notas!</p>

          <div class="th-selected-track-pill" id="th-diff-track-pill">
            <div class="th-res-track-cover" id="th-diff-track-cover"></div>
            <div class="th-selected-track-text">
              <strong id="th-diff-track-title">Ritmo Livre</strong>
              <span id="th-diff-track-sub">Modo Clássico Procedural</span>
            </div>
          </div>

          <div class="th-diff-grid" id="th-diff-grid"></div>

          <div class="th-option-row">
            <label>
              <input type="checkbox" id="th-auto-power-chk" checked>
              Auto-ativar Tear Power em 100%
            </label>
            <span class="th-option-hint">Ou pise os 2 pedais / Espaço ≥ 50%</span>
          </div>

          <div class="th-modal-actions">
            <button type="button" class="th-btn-secondary" id="th-diff-back">← Trocar música</button>
            <button type="button" class="th-btn-primary" id="th-diff-start">Começar a Tecer! ▼</button>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq [1/A]: Anterior</span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente [2/S]: Iniciar</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir [3/D]: Próximo</span>
          </div>
        </div>
      </section>

      <!-- TELA 4: GAMEPLAY (COUNTDOWN + PLAYING) -->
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
              <div class="th-countdown-tip" id="th-countdown-tip">Prepare os pedais e o batente!</div>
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

      <!-- TELA 5: PAUSA -->
      <section class="th-screen th-pause-screen" id="th-screen-pause" aria-label="Jogo pausado">
        <div class="th-pause-card glass">
          <div class="th-kicker">Jogo Pausado</div>
          <h2 class="th-modal-title">Descanso na tecelagem</h2>
          <p class="th-modal-sub">Seu progresso nesta peça está preservado.</p>
          <div class="th-pause-actions">
            <button type="button" class="th-btn-primary" id="th-resume-btn">▶ Continuar [Batente / Esc]</button>
            <button type="button" class="th-btn-secondary" id="th-restart-btn">↻ Reiniciar [Pedal Esq]</button>
            <button type="button" class="th-btn-secondary" id="th-pause-exit-btn">✕ Sair do TearHero [Pedal Dir]</button>
          </div>
        </div>
      </section>

      <!-- TELA 6: RESULTADOS (PEÇA CONCLUÍDA 100%) -->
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

              <div class="th-selected-track-pill" id="th-res-track-pill">
                <div class="th-res-track-cover" id="th-res-track-cover"></div>
                <div class="th-selected-track-text">
                  <strong id="th-res-track-title">Ritmo Livre</strong>
                  <span id="th-res-track-artist">Modo Clássico</span>
                </div>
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
                <button type="button" class="th-btn-secondary" id="th-res-tracks">◀ Músicas</button>
                <button type="button" class="th-btn-primary" id="th-res-replay">▼ Jogar Novamente</button>
                <button type="button" class="th-btn-secondary" id="th-res-diff">▶ Dificuldade</button>
              </div>
            </div>
          </div>

          <div class="th-pedal-legend">
            <span class="th-legend-pill"><span class="th-dot-0">◀</span> Pedal Esq: <span id="th-res-left-hint">Trocar Música</span></span>
            <span class="th-legend-pill"><span class="th-dot-1">▼</span> Batente: Jogar Novamente</span>
            <span class="th-legend-pill"><span class="th-dot-2">▶</span> Pedal Dir: Trocar Dificuldade</span>
          </div>
        </div>
      </section>
    `;

    // Cache de referências DOM
    const ids = [
      'th-context-chip', 'th-auto-top-btn', 'th-mute-btn', 'th-pause-btn', 'th-exit-btn',
      'th-screen-template', 'th-screen-track', 'th-screen-difficulty', 'th-screen-play', 'th-screen-pause', 'th-screen-results',
      'th-tpl-prev', 'th-tpl-next', 'th-tpl-card', 'th-tpl-thumb', 'th-tpl-cat', 'th-tpl-name',
      'th-tpl-desc', 'th-tpl-swatches', 'th-tpl-rows', 'th-tpl-counter', 'th-tpl-exit', 'th-tpl-confirm',
      'th-track-tpl-name', 'th-track-spotlight', 'th-spotlight-cover', 'th-spotlight-title', 'th-spotlight-artist',
      'th-spotlight-meta', 'th-spotlight-record', 'th-preview-pill', 'th-spotlight-eq', 'th-preview-pill-text',
      'th-track-count', 'th-track-list', 'th-track-back', 'th-track-confirm',
      'th-diff-tpl-name', 'th-diff-track-pill', 'th-diff-track-cover', 'th-diff-track-title', 'th-diff-track-sub',
      'th-diff-grid', 'th-auto-power-chk', 'th-diff-back', 'th-diff-start',
      'th-hud-card', 'th-score-val', 'th-combo-val', 'th-mult-badge',
      'th-power-pct', 'th-power-btn', 'th-power-fill', 'th-power-cta',
      'th-highway-shell', 'th-highway-canvas', 'th-countdown-overlay', 'th-countdown-num', 'th-countdown-tip',
      'th-preview-title', 'th-preview-pct', 'th-preview-canvas', 'th-progress-fill', 'th-preview-rows', 'th-preview-acc',
      'th-resume-btn', 'th-restart-btn', 'th-pause-exit-btn',
      'th-confetti-canvas', 'th-finished-canvas', 'th-download-btn',
      'th-res-title', 'th-res-sub', 'th-res-rank',
      'th-res-track-pill', 'th-res-track-cover', 'th-res-track-title', 'th-res-track-artist',
      'th-res-score', 'th-res-acc', 'th-res-maxcombo', 'th-res-powers',
      'th-res-perfect', 'th-res-good', 'th-res-miss', 'th-rank-save',
      'th-res-tracks', 'th-res-replay', 'th-res-diff'
    ];
    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });

    if (window.TearHeroAudio && window.TearHeroAudio.setPreviewListener) {
      window.TearHeroAudio.setPreviewListener(onPreviewStateChange);
    }

    renderDifficultyCards();
    bindUIEvents();
  }

  // =========================================================================
  // TELA DE SELEÇÃO DE MÚSICAS (SELECT_TRACK)
  // =========================================================================
  async function ensureTracksLoaded() {
    if (tracksLoaded && tracks.length) return tracks;
    if (window.TearHeroTracks) {
      tracks = await window.TearHeroTracks.loadManifest();
    } else {
      tracks = [getActiveTrack()];
    }
    tracksLoaded = true;
    selectedTrackIdx = clamp(selectedTrackIdx, 0, Math.max(0, tracks.length - 1));
    return tracks;
  }

  function onPreviewStateChange(st) {
    previewStatus = st || { playing: false, trackId: null, loading: false, error: false };
    updatePreviewIndicators();
  }

  function updatePreviewIndicators() {
    if (state !== 'SELECT_TRACK') return;
    const shown = getDisplayedTrack();
    const isPlayingShown = Boolean(previewStatus.playing && shown && previewStatus.trackId === shown.id);
    const isLoadingShown = Boolean(previewStatus.loading && shown && previewStatus.trackId === shown.id);
    const isErrorShown = Boolean(previewStatus.error && shown && previewStatus.trackId === shown.id);

    const spot = dom['th-track-spotlight'];
    const pill = dom['th-preview-pill'];
    const eq = dom['th-spotlight-eq'];
    const pillText = dom['th-preview-pill-text'];

    if (spot) spot.classList.toggle('preview-playing', isPlayingShown);
    if (eq) eq.classList.toggle('on', isPlayingShown);
    if (pill) {
      pill.classList.toggle('active', isPlayingShown);
      pill.classList.toggle('error', isErrorShown);
    }
    if (pillText) {
      if (shown && shown.isFreeMode) {
        pillText.textContent = 'Groove sintetizado • 64 fileiras';
      } else if (isPlayingShown) {
        pillText.textContent = 'Tocando prévia do refrão';
      } else if (isLoadingShown) {
        pillText.textContent = 'Carregando prévia…';
      } else if (isErrorShown) {
        pillText.textContent = 'Áudio local indisponível (.ogg)';
      } else {
        pillText.textContent = 'Passe o cursor ou use os pedais para ouvir';
      }
    }

    // Atualiza micro-equalizador no item da lista à direita
    if (dom['th-track-list']) {
      dom['th-track-list'].querySelectorAll('.th-track-item').forEach((item) => {
        const tid = item.dataset.trackId;
        const playingItem = Boolean(previewStatus.playing && previewStatus.trackId === tid);
        const ind = item.querySelector('.th-track-item-ind');
        if (!ind) return;
        if (playingItem) {
          ind.innerHTML = `<span class="th-eq on" aria-hidden="true"><i></i><i></i><i></i></span>`;
        } else {
          ind.textContent = item.classList.contains('selected') ? '▶' : '';
        }
      });
    }
  }

  function renderTrackSpotlight(track) {
    if (!track || !dom['th-track-spotlight']) return;
    const accent = track.accentColor || '#3498db';
    dom['th-track-spotlight'].style.setProperty('--track-accent', accent);
    dom['th-spotlight-cover'].innerHTML = buildCoverMarkup(track, true);
    attachCoverErrorHandlers(dom['th-spotlight-cover']);

    dom['th-spotlight-title'].textContent = track.title;
    if (track.isFreeMode) {
      dom['th-spotlight-artist'].textContent = 'Modo Clássico • Groove do Tear';
      dom['th-spotlight-meta'].innerHTML = `
        <span class="th-meta-chip">64–100 BPM</span>
        <span class="th-meta-chip">64 fileiras</span>
        <span class="th-meta-chip">Ranking Oficial</span>
      `;
      dom['th-spotlight-record'].textContent = '';
    } else {
      const subParts = [track.artist];
      if (track.album) subParts.push(track.album);
      if (track.year) subParts.push(String(track.year));
      dom['th-spotlight-artist'].textContent = subParts.join(' • ');

      const durText = window.TearHeroTracks ? window.TearHeroTracks.formatDuration(track.durationSec) : '--:--';
      const starsText = window.TearHeroTracks ? window.TearHeroTracks.renderStars(track.difficultyRating) : '★★★☆☆';
      dom['th-spotlight-meta'].innerHTML = `
        <span class="th-meta-chip">${track.bpm} BPM</span>
        <span class="th-meta-chip">${escHtml(durText)}</span>
        <span class="th-meta-chip stars" title="Intensidade musical">${starsText}</span>
      `;

      const best = window.TearHeroTracks ? window.TearHeroTracks.getBestTrackRecord(track.id) : null;
      dom['th-spotlight-record'].textContent = best
        ? `🏆 Melhor local: ${formatNumber(best.score)} pts • Rank ${best.rank} (${best.accuracy}%)`
        : '';
    }
    updatePreviewIndicators();
  }

  function renderTrackList() {
    const listEl = dom['th-track-list'];
    if (!listEl) return;

    const realCount = tracks.filter((t) => !t.isFreeMode).length;
    dom['th-track-count'].textContent = `${realCount} ${realCount === 1 ? 'música' : 'músicas'}`;

    listEl.innerHTML = tracks.map((t, idx) => {
      const isSel = idx === selectedTrackIdx;
      const durText = window.TearHeroTracks ? window.TearHeroTracks.formatDuration(t.durationSec) : '';
      return `
        <button type="button"
          class="th-track-item${isSel ? ' selected' : ''}${t.isFreeMode ? ' free-mode' : ''}"
          style="--track-accent:${escHtml(t.accentColor || '#3498db')}"
          role="option"
          aria-selected="${isSel}"
          data-idx="${idx}"
          data-track-id="${escHtml(t.id)}">
          <span class="th-track-item-ind">${isSel ? '▶' : ''}</span>
          <span class="th-track-item-cover">${buildCoverMarkup(t, false)}</span>
          <span class="th-track-item-info">
            <span class="th-track-item-title">${escHtml(t.title)}</span>
            <span class="th-track-item-artist">${escHtml(t.artist)}</span>
          </span>
          <span class="th-track-item-meta">
            <span class="th-track-item-bpm">${t.isFreeMode ? 'Procedural' : `${t.bpm} BPM`}</span>
            <span>${escHtml(durText)}</span>
          </span>
        </button>
      `;
    }).join('');

    attachCoverErrorHandlers(listEl);

    listEl.querySelectorAll('.th-track-item').forEach((btn) => {
      const idx = Number(btn.dataset.idx);
      const track = tracks[idx];

      btn.addEventListener('mouseenter', () => {
        if (state !== 'SELECT_TRACK') return;
        hoveredTrackIdx = idx;
        renderTrackSpotlight(track);
        if (window.TearHeroAudio) {
          window.TearHeroAudio.schedulePreview(track, { source: 'hover' });
        }
      });

      btn.addEventListener('click', () => {
        if (window.TearHeroAudio) window.TearHeroAudio.unlock();
        if (idx === selectedTrackIdx) {
          confirmTrack();
        } else {
          selectedTrackIdx = idx;
          hoveredTrackIdx = -1;
          updateTrackSelection({ scroll: true, triggerPreview: true, source: 'focus' });
          playSfx('ui_move');
        }
      });

      btn.addEventListener('dblclick', () => {
        if (window.TearHeroAudio) window.TearHeroAudio.unlock();
        selectedTrackIdx = idx;
        hoveredTrackIdx = -1;
        confirmTrack();
      });
    });

    updateTrackSelection({ scroll: false, triggerPreview: false });
  }

  function updateTrackSelection(opts) {
    const options = opts || {};
    if (!tracks.length) return;
    selectedTrackIdx = ((selectedTrackIdx % tracks.length) + tracks.length) % tracks.length;
    const track = getActiveTrack();

    const listEl = dom['th-track-list'];
    if (listEl) {
      let activeItem = null;
      listEl.querySelectorAll('.th-track-item').forEach((btn) => {
        const isSel = Number(btn.dataset.idx) === selectedTrackIdx;
        btn.classList.toggle('selected', isSel);
        btn.setAttribute('aria-selected', String(isSel));
        if (isSel) activeItem = btn;
      });
      if (options.scroll && activeItem && typeof activeItem.scrollIntoView === 'function') {
        activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }

    renderTrackSpotlight(getDisplayedTrack());

    if (state === 'SELECT_TRACK') {
      const tpl = getActiveTemplate();
      dom['th-context-chip'].textContent = `${tpl ? tpl.name : 'Peça'} • ${track.title}`;
    }

    if (options.triggerPreview && window.TearHeroAudio) {
      window.TearHeroAudio.schedulePreview(track, { source: options.source || 'focus' });
    }
  }

  function stepTrack(dir) {
    if (!tracks.length) return;
    hoveredTrackIdx = -1;
    selectedTrackIdx = (selectedTrackIdx + dir + tracks.length) % tracks.length;
    playSfx('ui_move');
    updateTrackSelection({ scroll: true, triggerPreview: true, source: 'focus' });
  }

  function confirmTrack() {
    if (!tracks.length) return;
    if (window.TearHeroAudio) window.TearHeroAudio.stopPreview(150);
    playSfx('ui_confirm');
    setScreen('SELECT_DIFFICULTY');
  }

  // =========================================================================
  // TELA DE DIFICULDADE (SELECT_DIFFICULTY)
  // =========================================================================
  function renderDifficultyCards(chartForTrack) {
    const track = getActiveTrack();
    const isTrackMode = Boolean(track && !track.isFreeMode);

    dom['th-diff-grid'].innerHTML = DIFFICULTIES.map((d, idx) => {
      let metricText = `${d.bpm} BPM`;
      let descText = d.desc;

      if (isTrackMode && window.TearHeroTracks) {
        const prof = window.TearHeroTracks.DIFFICULTY_PROFILES[d.id] || d;
        descText = prof.desc || d.desc;
        if (chartForTrack) {
          const built = prepareChartResult(window.TearHeroTracks.buildDifficultyChart(chartForTrack, d.id));
          const sustTxt = built.stats.sustains > 0 ? ` • ${built.stats.sustains} longas` : '';
          metricText = `${built.stats.total} notas${sustTxt}`;
        } else {
          metricText = `${prof.densityLabel} • ${prof.speedLabel}`;
        }
      }

      return `
        <button type="button" class="th-diff-card${idx === selectedDiffIdx ? ' selected' : ''}" data-diff="${d.id}" data-idx="${idx}">
          <span class="th-diff-badge">${d.badge}</span>
          <span class="th-diff-name">${d.name}</span>
          <span class="th-diff-bpm">${escHtml(metricText)}</span>
          <span class="th-diff-desc">${escHtml(descText)}</span>
        </button>
      `;
    }).join('');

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
    const track = getActiveTrack();
    const diff = getActiveDiff();
    if (state === 'SELECT_DIFFICULTY') {
      dom['th-context-chip'].textContent = `${track.title} • ${diff.name}`;
    }
  }

  function renderDifficultyTrackSummary() {
    const track = getActiveTrack();
    if (!track) return;
    dom['th-diff-track-cover'].innerHTML = buildCoverMarkup(track, false);
    attachCoverErrorHandlers(dom['th-diff-track-cover']);
    dom['th-diff-track-title'].textContent = track.title;
    if (track.isFreeMode) {
      dom['th-diff-track-sub'].textContent = 'Modo Clássico • 64 fileiras • Groove sintetizado';
    } else {
      const dur = window.TearHeroTracks ? window.TearHeroTracks.formatDuration(track.durationSec) : '';
      dom['th-diff-track-sub'].textContent = `${track.artist} • ${track.bpm} BPM • ${dur}`;
    }
  }

  // =========================================================================
  // TELA DE TEMPLATES (SELECT_TEMPLATE)
  // =========================================================================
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

  function releaseAllCanvasPointers() {
    if (!activeCanvasPointers.size) return;
    const lanesToRelease = new Set(activeCanvasPointers.values());
    activeCanvasPointers.clear();
    lanesToRelease.forEach((laneIdx) => {
      const sensor = LANES[laneIdx] && LANES[laneIdx].id;
      if (sensor && window.loomHardwareInput) {
        window.loomHardwareInput.emit(sensor, 'release');
      } else if (run) {
        run.laneHeld[laneIdx] = false;
      }
    });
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

    // Seleção de música
    dom['th-track-list'].addEventListener('mouseleave', () => {
      if (state !== 'SELECT_TRACK') return;
      hoveredTrackIdx = -1;
      renderTrackSpotlight(getActiveTrack());
      if (window.TearHeroAudio) {
        window.TearHeroAudio.cancelHoverPreview();
      }
    });
    dom['th-track-back'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.stopPreview(150);
      playSfx('ui_move');
      navBack();
    });
    dom['th-track-confirm'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      confirmTrack();
    });

    // Seleção de dificuldade
    dom['th-diff-back'].addEventListener('click', () => {
      playSfx('ui_move');
      navBack();
    });
    dom['th-diff-start'].addEventListener('click', () => {
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      confirmDifficulty();
    });

    // Tear Power manual via clique na barra
    dom['th-power-btn'].addEventListener('click', () => {
      if (state === 'PLAYING') activateTearPower();
    });

    // Clique / toque direto na pista rítmica com rastreamento real de pointerId (suporta Sustain!)
    const hwCanvas = dom['th-highway-canvas'];
    hwCanvas.addEventListener('pointerdown', (e) => {
      if (state !== 'PLAYING') return;
      if (window.TearHeroAudio) window.TearHeroAudio.unlock();
      const rect = hwCanvas.getBoundingClientRect();
      const rx = (e.clientX - rect.left) / rect.width;
      const laneIdx = rx < 0.36 ? 0 : rx > 0.64 ? 2 : 1;
      const sensor = LANES[laneIdx].id;

      try { hwCanvas.setPointerCapture(e.pointerId); } catch (_) {}
      const alreadyHeldByCanvas = Array.from(activeCanvasPointers.values()).includes(laneIdx);
      activeCanvasPointers.set(e.pointerId, laneIdx);

      if (!alreadyHeldByCanvas) {
        if (window.loomHardwareInput) {
          window.loomHardwareInput.emit(sensor, 'press');
        } else {
          handleGameplaySensorPress(laneIdx, performance.now(), {});
        }
      }
    });

    const handleCanvasPointerEnd = (e) => {
      if (!activeCanvasPointers.has(e.pointerId)) return;
      const laneIdx = activeCanvasPointers.get(e.pointerId);
      activeCanvasPointers.delete(e.pointerId);
      try {
        if (hwCanvas.hasPointerCapture && hwCanvas.hasPointerCapture(e.pointerId)) {
          hwCanvas.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}

      const stillHeldByCanvas = Array.from(activeCanvasPointers.values()).includes(laneIdx);
      if (!stillHeldByCanvas) {
        const sensor = LANES[laneIdx].id;
        if (window.loomHardwareInput) {
          window.loomHardwareInput.emit(sensor, 'release');
        } else if (run) {
          run.laneHeld[laneIdx] = false;
          releaseSustain(laneIdx, getLiveSongTimeMs(performance.now()));
        }
      }
    };

    hwCanvas.addEventListener('pointerup', handleCanvasPointerEnd);
    hwCanvas.addEventListener('pointercancel', handleCanvasPointerEnd);

    // Pausa
    dom['th-resume-btn'].addEventListener('click', resumeRun);
    dom['th-restart-btn'].addEventListener('click', () => {
      playSfx('ui_confirm');
      startCountdown();
    });

    // Resultados
    dom['th-res-tracks'].addEventListener('click', () => {
      playSfx('ui_move');
      setScreen(firstScreen());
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
    const prevState = state;
    state = nextState;
    clearCountdownTimers();

    if (prevState === 'SELECT_TRACK' && nextState !== 'SELECT_TRACK') {
      hoveredTrackIdx = -1;
      if (window.TearHeroAudio) window.TearHeroAudio.stopPreview(150);
    }

    const showTemplate = state === 'SELECT_TEMPLATE';
    const showTrack = state === 'SELECT_TRACK';
    const showDiff = state === 'SELECT_DIFFICULTY';
    const showPlay = state === 'COUNTDOWN' || state === 'PLAYING' || state === 'PAUSED';
    const showPause = state === 'PAUSED';
    const showResults = state === 'RESULTS';

    dom['th-screen-template'].classList.toggle('active', showTemplate);
    dom['th-screen-track'].classList.toggle('active', showTrack);
    dom['th-screen-difficulty'].classList.toggle('active', showDiff);
    dom['th-screen-play'].classList.toggle('active', showPlay);
    dom['th-screen-pause'].classList.toggle('active', showPause);
    dom['th-screen-results'].classList.toggle('active', showResults);

    dom['th-pause-btn'].hidden = !(state === 'PLAYING' || state === 'PAUSED');
    dom['th-pause-btn'].textContent = state === 'PAUSED' ? '▶ Retomar' : '⏸ Pausar';

    if (showTemplate) {
      if (window.TearHeroAudio) {
        window.TearHeroAudio.stopGroove();
        window.TearHeroAudio.stopTrack();
      }
      renderTemplateCarousel();
      dom['th-context-chip'].textContent = 'Escolha a peça';
      updateHwGuide('Pedal Esq/Dir navegam • Batente confirma');
    } else if (showTrack) {
      if (window.TearHeroAudio) {
        window.TearHeroAudio.stopGroove();
        window.TearHeroAudio.stopTrack();
      }
      const tpl = getActiveTemplate();
      dom['th-track-tpl-name'].textContent = tpl ? tpl.name : 'Peça';
      dom['th-context-chip'].textContent = 'Escolha a música';
      updateHwGuide('Pedal Esq/Dir escolhem música • Batente confirma');

      ensureTracksLoaded().then(() => {
        if (state !== 'SELECT_TRACK') return;
        renderTrackList();
        const activeTrack = getActiveTrack();
        if (activeTrack && !activeTrack.isFreeMode && window.TearHeroAudio) {
          window.TearHeroAudio.schedulePreview(activeTrack, { source: 'focus' });
        }
      });
    } else if (showDiff) {
      if (window.TearHeroAudio) {
        window.TearHeroAudio.stopGroove();
        window.TearHeroAudio.stopTrack();
      }
      const tpl = getActiveTemplate();
      const track = getActiveTrack();
      dom['th-diff-tpl-name'].textContent = tpl ? tpl.name : 'Peça';
      renderDifficultyTrackSummary();
      renderDifficultyCards(null);
      updateDifficultySelection();
      updateHwGuide('Pedal Esq/Dir escolhem nível • Batente inicia');

      if (track && !track.isFreeMode && window.TearHeroTracks) {
        window.TearHeroTracks.loadChart(track).then((chart) => {
          if (state === 'SELECT_DIFFICULTY' && getActiveTrack().id === track.id) {
            renderDifficultyCards(chart);
            updateDifficultySelection();
          }
        }).catch(() => {});
      }
    } else if (state === 'PLAYING') {
      const track = getActiveTrack();
      const diff = getActiveDiff();
      if (track && !track.isFreeMode) {
        dom['th-context-chip'].textContent = `${track.title} • ${diff.name}`;
      } else {
        const tpl = getActiveTemplate();
        dom['th-context-chip'].textContent = `${tpl.name} • ${diff.name} (${diff.bpm} BPM)`;
      }
      updateHwGuide('TearHero: 1/A Esq • 2/S Batente • 3/D Dir');
    } else if (state === 'PAUSED') {
      dom['th-context-chip'].textContent = 'Pausado';
      updateHwGuide('Pausado — Batente continua • Pedal Esq reinicia');
    } else if (showResults) {
      dom['th-context-chip'].textContent = 'Peça Concluída!';
      updateHwGuide('Esq: Músicas • Batente: Jogar de novo • Dir: Nível');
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
    setScreen(hasTrackChoice() ? 'SELECT_TRACK' : 'SELECT_DIFFICULTY');
  }

  // Só mostra uma etapa quando há o que escolher: com uma peça só, pula a peça;
  // sem áudio de música disponível (só o Ritmo Livre), pula a música.
  function hasTemplateChoice() {
    const all = window.TearHeroTemplates ? window.TearHeroTemplates.getAll() : templates;
    return all.length > 1;
  }
  function hasTrackChoice() { return tracks.length > 1; }
  function firstScreen() {
    if (hasTemplateChoice()) return 'SELECT_TEMPLATE';
    if (hasTrackChoice()) return 'SELECT_TRACK';
    return 'SELECT_DIFFICULTY';
  }
  function navBack() {
    if (state === 'SELECT_DIFFICULTY' && hasTrackChoice()) { setScreen('SELECT_TRACK'); return; }
    if (hasTemplateChoice()) { setScreen('SELECT_TEMPLATE'); return; }
    close();
  }
  function syncNavLabels() {
    const tpl = hasTemplateChoice(), trk = hasTrackChoice();
    if (dom['th-track-back']) dom['th-track-back'].textContent = tpl ? '← Trocar peça' : '← Sair';
    if (dom['th-diff-back']) dom['th-diff-back'].textContent = trk ? '← Trocar música' : tpl ? '← Trocar peça' : '← Sair';
    const hint = document.getElementById('th-res-left-hint');
    if (hint) hint.textContent = trk ? 'Trocar Música' : tpl ? 'Trocar Peça' : 'Trocar Nível';
    if (dom['th-res-tracks']) {
      dom['th-res-tracks'].hidden = !(tpl || trk);
      dom['th-res-tracks'].textContent = trk ? '◀ Músicas' : '◀ Peças';
    }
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
  // CRIAÇÃO DA PARTIDA (MODO MÚSICA REAL & RITMO LIVRE)
  // =========================================================================
  function createRunState(trackData) {
    const tpl = getActiveTemplate();
    const track = getActiveTrack();
    const diff = getActiveDiff();
    const isFreeMode = Boolean(!track || track.isFreeMode || !trackData);

    weaver = window.TearHeroTemplates.createWeaveRenderer(tpl);
    if (window.loomHardware && window.loomHardware.setClothTextureCanvas) {
      clothHandle = window.loomHardware.setClothTextureCanvas(weaver.getCanvas());
      if (clothHandle) clothHandle.markClothDirty();
    }

    const beatMs = 60000 / (diff.bpm || 112);

    let initialNotes = [];
    let phraseStats = Object.create(null);
    let beatGrid = null;
    let effectiveEndMs = 0;
    let leadInSec = 0;
    let rowsPerChartNote = 1;
    let totalChartNotes = 0;

    if (!isFreeMode) {
      const built = prepareChartResult(window.TearHeroTracks.buildDifficultyChart(trackData.chart, diff.id));
      initialNotes = built.notes;
      phraseStats = built.phraseStats;
      totalChartNotes = Math.max(1, initialNotes.length);
      rowsPerChartNote = weaver.getTotalRows() / totalChartNotes;

      const rawDurMs = trackData.durationMs || ((track.durationSec || 180) * 1000);
      effectiveEndMs = (trackData.chart.endTimeMs && trackData.chart.endTimeMs > 0)
        ? Math.min(rawDurMs, trackData.chart.endTimeMs)
        : rawDurMs;
      leadInSec = Math.max(1.8, (diff.travelMs || 1450) / 1000);
      beatGrid = window.TearHeroTracks.buildBeatGrid(trackData.chart, effectiveEndMs);
    }

    run = {
      template: tpl,
      track,
      isFreeMode,
      chart: isFreeMode ? null : trackData.chart,
      trackBuffer: isFreeMode ? null : trackData.buffer,
      leadInSec,
      effectiveEndMs,
      usedEarlyEndTime: Boolean(!isFreeMode && trackData.chart.endTimeMs && trackData.chart.endTimeMs < (trackData.durationMs - 400)),
      endFadeTriggered: false,
      totalChartNotes,
      rowsPerChartNote,
      diff,
      beatMs,
      beatGrid,
      beatGridCursor: 0,
      songTime: isFreeMode ? 0 : (-leadInSec * 1000 - (trackData.chart.offsetMs || 0)),
      playClockOrigin: 0,
      playStartedPerfMs: 0,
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
      notes: initialNotes,
      activeSustains: [null, null, null],
      sustain3dPulseTimer: [0, 0, 0],
      nextNoteId: initialNotes.length + 1,
      nextPhraseId: 1,
      motifCounter: 0,
      genCursorMs: 1400,
      lastLaneTime: [-9999, -9999, -9999],
      lastAnyNoteTime: -9999,
      phraseStats,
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

    if (isFreeMode) {
      ensureNotesAhead(6500);
    }
    updateHUD();
    syncPreviewCanvas();
  }

  function ensureNotesAhead(targetMs) {
    if (!run || !run.isFreeMode) return;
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
        // a trilha segue o ciclo do tear: pedal esq → batente → pedal dir → batente
        let lane = LOOM_CYCLE[(run.cycleIdx || 0) % LOOM_CYCLE.length];

        const t = baseTime + beatOffset * beatMs;

        // Proteção contra o debounce físico do ESP32 e espaçamento mínimo entre notas: se não der tempo, pula a nota (a ordem não muda)
        const minAnyGap = Math.max(diff.minAnyLaneMs, MIN_NOTE_GAP_MS);
        if (t - run.lastLaneTime[lane] < diff.minSameLaneMs || t - run.lastAnyNoteTime < minAnyGap) {
          continue;
        }
        run.cycleIdx = (run.cycleIdx || 0) + 1;

        const inPhrase = isPowerBlock && phraseCount < 6;
        const duration = 0;
        const isSustain = Boolean(ENABLE_SUSTAIN_NOTES && duration > 0);
        run.notes.push({
          id: run.nextNoteId++,
          time: t,
          lane,
          duration,
          endTime: t + duration,
          isSustain,
          hit: false,
          missed: false,
          holding: false,
          holdCompleted: false,
          holdReleasedEarly: false,
          holdProgressMs: 0,
          sustainScoreCarry: 0,
          sustainSparkTimer: 0,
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
  async function startCountdown() {
    const session = ++countdownSessionId;
    clearCountdownTimers();
    releaseAllCanvasPointers();

    if (window.TearHeroAudio) {
      window.TearHeroAudio.stopPreview(100);
      window.TearHeroAudio.stopGroove();
      window.TearHeroAudio.stopTrack();
    }

    const track = getActiveTrack();
    const isRealTrack = Boolean(track && !track.isFreeMode);

    setScreen('COUNTDOWN');
    resizeHighwayCanvas();
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }

    const overlay = dom['th-countdown-overlay'];
    const numEl = dom['th-countdown-num'];
    const tipEl = dom['th-countdown-tip'];
    overlay.classList.add('show');

    let loadedTrackData = null;

    if (isRealTrack) {
      const cached = window.TearHeroAudio && window.TearHeroAudio.hasTrackBuffer && window.TearHeroAudio.hasTrackBuffer(track.id);
      if (!cached) {
        numEl.textContent = '♪';
        numEl.classList.remove('go');
        tipEl.innerHTML = `<span class="th-countdown-loading"><span class="th-spinner"></span>Decodificando ${escHtml(track.title)}…</span>`;
      }
      try {
        const [chart, audioRes] = await Promise.all([
          window.TearHeroTracks.loadChart(track),
          window.TearHeroAudio.loadTrackBuffer(track.id, track.audio)
        ]);
        if (session !== countdownSessionId || state !== 'COUNTDOWN') return;
        loadedTrackData = {
          chart,
          buffer: audioRes.buffer,
          durationMs: audioRes.durationMs
        };
      } catch (err) {
        console.error('[TEAR HERO LOAD TRACK]', err);
        if (session !== countdownSessionId || state !== 'COUNTDOWN') return;
        numEl.textContent = '!';
        numEl.classList.remove('go');
        tipEl.textContent = `Áudio "${track.title}" indisponível localmente. Voltando ao catálogo…`;
        const backTid = setTimeout(() => {
          if (session === countdownSessionId && state === 'COUNTDOWN') {
            overlay.classList.remove('show');
            setScreen('SELECT_TRACK');
          }
        }, 2100);
        countdownTimers.push(backTid);
        return;
      }
    }

    if (session !== countdownSessionId || state !== 'COUNTDOWN') return;

    createRunState(loadedTrackData);
    tipEl.textContent = isRealTrack
      ? `${track.title} — ${track.artist} • Prepare os pedais e o batente!`
      : 'Prepare os pedais e o batente!';

    const steps = ['3', '2', '1', 'TECER!'];
    const stepMs = 620;

    steps.forEach((label, idx) => {
      const tid = setTimeout(() => {
        if (session !== countdownSessionId || state !== 'COUNTDOWN') return;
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
      if (session !== countdownSessionId || state !== 'COUNTDOWN' || !run) return;
      overlay.classList.remove('show');
      setScreen('PLAYING');
      lastFrameTs = performance.now();
      run.playStartedPerfMs = lastFrameTs;

      if (run.isFreeMode) {
        run.playClockOrigin = lastFrameTs - run.songTime;
        if (window.TearHeroAudio) {
          window.TearHeroAudio.startGroove(run.diff.bpm);
        }
      } else if (window.TearHeroAudio && run.trackBuffer) {
        window.TearHeroAudio.startTrack(run.trackBuffer, {
          leadInSec: run.leadInSec,
          offsetMs: (run.chart && run.chart.offsetMs) || 0,
          endTimeMs: run.effectiveEndMs
        });
      }
    }, steps.length * stepMs);
    countdownTimers.push(startTid);

    ensureLoopRunning();
  }

  function pauseRun() {
    if (state !== 'PLAYING') return;
    releaseAllCanvasPointers();
    if (run) {
      if (run.isFreeMode) {
        run.pausedAt = performance.now();
        run.songTime = Math.max(run.songTime, run.pausedAt - run.playClockOrigin);
        if (window.TearHeroAudio) window.TearHeroAudio.stopGroove();
      } else {
        if (window.TearHeroAudio) {
          window.TearHeroAudio.pauseTrack();
          run.songTime = window.TearHeroAudio.getTrackTimeMs(true);
        }
      }
    }
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }
    setScreen('PAUSED');
  }

  function resumeRun() {
    if (state !== 'PAUSED' || !run) return;
    playSfx('ui_confirm');
    const now = performance.now();

    if (run.isFreeMode) {
      if (run.pausedAt > 0) {
        run.playClockOrigin += (now - run.pausedAt);
        run.pausedAt = 0;
      }
      if (window.TearHeroAudio) {
        window.TearHeroAudio.startGroove(run.diff.bpm);
        window.TearHeroAudio.setPowerMode(run.powerActive);
      }
    } else if (window.TearHeroAudio) {
      window.TearHeroAudio.resumeTrack();
      window.TearHeroAudio.setPowerMode(run.powerActive);
    }

    // Sincroniza estado de sustains caso o jogador tenha soltado o pedal durante a pausa
    const liveSongTime = getLiveSongTimeMs(now);
    for (let l = 0; l < 3; l++) {
      if (run.activeSustains[l] && !run.laneHeld[l]) {
        releaseSustain(l, liveSongTime);
      }
    }

    setScreen('PLAYING');
    lastFrameTs = now;
    if (run.powerActive && window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(true);
    }
    ensureLoopRunning();
  }

  function finishRun() {
    if (!run) return;
    releaseAllCanvasPointers();
    run.powerActive = false;

    if (window.TearHeroAudio) {
      window.TearHeroAudio.stopGroove();
      if (!run.isFreeMode) {
        if (run.usedEarlyEndTime) {
          window.TearHeroAudio.fadeOutTrack(600);
        } else {
          window.TearHeroAudio.stopTrack();
        }
      }
      window.TearHeroAudio.play('victory');
    }
    if (window.loomHardware && window.loomHardware.setHeroGlow) {
      window.loomHardware.setHeroGlow(false);
    }

    const totalAttempts = run.perfects + run.goods + run.misses;
    const accuracy = totalAttempts > 0 ? Math.round(((run.perfects + run.goods) / totalAttempts) * 100) : 100;
    const rank = computeRank(accuracy);

    dom['th-res-title'].textContent = run.template.name;
    dom['th-res-sub'].textContent = run.isFreeMode
      ? `Nível ${run.diff.name} (${run.diff.bpm} BPM)`
      : `Nível ${run.diff.name} • ${run.track.bpm} BPM`;

    // Miniatura da capa + metadados da música na tela de Resultados
    if (dom['th-res-track-cover']) {
      dom['th-res-track-cover'].innerHTML = buildCoverMarkup(run.track, false);
      attachCoverErrorHandlers(dom['th-res-track-cover']);
    }
    if (dom['th-res-track-title']) {
      dom['th-res-track-title'].textContent = run.track ? run.track.title : 'Ritmo Livre';
    }
    if (dom['th-res-track-artist']) {
      dom['th-res-track-artist'].textContent = run.isFreeMode
        ? 'Modo Clássico • 64 fileiras'
        : `${run.track.artist}${run.track.year ? ' • ' + run.track.year : ''}`;
    }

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

    if (dom['th-rank-save']) {
      dom['th-rank-save'].innerHTML = '';
    }

    spawnConfetti();
    setScreen('RESULTS');
    ensureLoopRunning();

    // Persistência de recorde: Ritmo Livre -> Ranking global Supabase; Música Real -> Recorde local por música
    if (run.isFreeMode) {
      try {
        window.dispatchEvent(new CustomEvent('tearhero:fim', {
          detail: {
            dificuldade: run.diff.id,
            nivel: run.diff.name,
            peca: run.template.name,
            pontos: run.score,
            perfeitos: run.perfects,
            bons: run.goods,
            erros: run.misses,
            comboMax: run.maxCombo,
            powers: run.powersUsed,
            precisao: accuracy,
            nota: rank,
            duracao: Math.max(5, Math.round((run.songTime || 0) / 1000))
          }
        }));
      } catch (err) {
        console.error('[TEAR HERO FIM]', err);
      }
    } else {
      const rec = window.TearHeroTracks
        ? window.TearHeroTracks.saveTrackRecord(run.track.id, run.diff.id, {
            score: run.score,
            accuracy,
            rank,
            maxCombo: run.maxCombo
          })
        : { isNewBest: false, best: null };

      if (dom['th-rank-save'] && rec.best) {
        dom['th-rank-save'].innerHTML = rec.isNewBest
          ? `<span>🏆 <b>Novo recorde nesta música</b> (${escHtml(run.diff.name)})! Salvo neste navegador.</span>`
          : `<span>Melhor nesta música (${escHtml(run.diff.name)}): <b>${formatNumber(rec.best.score)} pts</b> • Rank ${escHtml(rec.best.rank)}</span>`;
      }
      try {
        window.dispatchEvent(new CustomEvent('tearhero:track-fim', {
          detail: {
            trackId: run.track.id,
            title: run.track.title,
            artist: run.track.artist,
            dificuldade: run.diff.id,
            nivel: run.diff.name,
            peca: run.template.name,
            pontos: run.score,
            perfeitos: run.perfects,
            bons: run.goods,
            erros: run.misses,
            comboMax: run.maxCombo,
            powers: run.powersUsed,
            precisao: accuracy,
            nota: rank,
            duracao: Math.max(5, Math.round((run.effectiveEndMs || 0) / 1000))
          }
        }));
      } catch (_) {}
    }
  }

  function downloadFinishedPiece() {
    const canvas = dom['th-finished-canvas'];
    if (!canvas || !run) return;
    try {
      const link = document.createElement('a');
      const trackSlug = run.track && !run.isFreeMode ? `-${run.track.id}` : '';
      link.download = `tear-hero-${run.template.id || 'peca'}${trackSlug}.png`;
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
  // PONTUAÇÃO, TEAR POWER, SUSTAINS & ACERTO / ERRO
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

  function completeSustain(note, laneIdx) {
    if (!run || !note || !note.holding) return;
    const remMs = Math.max(0, note.duration - note.holdProgressMs);
    if (remMs > 0) {
      const bonus = (remMs / 1000) * SUSTAIN_PTS_PER_SEC * getEffectiveMultiplier();
      note.sustainScoreCarry += bonus;
      const whole = Math.floor(note.sustainScoreCarry);
      if (whole > 0) {
        run.score += whole;
        note.sustainScoreCarry -= whole;
      }
      note.holdProgressMs = note.duration;
    }

    note.holding = false;
    note.holdCompleted = true;
    if (run.activeSustains[laneIdx] === note) {
      run.activeSustains[laneIdx] = null;
    }

    // Burst final de partículas ao completar a nota longa
    const m = getHighwayMetrics();
    const pos = projectLanePoint(laneIdx, 1, m);
    const lane = LANES[laneIdx];
    run.shockwaves.push({
      x: pos.x,
      y: pos.y,
      r: 16,
      maxR: 54,
      alpha: 0.9,
      color: run.powerActive ? '#fde047' : lane.glow
    });
    for (let i = 0; i < 14; i++) {
      const ang = -Math.PI * (0.1 + Math.random() * 0.8);
      const spd = 85 + Math.random() * 185;
      run.particles.push({
        x: pos.x + (Math.random() - 0.5) * 16,
        y: pos.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 2.4 + Math.random() * 3.0,
        life: 0.38 + Math.random() * 0.28,
        maxLife: 0.66,
        color: run.powerActive ? '#fde047' : (i % 2 === 0 ? '#ffffff' : lane.glow)
      });
    }
    updateHUD();
  }

  /**
   * Soltura da trilha durante sustain — Estilo Guitar Hero:
   * - Dentro da tolerância final (150ms): completa a nota longa com burst!
   * - Antes do fim: encerra os pontos extras da cauda SEM quebrar combo nem contar miss.
   */
  function releaseSustain(laneIdx, liveSongTime) {
    if (!run) return;
    const note = run.activeSustains[laneIdx];
    if (!note || !note.holding) return;

    if (liveSongTime >= note.endTime - SUSTAIN_END_TOLERANCE_MS) {
      completeSustain(note, laneIdx);
      return;
    }

    note.holding = false;
    note.holdReleasedEarly = true;
    run.activeSustains[laneIdx] = null;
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

    // Inicia estado de Sustain se for nota longa (>= 260ms)
    if (ENABLE_SUSTAIN_NOTES && note.isSustain) {
      if (run.activeSustains[note.lane]) {
        releaseSustain(note.lane, note.time);
      }
      note.holding = true;
      note.holdProgressMs = 0;
      note.sustainScoreCarry = 0;
      note.sustainSparkTimer = 0;
      run.activeSustains[note.lane] = note;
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

    // SFX estilo Guitar Hero:
    // - Ritmo Livre: toca sons tonais de marimba + brilho perfeito
    // - Músicas Reais: mantém guitarra limpa (sem som tonal no acerto), preservando combo_up/power/miss
    if (run.isFreeMode) {
      playSfx(lane.hitSound, { power: run.powerActive });
      if (quality === 'perfect') {
        playSfx('hit_perfect');
      }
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
      if (run.isFreeMode) {
        const res = weaver.weaveNextRow({ quality });
        completed = res.completed;
      } else {
        weaver.weaveNextRow({
          quality,
          rowDelta: run.rowsPerChartNote,
          allowComplete: false
        });
      }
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
    if (!run.isFreeMode && window.TearHeroAudio && window.TearHeroAudio.duckTrack) {
      window.TearHeroAudio.duckTrack();
    }
    spawnCallout('ERROU', '#ff7675', 0.96);

    if (weaver) {
      if (!run.isFreeMode && noteObj && typeof weaver.advanceWithMiss === 'function') {
        // Em músicas reais, notas perdidas avançam a trama com marca artesanal sutil sem travar a peça
        weaver.advanceWithMiss(run.rowsPerChartNote);
      } else {
        weaver.registerMiss();
      }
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

    // Busca nota mais próxima usando a mesma fonte de relógio da Web Audio API
    const liveSongTime = getLiveSongTimeMs(now);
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
      if (n.time > liveSongTime + goodWin + 120) break;
    }

    const elapsedSinceStart = run.playStartedPerfMs ? (now - run.playStartedPerfMs) : liveSongTime;

    if (bestNote) {
      strayMissBackup = null;
      const quality = bestErr <= perfWin ? 'perfect' : 'good';
      registerHit(bestNote, quality);
    } else if (elapsedSinceStart > START_GRACE_MS) {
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
      if (run) {
        run.laneHeld[laneIdx] = false;
        if (state === 'PLAYING' && run.activeSustains[laneIdx]) {
          releaseSustain(laneIdx, getLiveSongTimeMs(evt.timestamp || performance.now()));
        }
      }
      return;
    }

    if (evt.action !== 'press') return;

    switch (state) {
      case 'SELECT_TEMPLATE':
        if (evt.sensor === 'pedal_esq') stepTemplate(-1);
        else if (evt.sensor === 'pedal_dir') stepTemplate(1);
        else if (evt.sensor === 'batente') confirmTemplate();
        break;
      case 'SELECT_TRACK':
        if (evt.sensor === 'pedal_esq') stepTrack(-1);
        else if (evt.sensor === 'pedal_dir') stepTrack(1);
        else if (evt.sensor === 'batente') confirmTrack();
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
        if (evt.sensor === 'pedal_esq') { playSfx('ui_move'); setScreen(firstScreen()); }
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
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest && e.target.closest('button, a')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      if (state === 'PLAYING') pauseRun();
      else if (state === 'PAUSED') resumeRun();
      else if (state === 'SELECT_DIFFICULTY' || state === 'SELECT_TRACK') { playSfx('ui_move'); navBack(); }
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

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      if (state === 'SELECT_TEMPLATE' && e.key === 'ArrowLeft') { e.preventDefault(); stepTemplate(-1); }
      else if (state === 'SELECT_TRACK') { e.preventDefault(); stepTrack(-1); }
      else if (state === 'SELECT_DIFFICULTY' && e.key === 'ArrowLeft') { e.preventDefault(); stepDifficulty(-1); }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      if (state === 'SELECT_TEMPLATE' && e.key === 'ArrowRight') { e.preventDefault(); stepTemplate(1); }
      else if (state === 'SELECT_TRACK') { e.preventDefault(); stepTrack(1); }
      else if (state === 'SELECT_DIFFICULTY' && e.key === 'ArrowRight') { e.preventDefault(); stepDifficulty(1); }
    } else if (e.key === 'Enter') {
      if (state === 'SELECT_TEMPLATE') { e.preventDefault(); confirmTemplate(); }
      else if (state === 'SELECT_TRACK') { e.preventDefault(); confirmTrack(); }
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

    if (progress > 0 && progress < 1) {
      const fy = Math.round(progress * pCanvas.height);
      ctx.save();
      ctx.fillStyle = run.powerActive ? 'rgba(253, 224, 71, 0.92)' : 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(0, fy - 1, pCanvas.width, 2.5);
      ctx.restore();
    }

    dom['th-preview-title'].textContent = run.isFreeMode ? run.template.name : run.track.title;
    dom['th-preview-pct'].textContent = `${pct}%`;
    dom['th-progress-fill'].style.width = `${pct}%`;

    if (run.isFreeMode) {
      dom['th-preview-rows'].textContent = `${weaver.getRowsWoven()} / ${weaver.getTotalRows()} fileiras`;
    } else {
      const fmt = window.TearHeroTracks ? window.TearHeroTracks.formatTimeMs : (ms) => `${Math.max(0, Math.floor(ms / 1000))}s`;
      dom['th-preview-rows'].textContent = `${fmt(Math.max(0, run.songTime))} / ${fmt(run.effectiveEndMs)}`;
    }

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

    run.shockwaves.push({
      x: pos.x,
      y: pos.y,
      r: 18,
      maxR: quality === 'perfect' ? 66 : 48,
      alpha: 0.95,
      color: run.powerActive ? '#fde047' : lane.glow
    });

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

  function spawnSustainSparks(laneIdx) {
    if (!run) return;
    const m = getHighwayMetrics();
    const pos = projectLanePoint(laneIdx, 1, m);
    const lane = LANES[laneIdx];
    const rainbow = ['#fde047', '#f59e0b', '#ec4899', '#38bdf8'];
    for (let i = 0; i < 2; i++) {
      const ang = -Math.PI * (0.18 + Math.random() * 0.64);
      const spd = 75 + Math.random() * 145;
      run.particles.push({
        x: pos.x + (Math.random() - 0.5) * 18,
        y: pos.y - 2,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        size: 1.8 + Math.random() * 2.6,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
        color: run.powerActive ? rainbow[(i + Math.floor(Math.random() * 4)) % 4] : (i === 0 ? '#ffffff' : lane.glow)
      });
    }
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

  /**
   * Renderiza a fita luminosa em perspectiva de uma nota longa (Sustain).
   */
  function drawSustainRibbon(ctx, note, m, travel, now) {
    const lane = LANES[note.lane];
    const tStart = note.holding
      ? Math.max(note.time, run.songTime)
      : (note.holdReleasedEarly ? Math.max(note.time, run.songTime) : Math.max(note.time, run.songTime - 90));
    const tEnd = Math.min(note.endTime, run.songTime + travel);
    if (tEnd <= tStart + 5) return;

    const uStart = clamp(1 - (tStart - run.songTime) / travel, 0, 1.03);
    const uEnd = clamp(1 - (tEnd - run.songTime) / travel, 0, 1.03);
    if (uStart <= uEnd + 0.002) return;

    const pStart = projectLanePoint(note.lane, uStart, m);
    const pEnd = projectLanePoint(note.lane, uEnd, m);

    const isInactive = note.holdReleasedEarly || note.missed;
    const isHolding = note.holding;
    const isPowerNote = Boolean(note.phraseId);

    const pulse = isHolding ? (0.5 + 0.5 * Math.sin(now * 0.022)) : 0;
    const widthRatio = isHolding ? (0.165 + pulse * 0.025) : 0.135;
    const halfBot = Math.max(4, pStart.laneW * widthRatio);
    const halfTop = Math.max(2.5, pEnd.laneW * widthRatio);

    ctx.save();

    // Halo externo quando o sustain está sendo segurado ativamente
    if (isHolding) {
      const glowBot = halfBot * 1.65;
      const glowTop = halfTop * 1.65;
      ctx.fillStyle = run.powerActive
        ? `rgba(253, 224, 71, ${(0.24 + pulse * 0.16).toFixed(2)})`
        : lane.glow + Math.round((0.24 + pulse * 0.16) * 255).toString(16).padStart(2, '0');
      ctx.beginPath();
      ctx.moveTo(pEnd.x - glowTop, pEnd.y);
      ctx.lineTo(pEnd.x + glowTop, pEnd.y);
      ctx.lineTo(pStart.x + glowBot, pStart.y);
      ctx.lineTo(pStart.x - glowBot, pStart.y);
      ctx.closePath();
      ctx.fill();
    }

    // Corpo principal do trapézio em perspectiva
    const grad = ctx.createLinearGradient(0, pEnd.y, 0, pStart.y);
    if (isInactive) {
      grad.addColorStop(0, 'rgba(148, 163, 184, 0.18)');
      grad.addColorStop(1, 'rgba(100, 116, 139, 0.36)');
    } else if (run.powerActive) {
      grad.addColorStop(0, 'rgba(236, 72, 153, 0.78)');
      grad.addColorStop(0.55, 'rgba(245, 158, 11, 0.90)');
      grad.addColorStop(1, 'rgba(253, 224, 71, 0.98)');
    } else if (isPowerNote) {
      grad.addColorStop(0, 'rgba(245, 158, 11, 0.58)');
      grad.addColorStop(0.6, lane.glow + 'dd');
      grad.addColorStop(1, '#fde047');
    } else {
      grad.addColorStop(0, lane.color + 'aa');
      grad.addColorStop(0.6, lane.glow + 'dc');
      grad.addColorStop(1, isHolding ? '#ffffff' : lane.color + 'f0');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(pEnd.x - halfTop, pEnd.y);
    ctx.lineTo(pEnd.x + halfTop, pEnd.y);
    ctx.lineTo(pStart.x + halfBot, pStart.y);
    ctx.lineTo(pStart.x - halfBot, pStart.y);
    ctx.closePath();
    ctx.fill();

    // Tampa arredondada no topo da cauda (quando o fim real está visível na pista)
    if (note.endTime <= run.songTime + travel) {
      ctx.beginPath();
      ctx.ellipse(pEnd.x, pEnd.y, halfTop, Math.max(2, halfTop * 0.52), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Núcleo brilhante central
    const coreBot = halfBot * (isHolding ? 0.52 : 0.34);
    const coreTop = halfTop * (isHolding ? 0.52 : 0.34);
    ctx.fillStyle = isInactive
      ? 'rgba(226, 232, 240, 0.20)'
      : (isHolding ? 'rgba(255, 255, 255, 0.94)' : 'rgba(255, 255, 255, 0.56)');
    ctx.beginPath();
    ctx.moveTo(pEnd.x - coreTop, pEnd.y);
    ctx.lineTo(pEnd.x + coreTop, pEnd.y);
    ctx.lineTo(pStart.x + coreBot, pStart.y);
    ctx.lineTo(pStart.x - coreBot, pStart.y);
    ctx.closePath();
    ctx.fill();

    // Borda luminosa da fita
    ctx.strokeStyle = isInactive
      ? 'rgba(148, 163, 184, 0.26)'
      : (isHolding ? '#ffffff' : (isPowerNote || run.powerActive ? '#fde047' : lane.glow));
    ctx.lineWidth = isHolding ? 2.0 : 1.2;
    ctx.beginPath();
    ctx.moveTo(pEnd.x - halfTop, pEnd.y);
    ctx.lineTo(pStart.x - halfBot, pStart.y);
    ctx.moveTo(pEnd.x + halfTop, pEnd.y);
    ctx.lineTo(pStart.x + halfBot, pStart.y);
    ctx.stroke();

    ctx.restore();
  }

  function renderHighway(dt, now) {
    const canvas = dom['th-highway-canvas'];
    if (!canvas || !run) return;
    const ctx = canvas.getContext('2d');
    const m = getHighwayMetrics();
    const cx = hwWidth * 0.5;
    const travel = run.diff.travelMs;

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

    // 2. Brilho vertical sutil na coluna de cada trilha ao pressionar ou segurar sustain
    for (let i = 0; i < 3; i++) {
      const holdingSustain = Boolean(run.activeSustains[i] && run.activeSustains[i].holding);
      const glow = Math.max(run.lanePressGlow[i], holdingSustain ? 0.72 : (run.laneHeld[i] ? 0.35 : 0));
      if (glow > 0.01) {
        const t0 = tl + (m.topW / 3) * i;
        const t1 = tl + (m.topW / 3) * (i + 1);
        const b0 = bl + (m.botW / 3) * i;
        const b1 = bl + (m.botW / 3) * (i + 1);
        const lg = ctx.createLinearGradient(0, m.topY, 0, m.hitY);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, LANES[i].color + Math.round(glow * 78).toString(16).padStart(2, '0'));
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

    // 3. Linhas horizontais de batida (Beat Grid — suporta tempoChanges em músicas reais)
    if (!run.isFreeMode && run.beatGrid && run.beatGrid.length) {
      const grid = run.beatGrid;
      while (run.beatGridCursor > 0 && grid[run.beatGridCursor].timeMs > run.songTime - 120) {
        run.beatGridCursor--;
      }
      while (run.beatGridCursor < grid.length && grid[run.beatGridCursor].timeMs < run.songTime - 120) {
        run.beatGridCursor++;
      }
      for (let g = run.beatGridCursor; g < grid.length; g++) {
        const bt = grid[g].timeMs;
        if (bt > run.songTime + travel) break;
        const u = 1 - (bt - run.songTime) / travel;
        if (u < 0 || u > 1.08) continue;
        const p = Math.pow(u, 1.62);
        const y = m.topY + (m.hitY - m.topY) * p;
        const wAtY = m.topW + (m.hitW - m.topW) * p;
        const isBar = grid[g].isBar;
        ctx.strokeStyle = run.powerActive
          ? (isBar ? 'rgba(253, 224, 71, 0.34)' : 'rgba(236, 72, 153, 0.16)')
          : (isBar ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)');
        ctx.lineWidth = isBar ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(cx - wAtY * 0.5, y);
        ctx.lineTo(cx + wAtY * 0.5, y);
        ctx.stroke();
      }
    } else {
      const beatMs = run.beatMs;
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
      const holdingSustain = Boolean(run.activeSustains[i] && run.activeSustains[i].holding);

      ctx.save();

      if (baseMult >= 3 || run.powerActive || holdingSustain) {
        const auraR = r + 7 + Math.sin(now * 0.014 + i) * 3.5;
        const ag = ctx.createRadialGradient(rx, ry, r * 0.35, rx, ry, auraR + 12);
        ag.addColorStop(0, run.powerActive ? 'rgba(253, 224, 71, 0.48)' : lane.glow + (holdingSustain ? '88' : '55'));
        ag.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.arc(rx, ry, auraR + 12, 0, Math.PI * 2);
        ctx.fill();
      }

      const pressedScale = run.laneHeld[i] ? 0.92 : (1 + run.lanePressGlow[i] * 0.14);
      ctx.translate(rx, ry);
      ctx.scale(pressedScale, pressedScale * 0.72);

      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = (run.lanePressGlow[i] > 0.25 || holdingSustain) ? lane.color + 'cc' : 'rgba(14, 20, 28, 0.82)';
      ctx.fill();

      ctx.lineWidth = holdingSustain ? 4.0 : 3.2;
      if (run.laneErrorFlash[i] > 0.1) {
        ctx.strokeStyle = '#ff6b6b';
      } else if (run.powerActive) {
        ctx.strokeStyle = '#fde047';
      } else {
        ctx.strokeStyle = (run.lanePressGlow[i] > 0.2 || holdingSustain) ? '#ffffff' : lane.color;
      }
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(r * 0.9)}px "Archivo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lane.icon, 0, 1);

      ctx.restore();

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

    // 8.5. Caudas de Notas Longas (Sustains) desenhadas antes das cabeças das notas
    for (let i = 0; i < run.notes.length; i++) {
      const note = run.notes[i];
      if (!note.isSustain || note.holdCompleted) continue;
      if (note.time > run.songTime + travel) break;
      if (note.endTime < run.songTime - 140) continue;
      drawSustainRibbon(ctx, note, m, travel, now);
    }

    // 9. Cabeças das Notas Rítmicas descendo na pista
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
      ctx.scale(1, 0.72);

      if (isPowerNote && !note.missed) {
        const starGlow = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.65);
        starGlow.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
        starGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = starGlow;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.arc(0, 4.5, r, 0, Math.PI * 2);
      ctx.fill();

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

      ctx.lineWidth = isPowerNote ? 3.2 : (note.isSustain ? 2.8 : 2.2);
      ctx.strokeStyle = isPowerNote ? '#fde047' : '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#0e1319';
      ctx.font = `800 ${Math.max(10, Math.round(r * 0.92))}px "Archivo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isPowerNote ? '★' : lane.icon, 0, 1);

      ctx.restore();
    }

    // 10. Shockwaves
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

    // 11. Partículas luminosas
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

    // 12. Partículas contínuas sutis durante Overdrive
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

    // 13. Callouts flutuantes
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
      if (run.isFreeMode) {
        run.songTime = Math.max(prevSong, now - run.playClockOrigin);
      } else {
        const audioSongMs = window.TearHeroAudio ? window.TearHeroAudio.getTrackTimeMs(true) : (prevSong + dt * 1000);
        run.songTime = Math.max(prevSong, audioSongMs);
      }
      const songDt = Math.max(0, (run.songTime - prevSong) / 1000);

      if (run.isFreeMode) {
        ensureNotesAhead(run.songTime + 5200);
      }

      // Atualização de sustains ativos (pontuação contínua, faíscas, Tear Power e brilho 3D)
      let hudDirty = false;
      for (let l = 0; l < 3; l++) {
        const sNote = run.activeSustains[l];
        if (!sNote || !sNote.holding) continue;

        if (!run.laneHeld[l]) {
          releaseSustain(l, run.songTime);
          continue;
        }

        if (run.songTime >= sNote.endTime - SUSTAIN_END_TOLERANCE_MS) {
          completeSustain(sNote, l);
          continue;
        }

        const clampedNow = Math.min(sNote.endTime, Math.max(sNote.time, run.songTime));
        const nextProgress = Math.max(sNote.holdProgressMs, clampedNow - sNote.time);
        const deltaMs = nextProgress - sNote.holdProgressMs;
        sNote.holdProgressMs = nextProgress;

        if (deltaMs > 0) {
          const deltaSec = deltaMs / 1000;
          sNote.sustainScoreCarry += deltaSec * SUSTAIN_PTS_PER_SEC * getEffectiveMultiplier();
          const wholePts = Math.floor(sNote.sustainScoreCarry);
          if (wholePts > 0) {
            run.score += wholePts;
            sNote.sustainScoreCarry -= wholePts;
            hudDirty = true;
          }
          if (!run.powerActive) {
            run.tearPower = Math.min(100, run.tearPower + deltaSec * SUSTAIN_POWER_PER_SEC);
            hudDirty = true;
          }
        }

        run.lanePressGlow[l] = Math.max(run.lanePressGlow[l], 0.85);
        sNote.sustainSparkTimer += dt;
        if (sNote.sustainSparkTimer >= 0.048) {
          sNote.sustainSparkTimer = 0;
          spawnSustainSparks(l);
        }

        // Mantém glow ativo no pedal correspondente do tear 3D
        run.sustain3dPulseTimer[l] += dt;
        if (run.sustain3dPulseTimer[l] >= 0.19 && window.loomHardware) {
          run.sustain3dPulseTimer[l] = 0;
          const laneCol = LANES[l].color;
          const inten = run.powerActive ? 1.25 : 0.9;
          if (l === 0 && window.loomHardware.flashPedal) window.loomHardware.flashPedal(0, laneCol, inten);
          else if (l === 2 && window.loomHardware.flashPedal) window.loomHardware.flashPedal(1, laneCol, inten);
          else if (l === 1 && window.loomHardware.flashBeater) window.loomHardware.flashBeater(laneCol, inten);
        }
      }

      if (hudDirty) {
        if (autoPower && !run.powerActive && run.tearPower >= 100) {
          activateTearPower();
        } else {
          dom['th-score-val'].textContent = formatNumber(run.score);
          const pPct = Math.round(run.tearPower);
          dom['th-power-pct'].textContent = `${pPct}%`;
          dom['th-power-fill'].style.width = `${run.tearPower.toFixed(1)}%`;
          dom['th-power-btn'].classList.toggle('ready', !run.powerActive && run.tearPower >= 50);
          if (!run.powerActive && run.tearPower >= 50) {
            dom['th-power-cta'].textContent = 'PRONTO! Pise os 2 pedais ou Espaço';
          }
        }
      }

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

      // Atualiza cronômetro no rodapé do preview em músicas reais
      if (!run.isFreeMode && window.TearHeroTracks && dom['th-preview-rows']) {
        dom['th-preview-rows'].textContent =
          `${window.TearHeroTracks.formatTimeMs(Math.max(0, run.songTime))} / ${window.TearHeroTracks.formatTimeMs(run.effectiveEndMs)}`;
      }

      // Limpeza segura de notas antigas (preservando sustains ativos até endTime!)
      if (run.notes.length > 140) {
        let cut = 0;
        while (
          cut < run.notes.length &&
          !run.notes[cut].holding &&
          (run.notes[cut].hit || run.notes[cut].missed) &&
          (run.songTime - (run.notes[cut].endTime || run.notes[cut].time) > 900)
        ) {
          cut++;
        }
        if (cut > 20) run.notes.splice(0, cut);
      }

      // Monitora fim natural da música ou endTimeMs (com fade-out suave de 600ms)
      if (!run.isFreeMode && run.effectiveEndMs > 0) {
        if (run.usedEarlyEndTime && !run.endFadeTriggered && run.songTime >= run.effectiveEndMs - 600) {
          run.endFadeTriggered = true;
          if (window.TearHeroAudio) window.TearHeroAudio.fadeOutTrack(600);
        }
        if (run.songTime >= run.effectiveEndMs) {
          // Finaliza qualquer sustain pendente e completa a peça em 100%
          for (let l = 0; l < 3; l++) {
            if (run.activeSustains[l]) completeSustain(run.activeSustains[l], l);
          }
          if (weaver && typeof weaver.completeRemaining === 'function') {
            weaver.completeRemaining();
            if (clothHandle) clothHandle.markClothDirty();
            syncPreviewCanvas();
          }
          finishRun();
          return;
        }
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

    // Pré-carrega manifest.json silenciosamente em paralelo enquanto escolhe a peça
    ensureTracksLoaded().catch(() => {});

    if (document.body.classList.contains('panel-open')) {
      const panelClose = document.getElementById('panel-close');
      if (panelClose) panelClose.click();
    }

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

    if (window.loomHardwareInput && window.loomHardwareInput.setInterceptor) {
      window.loomHardwareInput.setInterceptor(onHardwareSensorEvent);
    }

    document.body.classList.add('hero-on');
    root.classList.add('open');
    if (heroBtn) heroBtn.setAttribute('aria-pressed', 'true');

    syncAutoPowerUI();
    syncMuteUI();
    playSfx('ui_confirm');
    templates = window.TearHeroTemplates ? window.TearHeroTemplates.getAll() : [];
    const go = () => {
      if (state !== 'OPENING') return;
      selectedTrackIdx = clamp(selectedTrackIdx, 0, Math.max(0, tracks.length - 1));
      syncNavLabels();
      setScreen(firstScreen());
    };
    state = 'OPENING';
    ensureTracksLoaded().then(go, go);
  }

  function close() {
    if (state === 'IDLE') return;
    countdownSessionId++;
    clearCountdownTimers();
    releaseAllCanvasPointers();
    stopLoop();
    confettiPieces = [];
    strayMissBackup = null;
    hoveredTrackIdx = -1;

    if (window.TearHeroAudio) {
      window.TearHeroAudio.stopPreview(100);
      window.TearHeroAudio.stopGroove();
      window.TearHeroAudio.stopTrack();
    }

    if (window.loomHardwareInput && window.loomHardwareInput.setInterceptor) {
      window.loomHardwareInput.setInterceptor(null);
    }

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
    window.dispatchEvent(new CustomEvent('tearhero:fechou'));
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
    preload: () => ensureTracksLoaded().catch(() => []),
    toggle,
    isOpen: () => state !== 'IDLE',
    getState: () => state,
    getActiveTrack,
    getRunInfo: () => run ? {
      state,
      isFreeMode: run.isFreeMode,
      trackId: run.track ? run.track.id : null,
      songTime: state === 'PLAYING' ? getLiveSongTimeMs(performance.now()) : run.songTime,
      effectiveEndMs: run.effectiveEndMs,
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
      activeSustains: run.activeSustains.map((n) => n ? { id: n.id, lane: n.lane, endTime: n.endTime } : null),
      upcoming: run.notes.filter((n) => !n.hit && !n.missed).slice(0, 6).map((n) => ({
        id: n.id, time: n.time, lane: n.lane, duration: n.duration, isSustain: n.isSustain, phraseId: n.phraseId
      }))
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
