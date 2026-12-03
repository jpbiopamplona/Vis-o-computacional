/**
 * TEAR HERO – Motor de Áudio Híbrido
 *
 * 1. Tenta carregar arquivos locais curados em assets/audio/ (.ogg / .mp3)
 *    provenientes de Pixabay, Freesound e OpenGameArt.
 * 2. Caso algum arquivo não esteja presente (ou falhe em ambiente offline/file://),
 *    usa automaticamente síntese em tempo real via Web Audio API (< 10ms latência).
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

  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let bgmGain = null;
  let noiseBuffer = null;

  let muted = false;
  let volume = 0.78;
  let preloadStarted = false;
  const loadedBuffers = Object.create(null);

  // Estado do groove rítmico de fundo (BGM arquivo ou sintetizado no BPM exato)
  let bgmSourceNode = null;
  let grooveTimer = null;
  let grooveRunning = false;
  let grooveBpm = 112;
  let grooveNextStepTime = 0;
  let grooveStepIndex = 0;
  let groovePowerMode = false;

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

    masterGain.gain.value = muted ? 0 : volume;
    sfxGain.gain.value = 0.92;
    bgmGain.gain.value = 0.34;

    sfxGain.connect(masterGain);
    bgmGain.connect(masterGain);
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

  // Só busca os arquivos listados em assets/audio/sons.json (evita dezenas de erros 404
  // quando a pasta ainda não tem áudios). Ex.: ["hit_left.ogg", "victory.mp3"]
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
        // Madeira percussiva grave + marimba Dó (C4 = 261.6 Hz)
        const base = power ? 293.66 : 261.63;
        playTone(base, t, 0.16, 'triangle', 0.36);
        playTone(base * 2, t, 0.08, 'sine', 0.14);
        playNoiseBurst(t, 0.032, 950, 'bandpass', 0.16);
        break;
      }
      case 'hit_center': {
        // Batida firme do pente/madeira + Mi (E4 = 329.6 Hz)
        const base = power ? 369.99 : 329.63;
        playTone(135, t, 0.09, 'sine', 0.34, 62);
        playTone(base, t, 0.15, 'triangle', 0.32);
        playNoiseBurst(t, 0.04, 1350, 'bandpass', 0.22);
        break;
      }
      case 'hit_right': {
        // Percussão aguda brilhante + Sol (G4 = 392.0 Hz)
        const base = power ? 440.0 : 392.0;
        playTone(base, t, 0.16, 'triangle', 0.34);
        playTone(base * 2, t, 0.08, 'sine', 0.14);
        playNoiseBurst(t, 0.028, 1850, 'bandpass', 0.15);
        break;
      }
      case 'hit_perfect': {
        // Camada cristalina sobreposta no acerto perfeito
        playTone(1046.5, t, 0.095, 'sine', 0.14);
        playTone(1318.5, t + 0.015, 0.085, 'sine', 0.09);
        break;
      }
      case 'miss': {
        // Corda abafada / clique seco grave não estridente
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(142, t);
        osc.frequency.exponentialRampToValueAtTime(88, t + 0.13);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(420, t);
        g.gain.setValueAtTime(0.18, t);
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
        // Power-up energético com sweep brilhante + acorde
        const notes = [261.63, 392.0, 523.25, 659.25, 783.99];
        notes.forEach((n, idx) => {
          playTone(n, t + idx * 0.028, 0.42, idx < 2 ? 'sawtooth' : 'triangle', 0.13);
        });
        playNoiseBurst(t, 0.34, 2400, 'bandpass', 0.16);
        break;
      }
      case 'victory': {
        // Fanfarra alegre de conclusão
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

    // Se houver arquivo carregado, toca o buffer real; senão usa fallback sintetizado
    const rate = opts && opts.power && eventName.startsWith('hit_') ? 1.06 : 1.0;
    if (loadedBuffers[eventName]) {
      const vol = eventName === 'hit_perfect' ? 0.55 : 0.92;
      playBuffer(eventName, vol, sfxGain, rate);
      return;
    }
    synthEvent(eventName, opts);
  }

  // ---------- Trilha Rítmica de Fundo (Arquivo MP3/OGG ou Groove Web Audio) ----------
  const GROOVE_BASS = [130.81, 0, 130.81, 146.83, 164.81, 0, 196.0, 164.81];

  function scheduleGrooveStep(step, when) {
    if (!ctx || muted) return;
    const sub = step % 8; // 8 colcheias por compasso 4/4

    // Bumbo suave nos tempos 1 e 3 (sub 0 e 4)
    if (sub === 0 || sub === 4) {
      playTone(108, when, 0.13, 'sine', 0.34, 42, bgmGain);
    }
    // Rimshot / claque de madeira nos tempos 2 e 4 (sub 2 e 6)
    if (sub === 2 || sub === 6) {
      playNoiseBurst(when, 0.035, 1650, 'bandpass', 0.18, bgmGain);
      playTone(340, when, 0.04, 'triangle', 0.12, 220, bgmGain);
    }
    // Shaker leve em todas as colcheias
    playNoiseBurst(when, 0.022, sub % 2 === 0 ? 5200 : 6800, 'highpass', sub % 2 === 0 ? 0.06 : 0.038, bgmGain);

    // Pulso de baixo / marimba sutil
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

    // Se houver trilha bgm_groove carregada em assets/audio/, reproduz em loop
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

    // Fallback: groove percussivo sintetizado sincronizado ao BPM da dificuldade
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

  function setPowerMode(active) {
    groovePowerMode = Boolean(active);
    if (bgmGain && ctx) {
      bgmGain.gain.setTargetAtTime(groovePowerMode ? 0.44 : 0.34, ctx.currentTime, 0.08);
    }
  }

  function setMuted(isMuted) {
    muted = Boolean(isMuted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.03);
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
  }

  window.TearHeroAudio = {
    unlock,
    play,
    startGroove,
    stopGroove,
    setPowerMode,
    setMuted,
    isMuted: () => muted,
    toggleMute,
    setVolume,
    getVolume: () => volume
  };
})();
