/**
 * PROJETO TEAR – RAÍZES DO TEAR
 * Integração de Hardware e Simulação Virtual:
 *   1. Web Serial API (USB direto no navegador via HTTPS/Netlify ou localhost — sem Python)
 *   2. Modo Virtual (botões interativos na tela + atalhos 1/A, 2/S, 3/D)
 *   3. WebSocket local (fallback opcional para bridge_serial_ws.py em localhost)
 *
 * Eventos suportados:
 * - pedal_esq (press/release) -> Quadro 1 / Abertura da cala + naveta
 * - batente   (press/release) -> Batida do pente / Compactação da trama + 1 passada
 * - pedal_dir (press/release) -> Quadro 2 / Troca da cala + retorno da naveta
 */

(function () {
  const isHttps = typeof window !== 'undefined' && window.location && window.location.protocol === 'https:';
  const WS_HOST = (typeof window !== 'undefined' && window.location && window.location.hostname) ? window.location.hostname : 'localhost';
  const isLocalHost = WS_HOST === 'localhost' || WS_HOST === '127.0.0.1' || WS_HOST === '';
  const WS_URL = 'ws://' + (WS_HOST || 'localhost') + ':8765';
  const supportsWebSerial = typeof navigator !== 'undefined' && 'serial' in navigator;

  let ws = null;
  let reconnectInterval = 4000;
  let reconnectTimer = null;

  // Estado da conexão Web Serial
  let serialPort = null;
  let serialReader = null;
  let serialReadableClosed = null;
  let serialStopping = false;

  // Estado do hardware / simulação
  const NOME_ACAO = { pedal_esq: 'pedal esquerdo', batente_1: 'batente', pedal_dir: 'pedal direito', batente_2: 'batente' };
  const NEXT_ACTION = { pedal_esq: 'batente_1', batente_1: 'pedal_dir', pedal_dir: 'batente_2', batente_2: 'pedal_esq' };

  const hwState = {
    mode: 'virtual', // 'virtual' | 'serial' | 'ws'
    connected: false,
    pedal_esq: false,
    pedal_dir: false,
    batente: false,
    expectedAction: 'pedal_esq'
  };

  // Interceptor opcional (usado pelo modo TearHero para consumir eventos de sensores sem duplicar conexões)
  let inputInterceptor = null;
  let savedGuide = { text: 'Clique nos botões ou use 1, 2, 3 para simular', color: '#f39c12' };

  // Criação do painel HUD no canto inferior direito
  function createHardwareHUD() {
    if (document.getElementById('hw-status-badge')) return;

    const badge = document.createElement('div');
    badge.id = 'hw-status-badge';
    badge.className = 'glass';
    badge.setAttribute('role', 'region');
    badge.setAttribute('aria-label', 'Controle do tear pelos pedais');
    badge.innerHTML = `
      <div class="hw-top">
        <span class="hw-title"><span id="hw-dot" class="hw-dot"></span>Pedais do tear</span>
        <span id="hw-status-text" class="hw-mode">Modo virtual</span>
        <button id="hw-min" class="x hw-min" type="button" aria-label="Recolher controle dos pedais" aria-expanded="true">–</button>
      </div>
      <div class="hw-body">
        <div class="hw-actions">
          ${supportsWebSerial
            ? `<button id="hw-serial-btn" class="hw-btn" type="button" title="Conectar o ESP32 pela porta USB (Chrome ou Edge)">Conectar USB</button>`
            : `<span class="hw-nousb" title="Use Chrome ou Edge no computador para conectar o ESP32 via USB">USB: use Chrome ou Edge</span>`}
          <button id="hw-auto-btn" class="hw-btn ghost" type="button" hidden title="Voltar à tecelagem automática">▶ Automático</button>
        </div>
        <div id="hw-sensors-indicators" class="hw-keys">
          <button id="hw-led-pedal-esq" class="hw-key" type="button" data-sensor="pedal_esq" title="Pedal esquerdo (tecla 1 ou A)"><b>Pedal esq</b><small>1 · A</small></button>
          <button id="hw-led-batente" class="hw-key" type="button" data-sensor="batente" title="Batente (tecla 2 ou S)"><b>Batente</b><small>2 · S</small></button>
          <button id="hw-led-pedal-dir" class="hw-key" type="button" data-sensor="pedal_dir" title="Pedal direito (tecla 3 ou D)"><b>Pedal dir</b><small>3 · D</small></button>
        </div>
        <div id="hw-guide" class="hw-guide">Clique nos botões ou use 1, 2 e 3</div>
      </div>
    `;
    document.body.appendChild(badge);

    const minBtn = document.getElementById('hw-min');
    const setMin = (min) => {
      badge.classList.toggle('min', min);
      minBtn.textContent = min ? '+' : '–';
      minBtn.setAttribute('aria-expanded', String(!min));
      minBtn.setAttribute('aria-label', min ? 'Expandir controle dos pedais' : 'Recolher controle dos pedais');
      try { localStorage.setItem('tear.hwMin', min ? '1' : '0'); } catch (_) {}
    };
    let startMin = window.innerWidth < 900;
    try { const v = localStorage.getItem('tear.hwMin'); if (v !== null) startMin = v === '1'; } catch (_) {}
    setMin(startMin);
    minBtn.addEventListener('click', () => setMin(!badge.classList.contains('min')));
    window.tearHW = Object.assign(window.tearHW || {}, { expand(){ setMin(false); } });

    // Eventos do botão Web Serial
    const serialBtn = document.getElementById('hw-serial-btn');
    if (serialBtn) {
      serialBtn.addEventListener('click', () => {
        if (serialPort) {
          disconnectWebSerial();
        } else {
          connectWebSerial();
        }
      });
    }

    // Botão para voltar ao modo automático
    const autoBtn = document.getElementById('hw-auto-btn');
    if (autoBtn) {
      autoBtn.addEventListener('click', () => {
        if (window.loomHardware) {
          window.loomHardware.hardwareActive = false;
          window.loomHardware.playing = true;
        }
        setGuideText('Modo automático retomado', '#2ecc71');
        updateHUD();
      });
    }

    // Eventos de clique/toque nos botões virtuais (Modo Virtual)
    const sensorButtons = badge.querySelectorAll('button[data-sensor]');
    sensorButtons.forEach((btn) => {
      const sensor = btn.getAttribute('data-sensor');
      let releaseTimer = null;

      const triggerPress = (e) => {
        e.preventDefault();
        if (releaseTimer) clearTimeout(releaseTimer);
        handleHardwareEvent({ sensor, action: 'press' });
      };

      const triggerRelease = () => {
        if (releaseTimer) clearTimeout(releaseTimer);
        releaseTimer = setTimeout(() => {
          handleHardwareEvent({ sensor, action: 'release' });
        }, 140);
      };

      btn.addEventListener('pointerdown', triggerPress);
      btn.addEventListener('pointerup', triggerRelease);
      btn.addEventListener('pointerleave', () => {
        if (hwState[sensor]) triggerRelease();
      });
      // Suporte via teclado / acessibilidade (Enter / Space focado no botão)
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleHardwareEvent({ sensor, action: 'press' });
          setTimeout(() => handleHardwareEvent({ sensor, action: 'release' }), 180);
        }
      });
    });
  }

  function updateHUD() {
    const dot = document.getElementById('hw-dot');
    const text = document.getElementById('hw-status-text');
    const serialBtn = document.getElementById('hw-serial-btn');
    const autoBtn = document.getElementById('hw-auto-btn');
    if (!dot || !text) return;

    const live = hwState.connected && (hwState.mode === 'serial' || hwState.mode === 'ws');
    dot.classList.toggle('on', live);
    text.textContent = hwState.mode === 'serial' && live ? 'ESP32 via USB' : hwState.mode === 'ws' && live ? 'ESP32 via ponte Python' : 'Modo virtual';
    if (serialBtn){
      const on = hwState.mode === 'serial' && live;
      serialBtn.textContent = on ? 'Desconectar USB' : 'Conectar USB';
      serialBtn.classList.toggle('danger', on);
    }
    const badge = document.getElementById('hw-status-badge');
    if (badge) badge.classList.toggle('hero-mode', Boolean(inputInterceptor));
    if (autoBtn) {
      const isManual = Boolean(window.loomHardware && window.loomHardware.hardwareActive) && !inputInterceptor;
      autoBtn.hidden = !isManual;
    }

    const setLed = (id, active, isExpected, sensorKey) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('active', !!active);
      el.classList.toggle('next', !active && !!isExpected && !inputInterceptor);
    };
    const exp = hwState.expectedAction;
    setLed('hw-led-pedal-esq', hwState.pedal_esq, exp === 'pedal_esq', 'pedal_esq');
    setLed('hw-led-batente', hwState.batente, exp === 'batente_1' || exp === 'batente_2', 'batente');
    setLed('hw-led-pedal-dir', hwState.pedal_dir, exp === 'pedal_dir', 'pedal_dir');
  }

  function setGuideText(msg, tone) {
    const guide = document.getElementById('hw-guide');
    if (!guide) return;
    guide.textContent = msg;
    guide.dataset.actionSet = 'true';
    guide.dataset.tone = tone === '#2ecc71' ? 'ok' : tone === '#e74c3c' ? 'err' : tone ? 'info' : '';
  }

  // Interpolação suave para transicionar o progresso T da animação
  let animFrameId = null;

  function smoothTransitionToT(goalT, durationMs = 300) {
    return new Promise((resolve) => {
      if (!window.loomHardware) { resolve(); return; }

      const startT = window.loomHardware.T;
      const startTime = performance.now();

      if (animFrameId) cancelAnimationFrame(animFrameId);

      function stepAnim(now) {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const ease = progress < 0.5 ? 2 * progress * progress : -1 + (4 - 2 * progress) * progress;

        window.loomHardware.T = startT + (goalT - startT) * ease;

        if (progress < 1) {
          animFrameId = requestAnimationFrame(stepAnim);
        } else {
          window.loomHardware.T = goalT;
          animFrameId = null;
          resolve();
        }
      }

      animFrameId = requestAnimationFrame(stepAnim);
    });
  }

  // Tratador unificado de eventos (USB Serial, WebSocket ou Modo Virtual)
  async function handleHardwareEvent(data) {
    const { sensor, action } = data;
    const isPressed = action === 'press';

    if (sensor === 'pedal_esq') hwState.pedal_esq = isPressed;
    if (sensor === 'pedal_dir') hwState.pedal_dir = isPressed;
    if (sensor === 'batente')   hwState.batente = isPressed;
    updateHUD();

    // Se houver um interceptor ativo (ex.: TearHero), encaminha o evento sem alterar a máquina de estados manual
    if (typeof inputInterceptor === 'function') {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      try {
        inputInterceptor({
          sensor,
          action,
          timestamp: performance.now(),
          state: { ...hwState }
        });
      } catch (err) {
        console.error('[TEAR HARDWARE INTERCEPTOR]', err);
      }
      return;
    }

    if (!isPressed) return; // Apenas atua no acionamento (press)

    // Avalia a ação contra o ciclo esperado e avisa a página (evento 'tear:acao')
    const expected = hwState.expectedAction;
    const expSensor = expected.startsWith('batente') ? 'batente' : expected;
    const ok = sensor === expSensor;
    const passada = ok && sensor === 'batente';
    window.dispatchEvent(new CustomEvent('tear:acao', { detail: { sensor, ok, passada, expected: expSensor, modo: hwState.mode } }));
    // A sequência lógica avança na hora do acionamento (não espera a animação terminar):
    // pedal esq → batente → pedal dir → batente. Acionamento fora da ordem não avança.
    if (ok) hwState.expectedAction = NEXT_ACTION[expected] || 'pedal_esq';
    updateHUD();
    if (!ok) {
      // Fora da ordem: o tear segue o que foi acionado e a sequência se ajusta
      if (sensor === 'pedal_esq') hwState.expectedAction = 'batente_1';
      else if (sensor === 'pedal_dir') hwState.expectedAction = 'batente_2';
      updateHUD();
    }

    // Ativa o modo manual no tear e para a animação contínua automática
    if (window.loomHardware) {
      window.loomHardware.hardwareActive = true;
      if (window.loomHardware.playing) {
        window.loomHardware.playing = false;
      }
    }
    updateHUD();

    const currentT = window.loomHardware ? window.loomHardware.T : 0;
    let basePick = Math.floor(currentT);
    const frac = currentT - basePick;

    if (sensor === 'pedal_esq') {
      // Pedal Esquerdo: associado à cala par (Quadro 1 desce, Quadro 2 sobe)
      let targetPick = (basePick % 2 === 0) ? basePick : basePick + 1;
      if (targetPick === basePick && frac > 0.5) {
        targetPick += 2;
      }

      if (window.loomHardware && window.loomHardware.flashPedal) {
        window.loomHardware.flashPedal(0);
      }

      setGuideText('Pedal Esq: Abrindo cala...');
      await smoothTransitionToT(targetPick + 0.22, 220);

      updateHUD();
      setGuideText('Naveta passou! Agora: batente');
      await smoothTransitionToT(targetPick + 0.50, 280);
    }
    else if (sensor === 'batente') {
      // Batente: compacta a trama e avança o tecido
      let targetPick = basePick;
      if (frac > 0.85) {
        targetPick += 1;
      }

      if (window.loomHardware && window.loomHardware.flashBeater) {
        window.loomHardware.flashBeater();
      }

      setGuideText('Batente: Compactando a trama...');
      await smoothTransitionToT(targetPick + 0.75, 180);

      await smoothTransitionToT(targetPick + 1.00, 200);

      setGuideText('Passada registrada! Agora: ' + NOME_ACAO[hwState.expectedAction], '#2ecc71');
      updateHUD();
    }
    else if (sensor === 'pedal_dir') {
      // Pedal Direito: associado à cala ímpar (Quadro 2 desce, Quadro 1 sobe)
      let targetPick = (basePick % 2 !== 0) ? basePick : basePick + 1;
      if (targetPick === basePick && frac > 0.5) {
        targetPick += 2;
      }

      if (window.loomHardware && window.loomHardware.flashPedal) {
        window.loomHardware.flashPedal(1);
      }

      setGuideText('Pedal Dir: Trocando a cala...');
      await smoothTransitionToT(targetPick + 0.22, 220);

      updateHUD();
      setGuideText('Naveta voltou! Agora: batente');
      await smoothTransitionToT(targetPick + 0.50, 280);
    }
  }

  // ==========================================================
  // 1. WEB SERIAL API (USB direto no navegador, sem Python)
  // ==========================================================
  function processIncomingLine(rawLine) {
    const line = rawLine.trim();
    if (!line) return;
    try {
      const payload = JSON.parse(line);
      if (payload.sensor && payload.action) {
        handleHardwareEvent(payload);
      } else if (payload.event) {
        console.log('[USB SERIAL INFO]', payload.message || payload.event);
      }
    } catch (e) {
      // Ignora linhas de boot do ESP32 ou logs não-JSON
    }
  }

  async function connectWebSerial() {
    if (!supportsWebSerial) return;

    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });

      serialPort = port;
      serialStopping = false;

      // Encerra eventual WebSocket local se estiver usando USB direto
      if (ws) {
        try { ws.close(); } catch (_) {}
      }

      hwState.mode = 'serial';
      hwState.connected = true;
      updateHUD();
      setGuideText('ESP32 conectado! Pise no Pedal Esquerdo', '#2ecc71');

      const textDecoder = new TextDecoderStream();
      serialReadableClosed = port.readable.pipeTo(textDecoder.writable);
      serialReader = textDecoder.readable.getReader();

      let buffer = '';
      while (!serialStopping) {
        const { value, done } = await serialReader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop(); // Mantém trecho incompleto para o próximo chunk
          for (const line of lines) {
            processIncomingLine(line);
          }
        }
      }
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        // Usuário cancelou a seleção da porta serial
        return;
      }
      console.error('[WEB SERIAL]', err);
      const busy = err && (err.name === 'NetworkError' || err.name === 'InvalidStateError');
      setGuideText(
        busy ? 'Porta USB ocupada (feche IDE/Python)' : 'Erro ao conectar na porta USB',
        '#e74c3c'
      );
      await disconnectWebSerial(true);
    }
  }

  async function disconnectWebSerial(keepGuide = false) {
    serialStopping = true;
    try {
      if (serialReader) {
        await serialReader.cancel();
        serialReader.releaseLock();
        serialReader = null;
      }
    } catch (_) {}

    try {
      if (serialReadableClosed) {
        await serialReadableClosed.catch(() => {});
        serialReadableClosed = null;
      }
    } catch (_) {}

    try {
      if (serialPort) {
        await serialPort.close();
        serialPort = null;
      }
    } catch (_) {
      serialPort = null;
    }

    hwState.mode = 'virtual';
    hwState.connected = false;
    updateHUD();
    if (!keepGuide) {
      setGuideText('USB desconectado. Modo Virtual ativo.');
    }
  }

  if (supportsWebSerial) {
    navigator.serial.addEventListener('disconnect', (event) => {
      if (serialPort && event.target === serialPort) {
        disconnectWebSerial();
      }
    });
  }

  // ==========================================================
  // 2. WEBSOCKET LOCAL (Fallback opcional para localhost)
  // ==========================================================
  function connectWebSocket() {
    // Em HTTPS (ex.: Netlify), navegadores bloqueiam ws:// inseguro (Mixed Content).
    // Nesses ambientes usamos Web Serial API e o Modo Virtual.
    if (isHttps || !isLocalHost || serialPort) return;

    try {
      ws = new WebSocket(WS_URL);

      ws.onopen = function () {
        if (serialPort) { ws.close(); return; }
        hwState.mode = 'ws';
        hwState.connected = true;
        updateHUD();
        setGuideText('Bridge Python conectado! Pise no Pedal Esq', '#2ecc71');
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
      };

      ws.onmessage = function (event) {
        processIncomingLine(event.data);
      };

      ws.onclose = function () {
        if (hwState.mode === 'ws') {
          hwState.mode = 'virtual';
          hwState.connected = false;
          updateHUD();
        }
        scheduleReconnect();
      };

      ws.onerror = function () {
        if (ws && ws.readyState !== WebSocket.CLOSED) {
          ws.close();
        }
      };
    } catch (_) {
      scheduleReconnect();
    }
  }

  function scheduleReconnect() {
    if (isHttps || !isLocalHost || serialPort) return;
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWebSocket();
      }, reconnectInterval);
    }
  }

  // ==========================================================
  // 3. ATALHOS DE TECLADO PARA O MODO VIRTUAL
  // ==========================================================
  const KEY_TO_SENSOR = {
    '1': 'pedal_esq',
    'a': 'pedal_esq',
    '2': 'batente',
    's': 'batente',
    '3': 'pedal_dir',
    'd': 'pedal_dir'
  };

  function setupKeyboardControls() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;

      const sensor = KEY_TO_SENSOR[(e.key || '').toLowerCase()];
      if (!sensor) return;

      e.preventDefault();
      handleHardwareEvent({ sensor, action: 'press' });
    });

    window.addEventListener('keyup', (e) => {
      const sensor = KEY_TO_SENSOR[(e.key || '').toLowerCase()];
      if (!sensor) return;
      handleHardwareEvent({ sensor, action: 'release' });
    });
  }

  window.tearHW = Object.assign(window.tearHW || {}, {
    reset(){ hwState.expectedAction = 'pedal_esq'; hwState.pedal_esq = hwState.pedal_dir = hwState.batente = false; setGuideText('Comece pelo pedal esquerdo'); updateHUD(); },
    mode(){ return hwState.connected ? hwState.mode : 'virtual'; },
    refresh(){ updateHUD(); },
    guide(msg, tone){ setGuideText(msg, tone); }
  });

  // API pública do barramento de entrada (usada pelo TearHero e extensões futuras)
  window.loomHardwareInput = {
    setInterceptor(fn) {
      const guide = document.getElementById('hw-guide');
      if (typeof fn === 'function') {
        if (!inputInterceptor && guide) {
          savedGuide = { text: guide.textContent, color: guide.dataset.tone === 'ok' ? '#2ecc71' : guide.dataset.tone === 'err' ? '#e74c3c' : '' };
        }
        inputInterceptor = fn;
        if (animFrameId) {
          cancelAnimationFrame(animFrameId);
          animFrameId = null;
        }
      } else {
        inputInterceptor = null;
        if (guide && savedGuide) setGuideText(savedGuide.text, savedGuide.color);
      }
      updateHUD();
    },
    getInterceptor() {
      return inputInterceptor;
    },
    getState() {
      return { ...hwState };
    },
    setGuide(msg, color = '#74c0fc') {
      setGuideText(msg, color);
    },
    emit(sensor, action) {
      handleHardwareEvent({ sensor, action });
    }
  };

  function init() {
    createHardwareHUD();
    updateHUD();
    setupKeyboardControls();
    connectWebSocket();
  }

  let hwInitialized = false;
  function safeInit() {
    if (hwInitialized || !document.body) return;
    hwInitialized = true;
    init();
  }

  if (document.body) {
    safeInit();
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeInit);
  } else {
    safeInit();
  }
})();
