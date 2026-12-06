/**
 * TEAR HERO – Motor de Áudio Híbrido & Relógio Sincronizado Web Audio API
 *
 * 1. SFX & Groove Clássico (Modo Ritmo Livre): arquivos locais em assets/audio/
 *    ou síntese em tempo real via Web Audio API (< 10ms latência).
 * 2. Playback de Músicas Reais: decodificação sob demanda com cache LRU (máx. 2 buffers),
 *    relógio único baseado em AudioContext.currentTime (com lead-in negativo, offsetMs,
 *    pause/resume sem drift, ducking no erro e fade-out via endTimeMs).
 * 3. Prévia do Refrão (SELECT_TRACK): streaming leve via HTMLAudioElement dedicado
 *    com debounce de 250ms, fade-in/out de 300ms e loop suave do trecho de destaque.
 */
(function () {
  const AUDIO_BASE = 'assets/audio/';
  const SOUND_KEYS = [
    'hit_left',
    'hit_center',
    'hit_right',
    'hit_perfect',
    'miss',
    'ui_move',
    'ui_confirm',
    'combo_up',
    'tear_power',
    'victory',
    'bgm_groove'
  ];

  const TRACK_BASE_GAIN = 0.86;
  const TRACK_POWER_GAIN = 0.93; // ~+8% de presença no Tear Power (com limiter no master)
  const PREVIEW_TARGET_GAIN = 0.72;
  const TRACK_LRU_LIMIT = 2;

  let ctx = null;
  let masterGain = null;
  let limiterNode = null;
  let sfxGain = null;
  let bgmGain = null;
  let trackGain = null;
  let previewGain = null;
  let noiseBuffer = null;

  let muted = false;
  let volume = 0.78;
  let preloadStarted = false;
  const loadedBuffers = Object.create(null);

  // Estado do groove rítmico de fundo (Ritmo Livre)
  let bgmSourceNode = null;
  let grooveTimer = null;
  let grooveRunning = false;
  let grooveBpm = 112;
  let grooveNextStepTime = 0;
  let grooveStepIndex = 0;
  let groovePowerMode = false;

  // ---------- Estado de Reprodução de Música Real (Fonte Única da Verdade) ----------
  const trackBufferLRU = new Map();       // trackId -> AudioBuffer (máx. 2)
  const trackBufferInflight = new Map();  // trackId -> Promise<{ buffer, durationMs }>

  let activeTrackBuffer = null;
  let trackSourceNode = null;
  let trackPlaying = false;
  let trackPaused = false;
  let trackStartCtxTime = 0;
  let trackPausedAtSec = 0;
  let trackOffsetMs = 0;
  let trackEndTimeMs = 0;
  let trackFadeTimer = null;
  let trackFadingOut = false;

  // ---------- Estado do Canal de Prévia (Streaming Leve via HTMLAudioElement) ----------
  let previewAudio = null;
  let previewMediaSource = null;
  let previewUsesWebAudio = false;
  let previewDebounceTimer = null;
  let previewLoopTimer = null;
  let previewFadeRaf = null;
  let previewToken = 0;
  let previewActiveTrackId = null;
  let previewActiveSource = null; // 'hover' | 'focus' | null
  let previewCurrentGain = 0;
  let previewLoopingReset = false;
  let previewListener = null;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    sfxGain = ctx.createGain();
    bgmGain = ctx.createGain();
    trackGain = ctx.createGain();
    previewGain = ctx.createGain();

    masterGain.gain.value = muted ? 0 : volume;
    sfxGain.gain.value = 0.92;
    bgmGain.gain.value = 0.34;
    trackGain.gain.value = TRACK_BASE_GAIN;
    previewGain.gain.value = 0;

    // Compressor suave no barramento master protege contra clipping com +8% do Tear Power
    if (typeof ctx.createDynamicsCompressor === 'function') {
      limiterNode = ctx.createDynamicsCompressor();
      limiterNode.threshold.value = -4;
      limiterNode.knee.value = 12;
      limiterNode.ratio.value = 6;
      limiterNode.attack.value = 0.005;
      limiterNode.release.value = 0.12;
      sfxGain.connect(limiterNode);
      bgmGain.connect(limiterNode);
      trackGain.connect(limiterNode);
      previewGain.connect(limiterNode);
      limiterNode.connect(masterGain);
    } else {
      sfxGain.connect(masterGain);
      bgmGain.connect(masterGain);
      trackGain.connect(masterGain);
      previewGain.connect(masterGain);
    }
    masterGain.connect(ctx.destination);

    // Buffer de ruído branco curto para transientes de madeira/shaker
    const len = Math.floor(ctx.sampleRate * 0.25);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    return ctx;
  }

  function getOutputLatencySec() {
    if (!ctx) return 0;
    const raw = typeof ctx.outputLatency === 'number' && ctx.outputLatency > 0
      ? ctx.outputLatency
      : (typeof ctx.baseLatency === 'number' && ctx.baseLatency > 0 ? ctx.baseLatency : 0);
    // Clamping defensivo para evitar valores anômalos de drivers
    return Math.max(0, Math.min(0.22, raw));
  }

  async function fetchBuffer(key, file) {
    try {
      const res = await fetch(AUDIO_BASE + file);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      loadedBuffers[key] = await ctx.decodeAudioData(arr);
    } catch (_) {
      // Fallback sintetizado assume silenciosamente
    }
  }

  // Só busca os arquivos listados em assets/audio/sons.json
  async function preloadFiles() {
    if (preloadStarted || !ctx || window.location.protocol === 'file:') return;
    preloadStarted = true;
    let files = [];
    try {
      const res = await fetch(AUDIO_BASE + 'sons.json', { cache: 'no-cache' });
      if (res.ok) files = await res.json();
    } catch (_) { files = []; }
    if (!Array.isArray(files)) return;
    files.forEach((file) => {
      const key = String(file).replace(/\.(ogg|mp3)$/i, '');
      if (SOUND_KEYS.includes(key)) fetchBuffer(key, file);
    });
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    preloadFiles();
  }

  function playBuffer(key, gainScale, targetBus, playbackRate) {
    const buf = loadedBuffers[key];
    if (!buf || !ctx) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (playbackRate) src.playbackRate.value = playbackRate;
    const g = ctx.createGain();
    g.gain.value = typeof gainScale === 'number' ? gainScale : 1.0;
    src.connect(g);
    g.connect(targetBus || sfxGain);
    src.start(ctx.currentTime);
    return true;
  }

  // ---------- Helpers de Síntese (Fallback Web Audio API) ----------

  function playTone(freq, startTime, dur, type, peakGain, endFreq, bus) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + dur);
    }

    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(g);
    g.connect(bus || sfxGain);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  function playNoiseBurst(startTime, dur, filterFreq, filterType, peakGain, bus) {
    if (!ctx || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = filterType || 'bandpass';
    filt.frequency.setValueAtTime(filterFreq || 1200, startTime);
    filt.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(peakGain, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    src.connect(filt);
    filt.connect(g);
    g.connect(bus || sfxGain);
    src.start(startTime);
    src.stop(startTime + dur + 0.02);
  }

  function synthEvent(name, opts) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const power = Boolean(opts && opts.power);

    switch (name) {
      case 'hit_left': {
        const base = power ? 293.66 : 261.63;
        playTone(base, t, 0.16, 'triangle', 0.36);
        playTone(base * 2, t, 0.08, 'sine', 0.14);
        playNoiseBurst(t, 0.032, 950, 'bandpass', 0.16);
        break;
      }
      case 'hit_center': {
        const base = power ? 369.99 : 329.63;
        playTone(135, t, 0.09, 'sine', 0.34, 62);
        playTone(base, t, 0.15, 'triangle', 0.32);
        playNoiseBurst(t, 0.04, 1350, 'bandpass', 0.22);
        break;
      }
      case 'hit_right': {
        const base = power ? 440.0 : 392.0;
        playTone(base, t, 0.16, 'triangle', 0.34);
        playTone(base * 2, t, 0.08, 'sine', 0.14);
        playNoiseBurst(t, 0.028, 1850, 'bandpass', 0.15);
        break;
      }
      case 'hit_perfect': {
        playTone(1046.5, t, 0.095, 'sine', 0.14);
        playTone(1318.5, t + 0.015, 0.085, 'sine', 0.09);
        break;
      }
      case 'miss': {
        // Corda abafada / clique seco grave estilo Guitar Hero
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(142, t);
        osc.frequency.exponentialRampToValueAtTime(84, t + 0.13);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(420, t);
        g.gain.setValueAtTime(0.20, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        osc.connect(filt);
        filt.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.16);
        break;
      }
      case 'ui_move': {
        playTone(620, t, 0.04, 'triangle', 0.18, 520);
        playNoiseBurst(t, 0.016, 1600, 'highpass', 0.06);
        break;
      }
      case 'ui_confirm': {
        playTone(523.25, t, 0.09, 'triangle', 0.24);
        playTone(783.99, t + 0.065, 0.16, 'triangle', 0.26);
        break;
      }
      case 'countdown_tick': {
        playTone(587.33, t, 0.08, 'triangle', 0.24, 520);
        playNoiseBurst(t, 0.02, 1400, 'bandpass', 0.09);
        break;
      }
      case 'countdown_go': {
        playTone(523.25, t, 0.22, 'triangle', 0.26);
        playTone(659.25, t + 0.03, 0.22, 'triangle', 0.24);
        playTone(783.99, t + 0.06, 0.28, 'triangle', 0.28);
        playTone(1046.5, t + 0.09, 0.26, 'sine', 0.18);
        break;
      }
      case 'combo_up': {
        playTone(523.25, t, 0.09, 'triangle', 0.22);
        playTone(659.25, t + 0.055, 0.09, 'triangle', 0.22);
        playTone(783.99, t + 0.11, 0.14, 'triangle', 0.25);
        playTone(1046.5, t + 0.16, 0.18, 'sine', 0.18);
        break;
      }
      case 'tear_power': {
        const notes = [261.63, 392.0, 523.25, 659.25, 783.99];
        notes.forEach((n, idx) => {
          playTone(n, t + idx * 0.028, 0.42, idx < 2 ? 'sawtooth' : 'triangle', 0.13);
        });
        playNoiseBurst(t, 0.34, 2400, 'bandpass', 0.16);
        break;
      }
      case 'victory': {
        const seq = [
          { f: 523.25, at: 0.00, d: 0.16 },
          { f: 659.25, at: 0.13, d: 0.16 },
          { f: 783.99, at: 0.26, d: 0.18 },
          { f: 1046.5, at: 0.42, d: 0.55 }
        ];
        seq.forEach((n) => {
          playTone(n.f, t + n.at, n.d, 'triangle', 0.28);
          playTone(n.f * 0.5, t + n.at, n.d, 'sine', 0.14);
        });
        playTone(659.25, t + 0.42, 0.55, 'sine', 0.14);
        playTone(783.99, t + 0.42, 0.55, 'sine', 0.14);
        break;
      }
      default:
        break;
    }
  }

  function play(eventName, opts) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});

    const rate = opts && opts.power && eventName.startsWith('hit_') ? 1.06 : 1.0;
    if (loadedBuffers[eventName]) {
      const vol = eventName === 'hit_perfect' ? 0.55 : 0.92;
      playBuffer(eventName, vol, sfxGain, rate);
      return;
    }
    synthEvent(eventName, opts);
  }

  // ---------- Trilha Rítmica de Fundo (Modo Ritmo Livre) ----------
  const GROOVE_BASS = [130.81, 0, 130.81, 146.83, 164.81, 0, 196.0, 164.81];

  function scheduleGrooveStep(step, when) {
    if (!ctx || muted) return;
    const sub = step % 8;

    if (sub === 0 || sub === 4) {
      playTone(108, when, 0.13, 'sine', 0.34, 42, bgmGain);
    }
    if (sub === 2 || sub === 6) {
      playNoiseBurst(when, 0.035, 1650, 'bandpass', 0.18, bgmGain);
      playTone(340, when, 0.04, 'triangle', 0.12, 220, bgmGain);
    }
    playNoiseBurst(when, 0.022, sub % 2 === 0 ? 5200 : 6800, 'highpass', sub % 2 === 0 ? 0.06 : 0.038, bgmGain);

    const bassFreq = GROOVE_BASS[sub];
    if (bassFreq > 0) {
      playTone(bassFreq, when, 0.14, 'triangle', groovePowerMode ? 0.22 : 0.15, null, bgmGain);
      if (groovePowerMode && (sub === 0 || sub === 4 || sub === 6)) {
        playTone(bassFreq * 3, when, 0.10, 'sine', 0.10, null, bgmGain);
      }
    }
  }

  function grooveTick() {
    if (!grooveRunning || !ctx) return;
    const eighthSec = (60 / grooveBpm) / 2;
    const lookahead = 0.14;
    while (grooveNextStepTime < ctx.currentTime + lookahead) {
      scheduleGrooveStep(grooveStepIndex, grooveNextStepTime);
      grooveNextStepTime += eighthSec;
      grooveStepIndex++;
    }
  }

  function startGroove(bpm) {
    stopGroove();
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});

    grooveBpm = bpm || 112;
    grooveRunning = true;

    if (loadedBuffers.bgm_groove) {
      const src = c.createBufferSource();
      src.buffer = loadedBuffers.bgm_groove;
      src.loop = true;
      src.playbackRate.value = Math.max(0.75, Math.min(1.35, grooveBpm / 112));
      src.connect(bgmGain);
      src.start(c.currentTime);
      bgmSourceNode = src;
      return;
    }

    grooveStepIndex = 0;
    grooveNextStepTime = c.currentTime + 0.04;
    grooveTimer = setInterval(grooveTick, 35);
  }

  function stopGroove() {
    grooveRunning = false;
    groovePowerMode = false;
    if (grooveTimer) {
      clearInterval(grooveTimer);
      grooveTimer = null;
    }
    if (bgmSourceNode) {
      try { bgmSourceNode.stop(); } catch (_) {}
      try { bgmSourceNode.disconnect(); } catch (_) {}
      bgmSourceNode = null;
    }
  }

  // =========================================================================
  // MOTOR DE MÚSICAS REAIS (Cache LRU + Clock AudioContext.currentTime)
  // =========================================================================

  function touchLRU(trackId, buffer) {
    if (trackBufferLRU.has(trackId)) {
      trackBufferLRU.delete(trackId);
    }
    trackBufferLRU.set(trackId, buffer);
    while (trackBufferLRU.size > TRACK_LRU_LIMIT) {
      const oldestKey = trackBufferLRU.keys().next().value;
      trackBufferLRU.delete(oldestKey);
    }
  }

  function hasTrackBuffer(trackId) {
    return trackBufferLRU.has(trackId);
  }

  async function loadTrackBuffer(trackId, audioUrl) {
    if (trackBufferLRU.has(trackId)) {
      const buf = trackBufferLRU.get(trackId);
      touchLRU(trackId, buf);
      return { buffer: buf, durationMs: buf.duration * 1000 };
    }
    if (trackBufferInflight.has(trackId)) {
      return trackBufferInflight.get(trackId);
    }

    const c = ensureContext();
    if (!c) {
      throw new Error('Web Audio API indisponível neste navegador.');
    }

    const promise = (async () => {
      const res = await fetch(audioUrl);
      if (!res.ok) {
        throw new Error(`Arquivo de áudio não encontrado (${res.status}): ${audioUrl}`);
      }
      const arr = await res.arrayBuffer();
      const buffer = await c.decodeAudioData(arr);
      touchLRU(trackId, buffer);
      trackBufferInflight.delete(trackId);
      return { buffer, durationMs: buffer.duration * 1000 };
    })().catch((err) => {
      trackBufferInflight.delete(trackId);
      throw err;
    });

    trackBufferInflight.set(trackId, promise);
    return promise;
  }

  function clearTrackNodeOnly() {
    if (trackFadeTimer) {
      clearTimeout(trackFadeTimer);
      trackFadeTimer = null;
    }
    if (trackSourceNode) {
      try { trackSourceNode.stop(); } catch (_) {}
      try { trackSourceNode.disconnect(); } catch (_) {}
      trackSourceNode = null;
    }
  }

  function startTrack(buffer, opts) {
    stopTrack();
    stopGroove();
    stopPreview(100);

    const c = ensureContext();
    if (!c || !buffer) return false;
    if (c.state === 'suspended') c.resume().catch(() => {});

    const options = opts || {};
    const leadInSec = Math.max(0, Number(options.leadInSec !== undefined ? options.leadInSec : 1.8));
    const startOffsetSec = Math.max(0, Number(options.startOffsetSec) || 0);

    activeTrackBuffer = buffer;
    trackOffsetMs = Number(options.offsetMs) || 0;
    const naturalEndMs = buffer.duration * 1000;
    trackEndTimeMs = (options.endTimeMs && Number(options.endTimeMs) > 0)
      ? Math.min(naturalEndMs, Number(options.endTimeMs))
      : naturalEndMs;

    const nominal = groovePowerMode ? TRACK_POWER_GAIN : TRACK_BASE_GAIN;
    trackGain.gain.cancelScheduledValues(c.currentTime);
    trackGain.gain.setValueAtTime(nominal, c.currentTime);

    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(trackGain);

    const now = c.currentTime;
    trackStartCtxTime = now + leadInSec - startOffsetSec;
    if (leadInSec > 0) {
      src.start(now + leadInSec, startOffsetSec);
    } else {
      src.start(now, startOffsetSec);
    }

    trackSourceNode = src;
    trackPlaying = true;
    trackPaused = false;
    trackPausedAtSec = 0;
    trackFadingOut = false;
    return true;
  }

  /**
   * Fonte única da verdade para o tempo da música (em ms).
   * Compensa outputLatency para alinhar pista visual e janela de acerto ao som nos alto-falantes.
   */
  function getTrackTimeMs(compensateLatency) {
    if (!ctx) return 0;
    if (trackPaused) {
      return trackPausedAtSec * 1000 - trackOffsetMs;
    }
    if (!trackPlaying) return 0;
    const lat = compensateLatency === false ? 0 : getOutputLatencySec();
    return (ctx.currentTime - lat - trackStartCtxTime) * 1000 - trackOffsetMs;
  }

  function pauseTrack() {
    if (!trackPlaying || !ctx) return;
    const lat = getOutputLatencySec();
    trackPausedAtSec = (ctx.currentTime - lat) - trackStartCtxTime;
    clearTrackNodeOnly();
    trackPlaying = false;
    trackPaused = true;
  }

  function resumeTrack() {
    if (!trackPaused || !activeTrackBuffer || !ctx) return false;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    clearTrackNodeOnly();
    const nominal = groovePowerMode ? TRACK_POWER_GAIN : TRACK_BASE_GAIN;
    const now = ctx.currentTime;
    trackGain.gain.cancelScheduledValues(now);
    trackGain.gain.setValueAtTime(0.001, now);
    trackGain.gain.linearRampToValueAtTime(nominal, now + 0.035);

    const src = ctx.createBufferSource();
    src.buffer = activeTrackBuffer;
    src.connect(trackGain);

    const lat = getOutputLatencySec();
    if (trackPausedAtSec < 0) {
      // Pausou durante o lead-in negativo antes de t=0
      const remainingLead = Math.abs(trackPausedAtSec);
      const startAt = Math.max(now, now + remainingLead - lat);
      trackStartCtxTime = startAt;
      src.start(startAt, 0);
    } else {
      const offsetSec = Math.max(0, Math.min(activeTrackBuffer.duration - 0.05, trackPausedAtSec));
      trackStartCtxTime = now - offsetSec;
      src.start(now, offsetSec);
    }

    trackSourceNode = src;
    trackPlaying = true;
    trackPaused = false;
    trackFadingOut = false;
    return true;
  }

  function fadeOutTrack(durationMs) {
    if (!trackPlaying || !ctx || !trackGain) {
      stopTrack();
      return;
    }
    if (trackFadingOut) return;
    trackFadingOut = true;
    const durSec = Math.max(0.08, (Number(durationMs) || 600) / 1000);
    const now = ctx.currentTime;
    trackGain.gain.cancelScheduledValues(now);
    trackGain.gain.setValueAtTime(Math.max(0.001, trackGain.gain.value), now);
    trackGain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);

    trackFadeTimer = setTimeout(() => {
      stopTrack();
    }, Math.round(durSec * 1000) + 40);
  }

  function stopTrack() {
    clearTrackNodeOnly();
    activeTrackBuffer = null;
    trackPlaying = false;
    trackPaused = false;
    trackPausedAtSec = 0;
    trackFadingOut = false;
    if (trackGain && ctx) {
      trackGain.gain.cancelScheduledValues(ctx.currentTime);
      trackGain.gain.setValueAtTime(TRACK_BASE_GAIN, ctx.currentTime);
    }
  }

  /**
   * Atenuação momentânea estilo Guitar Hero ao errar uma nota (~55% por 160ms, retorno em 120ms).
   */
  function duckTrack() {
    if (!trackPlaying || trackFadingOut || !ctx || !trackGain) return;
    const now = ctx.currentTime;
    const nominal = groovePowerMode ? TRACK_POWER_GAIN : TRACK_BASE_GAIN;
    const ducked = nominal * 0.55;
    trackGain.gain.cancelScheduledValues(now);
    trackGain.gain.setValueAtTime(Math.max(0.01, trackGain.gain.value), now);
    trackGain.gain.linearRampToValueAtTime(ducked, now + 0.018);
    trackGain.gain.setValueAtTime(ducked, now + 0.16);
    trackGain.gain.linearRampToValueAtTime(nominal, now + 0.28);
  }

  // =========================================================================
  // PRÉVIA DO REFRÃO (HTMLAudioElement dedicado + Debounce 250ms + Fade 300ms)
  // =========================================================================

  function emitPreviewState(stateObj) {
    if (typeof previewListener === 'function') {
      try { previewListener(stateObj); } catch (_) {}
    }
  }

  function ensurePreviewAudio() {
    if (previewAudio) return previewAudio;
    previewAudio = new Audio();
    previewAudio.preload = 'auto';
    previewAudio.crossOrigin = 'anonymous';
    previewAudio.loop = false;

    const c = ensureContext();
    if (c && previewGain && typeof c.createMediaElementSource === 'function') {
      try {
        previewMediaSource = c.createMediaElementSource(previewAudio);
        previewMediaSource.connect(previewGain);
        previewUsesWebAudio = true;
        previewAudio.volume = 1.0;
      } catch (_) {
        previewUsesWebAudio = false;
        previewAudio.volume = 0;
      }
    } else {
      previewUsesWebAudio = false;
      previewAudio.volume = 0;
    }
    return previewAudio;
  }

  function rampPreviewGain(targetGain, durationMs, onDone) {
    if (previewFadeRaf) {
      cancelAnimationFrame(previewFadeRaf);
      previewFadeRaf = null;
    }
    const clampedTarget = Math.max(0, Math.min(1, targetGain));
    const durMs = Math.max(10, Number(durationMs) || 300);

    if (previewUsesWebAudio && ctx && previewGain) {
      const now = ctx.currentTime;
      const startVal = previewGain.gain.value;
      previewGain.gain.cancelScheduledValues(now);
      previewGain.gain.setValueAtTime(startVal, now);
      previewGain.gain.linearRampToValueAtTime(clampedTarget, now + durMs / 1000);
      previewCurrentGain = clampedTarget;
      if (typeof onDone === 'function') {
        const tok = previewToken;
        setTimeout(() => {
          if (tok === previewToken) onDone();
        }, durMs + 20);
      }
      return;
    }

    // Fallback via audio.volume + requestAnimationFrame
    if (!previewAudio) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const effectiveTarget = muted ? 0 : clampedTarget * volume;
    const startVol = previewAudio.volume;
    const startTs = performance.now();
    const tok = previewToken;

    function step(nowTs) {
      if (tok !== previewToken) return;
      const p = Math.min(1, (nowTs - startTs) / durMs);
      previewAudio.volume = Math.max(0, Math.min(1, startVol + (effectiveTarget - startVol) * p));
      if (p < 1) {
        previewFadeRaf = requestAnimationFrame(step);
      } else {
        previewFadeRaf = null;
        previewCurrentGain = clampedTarget;
        if (typeof onDone === 'function') onDone();
      }
    }
    previewFadeRaf = requestAnimationFrame(step);
  }

  function clearPreviewLoopMonitor() {
    if (previewLoopTimer) {
      clearInterval(previewLoopTimer);
      previewLoopTimer = null;
    }
    previewLoopingReset = false;
  }

  function stopPreview(fadeMs) {
    if (previewDebounceTimer) {
      clearTimeout(previewDebounceTimer);
      previewDebounceTimer = null;
    }
    clearPreviewLoopMonitor();

    const wasActive = Boolean(previewActiveTrackId);
    previewActiveTrackId = null;
    previewActiveSource = null;

    const tok = ++previewToken;
    if (!previewAudio) {
      if (wasActive) emitPreviewState({ playing: false, trackId: null, loading: false, error: false });
      return;
    }

    const fade = fadeMs === undefined ? 150 : Math.max(0, Number(fadeMs));
    if (fade <= 0 || previewAudio.paused) {
      if (previewUsesWebAudio && ctx && previewGain) {
        previewGain.gain.cancelScheduledValues(ctx.currentTime);
        previewGain.gain.setValueAtTime(0, ctx.currentTime);
      } else {
        previewAudio.volume = 0;
      }
      try { previewAudio.pause(); } catch (_) {}
      previewCurrentGain = 0;
    } else {
      rampPreviewGain(0, fade, () => {
        if (tok === previewToken && previewAudio) {
          try { previewAudio.pause(); } catch (_) {}
        }
      });
    }
    emitPreviewState({ playing: false, trackId: null, loading: false, error: false });
  }

  function startPreviewNow(track, sourceTag) {
    const tok = ++previewToken;
    clearPreviewLoopMonitor();

    if (!track || track.isFreeMode || !track.audio) {
      stopPreview(200);
      return;
    }

    const c = ensureContext();
    if (c && c.state === 'suspended') c.resume().catch(() => {});

    const audio = ensurePreviewAudio();
    previewActiveTrackId = track.id;
    previewActiveSource = sourceTag || 'focus';
    emitPreviewState({ playing: false, trackId: track.id, loading: true, error: false });

    // Zera ganho antes do seek para evitar clique
    if (previewUsesWebAudio && ctx && previewGain) {
      previewGain.gain.cancelScheduledValues(ctx.currentTime);
      previewGain.gain.setValueAtTime(0, ctx.currentTime);
    } else {
      audio.volume = 0;
    }

    const beginAtChorus = () => {
      if (tok !== previewToken) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (track.durationSec || 180);
      const startSec = Math.max(0, Math.min(Math.max(0, dur - 4), Number(track.previewStart) || 0));
      const clipDur = Math.max(4, Math.min(dur - startSec, Number(track.previewDuration) || 16));
      const endSec = startSec + clipDur;

      try {
        audio.currentTime = startSec;
      } catch (_) {}

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(() => {
          if (tok !== previewToken) {
            try { audio.pause(); } catch (_) {}
            return;
          }
          rampPreviewGain(PREVIEW_TARGET_GAIN, 300);
          emitPreviewState({ playing: true, trackId: track.id, loading: false, error: false });

          // Monitor de loop suave (fade-out 300ms antes do fim -> seek -> fade-in 300ms)
          previewLoopTimer = setInterval(() => {
            if (tok !== previewToken || !previewAudio || previewAudio.paused) return;
            if (!previewLoopingReset && (previewAudio.currentTime >= endSec - 0.35 || previewAudio.ended)) {
              previewLoopingReset = true;
              rampPreviewGain(0, 300, () => {
                if (tok !== previewToken || !previewAudio) return;
                try { previewAudio.currentTime = startSec; } catch (_) {}
                const p2 = previewAudio.play();
                if (p2 && typeof p2.catch === 'function') p2.catch(() => {});
                rampPreviewGain(PREVIEW_TARGET_GAIN, 300);
                previewLoopingReset = false;
              });
            }
          }, 90);
        }).catch(() => {
          if (tok === previewToken) {
            emitPreviewState({ playing: false, trackId: track.id, loading: false, error: true });
          }
        });
      }
    };

    const onError = () => {
      if (tok !== previewToken) return;
      previewActiveTrackId = null;
      emitPreviewState({ playing: false, trackId: track.id, loading: false, error: true });
    };

    // Verifica se o src já aponta para esta faixa
    const resolvedTarget = new URL(track.audio, window.location.href).href;
    if (audio.src === resolvedTarget && audio.readyState >= 1) {
      beginAtChorus();
      return;
    }

    try { audio.pause(); } catch (_) {}
    audio.onloadedmetadata = null;
    audio.onerror = null;

    audio.onloadedmetadata = () => {
      audio.onloadedmetadata = null;
      beginAtChorus();
    };
    audio.onerror = () => {
      audio.onerror = null;
      onError();
    };

    audio.src = track.audio;
    try { audio.load(); } catch (_) {}
  }

  /**
   * Agenda a prévia do refrão com debounce de 250ms.
   * @param {object} track - Item do catálogo
   * @param {{ source?: 'hover' | 'focus' }} opts
   */
  function schedulePreview(track, opts) {
    const sourceTag = (opts && opts.source) || 'focus';

    if (previewDebounceTimer) {
      clearTimeout(previewDebounceTimer);
      previewDebounceTimer = null;
    }

    if (!track || track.isFreeMode || !track.audio) {
      stopPreview(300);
      return;
    }

    // Se a mesma faixa já está tocando, apenas garante fade-in e atualiza origem
    if (previewActiveTrackId === track.id && previewAudio && !previewAudio.paused) {
      previewActiveSource = sourceTag;
      rampPreviewGain(PREVIEW_TARGET_GAIN, 220);
      return;
    }

    previewDebounceTimer = setTimeout(() => {
      previewDebounceTimer = null;
      startPreviewNow(track, sourceTag);
    }, 250);
  }

  /**
   * Chamado ao tirar o cursor de um card (mouseleave): fade-out de 300ms se a prévia
   * veio do hover de mouse, permanecendo em silêncio até novo hover ou pedal.
   */
  function cancelHoverPreview() {
    if (previewDebounceTimer) {
      clearTimeout(previewDebounceTimer);
      previewDebounceTimer = null;
    }
    if (previewActiveSource === 'hover') {
      stopPreview(300);
    }
  }

  function setPreviewListener(fn) {
    previewListener = typeof fn === 'function' ? fn : null;
  }

  // ---------- Controles Gerais (Power Mode, Mute, Volume) ----------

  function setPowerMode(active) {
    groovePowerMode = Boolean(active);
    if (ctx) {
      if (bgmGain) {
        bgmGain.gain.setTargetAtTime(groovePowerMode ? 0.44 : 0.34, ctx.currentTime, 0.08);
      }
      if (trackGain && trackPlaying && !trackFadingOut) {
        trackGain.gain.setTargetAtTime(groovePowerMode ? TRACK_POWER_GAIN : TRACK_BASE_GAIN, ctx.currentTime, 0.08);
      }
    }
  }

  function setMuted(isMuted) {
    muted = Boolean(isMuted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.03);
    }
    if (previewAudio && !previewUsesWebAudio) {
      previewAudio.volume = muted ? 0 : previewCurrentGain * volume;
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (masterGain && ctx && !muted) {
      masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.03);
    }
    if (previewAudio && !previewUsesWebAudio && !muted) {
      previewAudio.volume = previewCurrentGain * volume;
    }
  }

  window.TearHeroAudio = {
    unlock,
    play,
    startGroove,
    stopGroove,
    // Motor de faixas musicais sincronizadas
    loadTrackBuffer,
    hasTrackBuffer,
    startTrack,
    getTrackTimeMs,
    getTrackEndTimeMs: () => trackEndTimeMs,
    isTrackPlaying: () => trackPlaying,
    isTrackPaused: () => trackPaused,
    pauseTrack,
    resumeTrack,
    fadeOutTrack,
    stopTrack,
    duckTrack,
    // Canal de prévia (SELECT_TRACK)
    schedulePreview,
    cancelHoverPreview,
    stopPreview,
    setPreviewListener,
    getPreviewTrackId: () => previewActiveTrackId,
    // Controles gerais & utilitários
    getAudioContext: () => ensureContext(),
    setPowerMode,
    setMuted,
    isMuted: () => muted,
    toggleMute,
    setVolume,
    getVolume: () => volume
  };
})();
