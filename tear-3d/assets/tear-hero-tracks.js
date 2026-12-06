/**
 * TEAR HERO – Catálogo de Músicas, Loader de Charts e Redutor Automático de Dificuldade
 *
 * Gerencia assets/tracks/manifest.json, carregamento/cache de chart.json,
 * derivação automática de dificuldade (Iniciante / Artesão / Mestre) respeitando
 * os limites físicos de debounce do ESP32 e construção de grade de batidas (tempoChanges).
 */
(function () {
  const MANIFEST_URL = 'assets/tracks/manifest.json';
  const RECORDS_KEY = 'tear.heroTrackRecords';

  const FREE_MODE_TRACK = Object.freeze({
    id: 'ritmo-livre',
    title: 'Ritmo Livre',
    artist: 'Modo Clássico Procedural',
    album: 'Groove do Tear',
    year: null,
    bpm: null,
    durationSec: null,
    difficultyRating: 0,
    accentColor: '#10b981',
    audio: null,
    cover: null,
    chart: null,
    previewStart: 0,
    previewDuration: 0,
    isFreeMode: true
  });

  // Perfis oficiais de dificuldade para músicas reais (Seção 5.2 do plano)
  const DIFFICULTY_PROFILES = {
    iniciante: {
      id: 'iniciante',
      name: 'Iniciante',
      badge: 'Fácil',
      travelMs: 2700,
      perfectMs: 100,
      goodMs: 200,
      minSameLaneMs: 900,
      minAnyLaneMs: 560,
      minSustainMs: 450,
      speedLabel: 'Velocidade suave',
      densityLabel: 'Densidade leve',
      desc: 'Mantém as cabeças de tempo, riffs principais e notas longas confortáveis nos pedais.'
    },
    artesao: {
      id: 'artesao',
      name: 'Artesão',
      badge: 'Médio',
      travelMs: 2200,
      perfectMs: 85,
      goodMs: 165,
      minSameLaneMs: 640,
      minAnyLaneMs: 380,
      minSustainMs: 300,
      speedLabel: 'Velocidade equilibrada',
      densityLabel: 'Densidade média',
      desc: 'Preserva a maior parte dos riffs e sustains da guitarra, filtrando rajadas extremas.'
    },
    mestre: {
      id: 'mestre',
      name: 'Mestre',
      badge: 'Difícil',
      travelMs: 1750,
      perfectMs: 70,
      goodMs: 135,
      minSameLaneMs: 460,
      minAnyLaneMs: 260,
      minSustainMs: 260,
      speedLabel: 'Velocidade rápida',
      densityLabel: 'Chart completo',
      desc: 'Mapeamento completo da guitarra respeitando apenas a guarda física do ESP32.'
    }
  };

  // Guarda física mínima do ESP32 (debounce de 50ms + tempo mecânico de acionamento)
  const ESP32_MIN_SAME_LANE_MS = 210;
  // Ciclo do tear nas trilhas: 0 = pedal esquerdo, 1 = batente, 2 = pedal direito
  const LOOM_CYCLE = [0, 1, 2, 1];
  const ESP32_MIN_ANY_LANE_MS = 155;
  const SUSTAIN_MIN_DURATION_MS = 260;

  let cachedManifest = null;
  let manifestPromise = null;
  const chartCache = new Map();
  const chartPromises = new Map();

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function formatDuration(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(Number(sec)) || Number(sec) <= 0) {
      return '64 fileiras';
    }
    const total = Math.max(0, Math.round(Number(sec)));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatTimeMs(ms) {
    const safe = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function renderStars(rating) {
    const r = clamp(Math.round(Number(rating) || 0), 0, 5);
    if (r === 0) return 'Livre';
    return '★'.repeat(r) + '☆'.repeat(5 - r);
  }

  function getTrackInitials(track) {
    if (!track) return '♪';
    if (track.isFreeMode) return '♪';
    const src = (track.title || track.artist || 'TH').trim();
    const words = src.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return src.slice(0, 2).toUpperCase();
  }

  function normalizeTrack(raw, idx) {
    const id = String(raw.id || `track-${idx + 1}`);
    return {
      id,
      title: String(raw.title || 'Sem título'),
      artist: String(raw.artist || 'Artista desconhecido'),
      album: raw.album ? String(raw.album) : '',
      year: raw.year ? Number(raw.year) : null,
      bpm: Number(raw.bpm) > 0 ? Number(raw.bpm) : 120,
      durationSec: Number(raw.durationSec) > 0 ? Number(raw.durationSec) : 0,
      difficultyRating: clamp(Number(raw.difficultyRating) || 3, 1, 5),
      accentColor: raw.accentColor || '#3498db',
      audio: raw.audio ? String(raw.audio) : `assets/tracks/${id}/audio.ogg`,
      cover: raw.cover ? String(raw.cover) : `assets/tracks/${id}/cover.jpg`,
      chart: raw.chart ? String(raw.chart) : `assets/tracks/${id}/chart.json`,
      previewStart: Math.max(0, Number(raw.previewStart) || 0),
      previewDuration: Math.max(4, Number(raw.previewDuration) || 16),
      isFreeMode: Boolean(raw.isFreeMode)
    };
  }

  async function loadManifest(forceReload) {
    if (!forceReload && cachedManifest) {
      return cachedManifest.slice();
    }
    if (!forceReload && manifestPromise) {
      return manifestPromise.then((list) => list.slice());
    }

    manifestPromise = (async () => {
      let tracks = [];
      if (window.location && window.location.protocol !== 'file:') {
        try {
          const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
          if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.tracks)) {
              tracks = data.tracks.map(normalizeTrack);
            }
          }
        } catch (err) {
          console.warn('[TEAR HERO TRACKS] Falha ao carregar manifest.json:', err);
        }
      }
      // Só entram no catálogo as músicas cujo áudio existe neste servidor.
      // Os .ogg ficam fora do Git e do site público (direito autoral); no PC do estande eles aparecem sozinhos.
      if (tracks.length) {
        const ok = await Promise.all(tracks.map(async (t) => {
          if (t.isFreeMode) return true;
          if (!t.audio) return false;
          try {
            const r = await fetch(t.audio, { method: 'HEAD', cache: 'no-cache' });
            const tipo = r.headers.get('content-type') || '';
            return r.ok && !/text\/html/i.test(tipo);
          } catch (_) { return false; }
        }));
        tracks = tracks.filter((_, i) => ok[i]);
      }
      // Sem nenhuma música com áudio disponível, o jogo continua jogável com o Ritmo Livre
      if (!tracks.length) tracks.push(Object.assign({}, FREE_MODE_TRACK));
      cachedManifest = tracks;
      manifestPromise = null;
      return tracks;
    })();

    return manifestPromise.then((list) => list.slice());
  }

  function normalizeChart(raw, fallbackTrack) {
    const fallbackBpm = (fallbackTrack && fallbackTrack.bpm) || 120;
    const bpm = Number(raw && raw.bpm) > 0 ? Number(raw.bpm) : fallbackBpm;
    const tempoChanges = Array.isArray(raw && raw.tempoChanges) && raw.tempoChanges.length
      ? raw.tempoChanges
          .map((tc) => ({
            timeMs: Math.max(0, Number(tc.timeMs) || 0),
            bpm: Number(tc.bpm) > 0 ? Number(tc.bpm) : bpm
          }))
          .sort((a, b) => a.timeMs - b.timeMs)
      : [{ timeMs: 0, bpm }];

    const powerPhrases = Array.isArray(raw && raw.powerPhrases)
      ? raw.powerPhrases
          .map((p, idx) => ({
            id: Number(p.id) || (idx + 1),
            startMs: Number(p.startMs) || 0,
            endMs: Number(p.endMs) || 0
          }))
          .filter((p) => p.endMs >= p.startMs)
          .sort((a, b) => a.startMs - b.startMs)
      : [];

    const rawNotes = Array.isArray(raw && raw.notes) ? raw.notes : [];
    const notes = rawNotes
      .map((n) => ({
        time: Math.max(0, Math.round(Number(n.time) || 0)),
        lane: clamp(Math.round(Number(n.lane) || 0), 0, 2),
        duration: Math.max(0, Math.round(Number(n.duration) || 0))
      }))
      .sort((a, b) => a.time - b.time || a.lane - b.lane);

    const overrides = Object.assign(
      { iniciante: null, artesao: null, mestre: null },
      (raw && raw.overrides && typeof raw.overrides === 'object') ? raw.overrides : {}
    );

    const endTimeMs = (raw && raw.endTimeMs !== null && raw.endTimeMs !== undefined && Number(raw.endTimeMs) > 0)
      ? Math.round(Number(raw.endTimeMs))
      : null;

    return {
      version: Number(raw && raw.version) || 1,
      id: String((raw && raw.id) || (fallbackTrack && fallbackTrack.id) || 'custom'),
      bpm,
      offsetMs: Number(raw && raw.offsetMs) || 0,
      endTimeMs,
      previewStart: raw && raw.previewStart !== undefined
        ? Math.max(0, Number(raw.previewStart) || 0)
        : (fallbackTrack ? fallbackTrack.previewStart : 0),
      previewDuration: raw && raw.previewDuration !== undefined
        ? Math.max(4, Number(raw.previewDuration) || 16)
        : (fallbackTrack ? fallbackTrack.previewDuration : 16),
      tempoChanges,
      powerPhrases,
      notes,
      overrides
    };
  }

  async function loadChart(track, forceReload) {
    if (!track || track.isFreeMode || !track.chart) return null;
    if (!forceReload && chartCache.has(track.id)) {
      return chartCache.get(track.id);
    }
    if (!forceReload && chartPromises.has(track.id)) {
      return chartPromises.get(track.id);
    }

    const p = (async () => {
      const res = await fetch(track.chart, { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`Não foi possível carregar o chart (${res.status})`);
      }
      const data = await res.json();
      const normalized = normalizeChart(data, track);
      chartCache.set(track.id, normalized);
      chartPromises.delete(track.id);
      return normalized;
    })().catch((err) => {
      chartPromises.delete(track.id);
      throw err;
    });

    chartPromises.set(track.id, p);
    return p;
  }

  function clearChartCache(trackId) {
    if (trackId) {
      chartCache.delete(trackId);
      chartPromises.delete(trackId);
    } else {
      chartCache.clear();
      chartPromises.clear();
    }
  }

  /**
   * Calcula o peso musical de uma nota (cabeças de compasso e tempos fortes têm prioridade
   * sobre ornamentos rápidos ao reduzir densidade para Iniciante/Artesão).
   */
  function computeMusicalPriority(note, tempoChanges, defaultBpm) {
    let score = 0;
    if (note.duration >= 450) score += 4.0;
    else if (note.duration >= SUSTAIN_MIN_DURATION_MS) score += 2.5;

    // Encontra o segmento de tempo ativo para a nota
    let seg = { timeMs: 0, bpm: defaultBpm || 120 };
    if (tempoChanges && tempoChanges.length) {
      for (let i = tempoChanges.length - 1; i >= 0; i--) {
        if (tempoChanges[i].timeMs <= note.time) {
          seg = tempoChanges[i];
          break;
        }
      }
    }
    const beatMs = 60000 / Math.max(30, seg.bpm);
    const relBeats = (note.time - seg.timeMs) / beatMs;
    const distToBeat = Math.abs(relBeats - Math.round(relBeats));
    const distToHalf = Math.abs(relBeats * 2 - Math.round(relBeats * 2));

    if (distToBeat <= 0.12) {
      const nearestBeat = Math.round(relBeats);
      // Tempo 1 do compasso (forte) > tempos 2/3/4
      score += (nearestBeat % 4 === 0) ? 3.5 : (nearestBeat % 2 === 0 ? 2.6 : 2.0);
    } else if (distToHalf <= 0.14) {
      score += 1.0; // Colcheia
    } else {
      score += 0.2; // Semicolcheia / ornamento
    }
    return score;
  }

  /**
   * Aplica redução automática de densidade e guarda física ESP32 para um nível.
   * Mantém sobrescritas manuais (chart.overrides[diffId]) quando preenchidas.
   */
  function buildDifficultyChart(chart, difficultyId) {
    const profile = DIFFICULTY_PROFILES[difficultyId] || DIFFICULTY_PROFILES.artesao;
    if (!chart) {
      return {
        notes: [],
        phraseStats: Object.create(null),
        profile,
        stats: { total: 0, sustains: 0, phrases: 0 }
      };
    }

    const hasManualOverride = Boolean(
      chart.overrides &&
      Array.isArray(chart.overrides[profile.id]) &&
      chart.overrides[profile.id].length > 0
    );

    const rawSource = hasManualOverride ? chart.overrides[profile.id] : (chart.notes || []);
    const sorted = rawSource
      .map((n) => ({
        time: Math.max(0, Math.round(Number(n.time) || 0)),
        lane: clamp(Math.round(Number(n.lane) || 0), 0, 2),
        duration: Math.max(0, Math.round(Number(n.duration) || 0))
      }))
      .sort((a, b) => a.time - b.time || a.lane - b.lane);

    // Em overrides manuais, aplica apenas guarda física mínima do ESP32.
    // Na derivação automática, combina o piso físico (Seção 5.2) com uma fração do BPM
    // para que Iniciante, Artesão e Mestre tenham progressão clara tanto em músicas lentas quanto rápidas.
    const baseBeatMs = 60000 / Math.max(40, Number(chart.bpm) || 120);
    const minSameLane = hasManualOverride
      ? ESP32_MIN_SAME_LANE_MS
      : Math.max(
          ESP32_MIN_SAME_LANE_MS,
          profile.minSameLaneMs,
          profile.id === 'iniciante' ? Math.min(720, Math.round(baseBeatMs * 1.45)) : 0
        );
    const minAnyLane = hasManualOverride
      ? ESP32_MIN_ANY_LANE_MS
      : Math.max(
          ESP32_MIN_ANY_LANE_MS,
          profile.minAnyLaneMs,
          profile.id === 'iniciante' ? Math.min(620, Math.round(baseBeatMs * 1.18)) : 0
        );
    const minSustain = hasManualOverride ? SUSTAIN_MIN_DURATION_MS : profile.minSustainMs;

    // 1. Deduplicação de acordes simultâneos (< 25ms) mantendo maior prioridade / maior sustain
    const deduped = [];
    for (let i = 0; i < sorted.length; i++) {
      const cand = sorted[i];
      if (deduped.length > 0 && Math.abs(cand.time - deduped[deduped.length - 1].time) < 25) {
        const prev = deduped[deduped.length - 1];
        if (cand.duration > prev.duration || (cand.duration === prev.duration && cand.lane > prev.lane)) {
          deduped[deduped.length - 1] = cand;
        }
      } else {
        deduped.push(cand);
      }
    }

    // 2. Seleção com lookahead musical: se duas notas competem na janela mínima,
    // prioriza cabeça de compasso/tempo forte ou nota longa
    const selected = [];
    const lastLaneTime = [-99999, -99999, -99999];
    let lastAnyTime = -99999;
    let activeSustainEnd = -99999;
    let consecutiveFastCount = 0;

    for (let i = 0; i < deduped.length; i++) {
      const n = deduped[i];

      // Em Iniciante, evita colocar outra nota no meio de um sustain ativo
      if (!hasManualOverride && profile.id === 'iniciante' && n.time < activeSustainEnd + 150) {
        continue;
      }

      // Em Artesão, quebra rajadas longas de colcheias/semicolcheias mantendo riffs curtos de 2 notas
      const isFastGap = (n.time - lastAnyTime) < Math.max(260, baseBeatMs * 0.62);
      if (!hasManualOverride && profile.id === 'artesao' && isFastGap && consecutiveFastCount >= 1 && n.duration < minSustain) {
        consecutiveFastCount = 0;
        continue;
      }

      const fitsAny = (n.time - lastAnyTime) >= minAnyLane;
      const fitsSame = (n.time - lastLaneTime[n.lane]) >= minSameLane;

      if (!fitsAny || !fitsSame) {
        // Permite substituir a última nota escolhida caso a nova tenha peso musical bem superior
        // e ainda respeite o espaço em relação à penúltima nota
        if (!hasManualOverride && selected.length > 0) {
          const prev = selected[selected.length - 1];
          const prevScore = computeMusicalPriority(prev, chart.tempoChanges, chart.bpm);
          const curScore = computeMusicalPriority(n, chart.tempoChanges, chart.bpm);
          const prevPrevTime = selected.length > 1 ? selected[selected.length - 2].time : -99999;
          if (curScore > prevScore + 0.9 && (n.time - prevPrevTime) >= minAnyLane) {
            selected[selected.length - 1] = {
              time: n.time,
              lane: n.lane,
              duration: n.duration >= minSustain ? n.duration : 0
            };
            lastAnyTime = n.time;
            // Recalcula lastLaneTime de forma segura
            lastLaneTime[0] = -99999; lastLaneTime[1] = -99999; lastLaneTime[2] = -99999;
            for (let k = Math.max(0, selected.length - 12); k < selected.length; k++) {
              lastLaneTime[selected[k].lane] = selected[k].time;
            }
            if (selected[selected.length - 1].duration >= minSustain) {
              activeSustainEnd = n.time + selected[selected.length - 1].duration;
            }
          }
        }
        continue;
      }

      const dur = n.duration >= minSustain ? n.duration : 0;
      consecutiveFastCount = isFastGap ? (consecutiveFastCount + 1) : 0;
      selected.push({ time: n.time, lane: n.lane, duration: dur });
      lastAnyTime = n.time;
      lastLaneTime[n.lane] = n.time;
      if (dur >= minSustain) {
        activeSustainEnd = Math.max(activeSustainEnd, n.time + dur);
      }
    }

    // 2b. Ordem do tear: pedal esquerdo → batente → pedal direito → batente (como no tear de verdade).
    // O ritmo da música é mantido; só a trilha de cada nota segue o ciclo.
    for (let i = 0; i < selected.length; i++) selected[i].lane = LOOM_CYCLE[i % LOOM_CYCLE.length];

    // 3. Recorte ergonômico de caudas (evita que sustain encoste na próxima nota da mesma trilha)
    for (let i = 0; i < selected.length; i++) {
      const cur = selected[i];
      if (cur.duration < SUSTAIN_MIN_DURATION_MS) {
        cur.duration = 0;
        continue;
      }
      for (let j = i + 1; j < selected.length; j++) {
        const nxt = selected[j];
        if (nxt.lane === cur.lane) {
          const maxDur = nxt.time - cur.time - 170;
          cur.duration = maxDur >= SUSTAIN_MIN_DURATION_MS ? Math.min(cur.duration, maxDur) : 0;
          break;
        }
        if (profile.id === 'iniciante') {
          const maxAny = nxt.time - cur.time - 150;
          cur.duration = maxAny >= minSustain ? Math.min(cur.duration, maxAny) : 0;
          break;
        }
      }
    }

    // 4. Atribuição de frases de Tear Power (usa powerPhrases do chart ou gera fallback automático)
    const phrases = (chart.powerPhrases && chart.powerPhrases.length)
      ? chart.powerPhrases
      : buildFallbackPowerPhrases(selected);

    const phraseStats = Object.create(null);
    let sustainCount = 0;

    const runtimeNotes = selected.map((n, idx) => {
      let phraseId = 0;
      for (let p = 0; p < phrases.length; p++) {
        const ph = phrases[p];
        if (n.time >= ph.startMs - 25 && n.time <= ph.endMs + 25) {
          phraseId = ph.id;
          break;
        }
      }
      if (phraseId) {
        if (!phraseStats[phraseId]) {
          phraseStats[phraseId] = { total: 0, hits: 0, failed: false };
        }
        phraseStats[phraseId].total++;
      }

      const isSustain = n.duration >= SUSTAIN_MIN_DURATION_MS;
      if (isSustain) sustainCount++;

      return {
        id: idx + 1,
        time: n.time,
        lane: n.lane,
        duration: isSustain ? n.duration : 0,
        endTime: n.time + (isSustain ? n.duration : 0),
        isSustain,
        hit: false,
        missed: false,
        holding: false,
        holdCompleted: false,
        holdReleasedEarly: false,
        holdProgressMs: 0,
        sustainScoreCarry: 0,
        sustainSparkTimer: 0,
        phraseId
      };
    });

    return {
      notes: runtimeNotes,
      phraseStats,
      profile,
      stats: {
        total: runtimeNotes.length,
        sustains: sustainCount,
        phrases: Object.keys(phraseStats).length
      }
    };
  }

  function buildFallbackPowerPhrases(notes) {
    if (!notes || notes.length < 12) return [];
    const phrases = [];
    let nextStartMs = 18000;
    let id = 1;
    for (let i = 0; i < notes.length; i++) {
      if (notes[i].time >= nextStartMs) {
        const endIdx = Math.min(notes.length - 1, i + 5);
        phrases.push({
          id: id++,
          startMs: notes[i].time,
          endMs: notes[endIdx].time + (notes[endIdx].duration || 0)
        });
        nextStartMs = notes[endIdx].time + 20000;
        i = endIdx;
      }
    }
    return phrases;
  }

  /**
   * Constrói grade de batidas (beat grid) acompanhando tempoChanges da faixa
   * para desenho das linhas horizontais na pista rítmica.
   */
  function buildBeatGrid(chart, endTimeMs) {
    const defaultBpm = (chart && chart.bpm) || 120;
    const changes = (chart && Array.isArray(chart.tempoChanges) && chart.tempoChanges.length)
      ? chart.tempoChanges.slice().sort((a, b) => a.timeMs - b.timeMs)
      : [{ timeMs: 0, bpm: defaultBpm }];

    const maxTime = Math.max(10000, (Number(endTimeMs) || 180000) + 4000);
    const grid = [];

    // Adiciona batidas de lead-in negativas antes de t=0 para a pista já nascer com grade contínua
    const firstBeatMs = 60000 / Math.max(30, changes[0].bpm);
    for (let b = -8; b < 0; b++) {
      grid.push({
        timeMs: changes[0].timeMs + b * firstBeatMs,
        isBar: ((b % 4) + 4) % 4 === 0,
        bpm: changes[0].bpm
      });
    }

    for (let s = 0; s < changes.length; s++) {
      const seg = changes[s];
      const segEnd = (s + 1 < changes.length) ? Math.min(maxTime, changes[s + 1].timeMs) : maxTime;
      const beatMs = 60000 / Math.max(30, seg.bpm);
      let beatIdx = 0;
      let t = seg.timeMs;
      while (t < segEnd - 1) {
        grid.push({
          timeMs: t,
          isBar: beatIdx % 4 === 0,
          bpm: seg.bpm
        });
        beatIdx++;
        t = seg.timeMs + beatIdx * beatMs;
      }
    }
    return grid;
  }

  // ---------- Persistência local de recordes por música & dificuldade ----------
  function readAllRecords() {
    try {
      const raw = localStorage.getItem(RECORDS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function getTrackRecord(trackId, diffId) {
    if (!trackId || !diffId) return null;
    const all = readAllRecords();
    return all[`${trackId}::${diffId}`] || null;
  }

  function getBestTrackRecord(trackId) {
    if (!trackId) return null;
    const all = readAllRecords();
    let best = null;
    ['iniciante', 'artesao', 'mestre'].forEach((d) => {
      const rec = all[`${trackId}::${d}`];
      if (rec && (!best || rec.score > best.score)) {
        best = Object.assign({ diffId: d }, rec);
      }
    });
    return best;
  }

  function saveTrackRecord(trackId, diffId, stats) {
    if (!trackId || !diffId || !stats) return { isNewBest: false, best: null };
    const all = readAllRecords();
    const key = `${trackId}::${diffId}`;
    const prev = all[key] || null;
    const score = Math.round(Number(stats.score) || 0);
    const isNewBest = !prev || score > (prev.score || 0);
    if (isNewBest) {
      all[key] = {
        score,
        accuracy: Math.round(Number(stats.accuracy) || 0),
        rank: stats.rank || 'C',
        maxCombo: Math.round(Number(stats.maxCombo) || 0),
        updatedAt: Date.now()
      };
      try {
        localStorage.setItem(RECORDS_KEY, JSON.stringify(all));
      } catch (_) {}
    }
    return { isNewBest, best: all[key] };
  }

  window.TearHeroTracks = {
    FREE_MODE_TRACK,
    DIFFICULTY_PROFILES,
    ESP32_MIN_SAME_LANE_MS,
    ESP32_MIN_ANY_LANE_MS,
    SUSTAIN_MIN_DURATION_MS,
    loadManifest,
    loadChart,
    clearChartCache,
    normalizeChart,
    buildDifficultyChart,
    buildBeatGrid,
    formatDuration,
    formatTimeMs,
    renderStars,
    getTrackInitials,
    getTrackRecord,
    getBestTrackRecord,
    saveTrackRecord
  };
})();
