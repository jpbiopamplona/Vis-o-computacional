/**
 * PROJETO TEAR – RAÍZES DO TEAR
 * Integração de Hardware e Simulação Virtual:
 *   1. USB direto no navegador (Web Serial API, Chrome/Edge) — sem Python
 *   2. Bluetooth direto no navegador (Web Bluetooth, Chrome/Edge) — ESP32 "Tear-ESP32"
 *   3. Modo Virtual (botões na tela + atalhos 1/A, 2/S, 3/D)
 *   4. WebSocket local (ponte Python opcional, só em http://localhost)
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
  const supportsWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  let ws = null;
  let reconnectInterval = 4000;
  let reconnectTimer = null;

  // Estado da conexão Web Serial
  let serialPort = null;
  let serialReader = null;
  let serialStopping = false;

  // Estado do hardware / simulação
  const NOME_ACAO = { pedal_esq: 'pedal esquerdo', batente_1: 'batente', pedal_dir: 'pedal direito', batente_2: 'batente' };
  const NEXT_ACTION = { pedal_esq: 'batente_1', batente_1: 'pedal_dir', pedal_dir: 'batente_2', batente_2: 'pedal_esq' };

  const hwState = {
    mode: 'virtual', // 'virtual' | 'serial' | 'ble' | 'ws'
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
            ? `<button id="hw-serial-btn" class="hw-btn" type="button" title="Conectar o ESP32 pelo cabo USB">Conectar USB</button>`
            : ''}
          ${supportsWebBluetooth
            ? `<button id="hw-ble-btn" class="hw-btn" type="button" title="Conectar o ESP32 (Tear-ESP32) pelo Bluetooth">Conectar Bluetooth</button>`
            : ''}
          ${!supportsWebSerial && !supportsWebBluetooth
            ? `<span class="hw-nousb" title="O Firefox e o Safari não conectam com o ESP32">Para o ESP32, use Chrome ou Edge</span>`
            : ''}
          <button id="hw-auto-btn" class="hw-btn ghost" type="button" hidden title="Voltar à tecelagem automática">▶ Automático</button>
        </div>
        <div id="hw-sensors-indicators" class="hw-keys">
          <button id="hw-led-pedal-esq" class="hw-key" type="button" data-sensor="pedal_esq" title="Pedal esquerdo (tecla 1 ou A)"><b>Pedal esq</b><small>1 · A</small></button>
          <button id="hw-led-batente" class="hw-key" type="button" data-sensor="batente" title="Batente (tecla 2 ou S)"><b>Batente</b><small>2 · S</small></button>
          <button id="hw-led-pedal-dir" class="hw-key" type="button" data-sensor="pedal_dir" title="Pedal direito (tecla 3 ou D)"><b>Pedal dir</b><small>3 · D</small></button>
        </div>
        <div id="hw-guide" class="hw-guide">Clique nos botões ou use 1, 2 e 3</div>
        <div id="hw-diag" class="hw-diag" hidden></div>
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

    // Botões de conexão com o ESP32
    const serialBtn = document.getElementById('hw-serial-btn');
    if (serialBtn) {
      serialBtn.addEventListener('click', () => {
        if (serialPort) disconnectWebSerial();
        else connectWebSerial();
      });
    }
    const bleBtn = document.getElementById('hw-ble-btn');
    if (bleBtn) {
      bleBtn.addEventListener('click', () => {
        if (bleDevice) disconnectBluetooth();
        else connectBluetooth();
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
      let activePointerId = null;

      const triggerPress = (e) => {
        e.preventDefault();
        if (releaseTimer) {
          clearTimeout(releaseTimer);
          releaseTimer = null;
        }
        if (e.pointerId !== undefined) {
          activePointerId = e.pointerId;
          try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        }
        handleHardwareEvent({ sensor, action: 'press' });
      };

      const triggerRelease = (e) => {
        if (e && e.pointerId !== undefined && activePointerId !== null && e.pointerId !== activePointerId) {
          return;
        }
        if (e && e.pointerId !== undefined) {
          try {
            if (btn.hasPointerCapture && btn.hasPointerCapture(e.pointerId)) {
              btn.releasePointerCapture(e.pointerId);
            }
          } catch (_) {}
        }
        activePointerId = null;
        if (releaseTimer) {
          clearTimeout(releaseTimer);
          releaseTimer = null;
        }
        // Quando TearHero (inputInterceptor) está ativo, dispara release imediatamente para sustains precisos
        if (typeof inputInterceptor === 'function') {
          if (hwState[sensor]) handleHardwareEvent({ sensor, action: 'release' });
          return;
        }
        releaseTimer = setTimeout(() => {
          releaseTimer = null;
          handleHardwareEvent({ sensor, action: 'release' });
        }, 140);
      };

      btn.addEventListener('pointerdown', triggerPress);
      btn.addEventListener('pointerup', triggerRelease);
      btn.addEventListener('pointercancel', triggerRelease);
      btn.addEventListener('pointerleave', (e) => {
        if (activePointerId === null && hwState[sensor]) triggerRelease(e);
      });
      // Suporte via teclado / acessibilidade (Enter / Space focado no botão)
      btn.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          handleHardwareEvent({ sensor, action: 'press' });
          if (typeof inputInterceptor !== 'function') {
            setTimeout(() => handleHardwareEvent({ sensor, action: 'release' }), 180);
          }
        }
      });
      btn.addEventListener('keyup', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && typeof inputInterceptor === 'function') {
          e.preventDefault();
          if (hwState[sensor]) handleHardwareEvent({ sensor, action: 'release' });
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

    const live = hwState.connected && hwState.mode !== 'virtual';
    dot.classList.toggle('on', live);
    text.textContent = !live ? (hwState.mode === 'ble' ? 'Bluetooth: reconectando' : 'Modo virtual')
      : hwState.mode === 'serial' ? 'ESP32 via USB'
      : hwState.mode === 'ble' ? 'ESP32 via Bluetooth'
      : 'ESP32 via ponte Python';
    if (serialBtn){
      const on = hwState.mode === 'serial' && live;
      serialBtn.textContent = on ? 'Desconectar USB' : 'Conectar USB';
      serialBtn.classList.toggle('danger', on);
    }
    const bleBtn = document.getElementById('hw-ble-btn');
    if (bleBtn){
      const on = Boolean(bleDevice);
      bleBtn.textContent = on ? 'Desconectar Bluetooth' : 'Conectar Bluetooth';
      bleBtn.classList.toggle('danger', on);
    }
    if (typeof refreshDiag === 'function') refreshDiag();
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

    // Ordem do tear: pedal esquerdo → batente → pedal direito → batente → volta ao começo.
    // Cada pedal seguido do batente, na ordem, é uma passada. Fora da ordem não conta e não avança.
    const expected = hwState.expectedAction;
    const expSensor = expected.startsWith('batente') ? 'batente' : expected;
    const ok = sensor === expSensor;
    const passada = ok && sensor === 'batente';
    if (ok) hwState.expectedAction = NEXT_ACTION[expected] || 'pedal_esq';
    window.dispatchEvent(new CustomEvent('tear:acao', {
      detail: { sensor, ok, passada, expected: expSensor, passo: expected, proximo: hwState.expectedAction, modo: hwState.mode }
    }));
    updateHUD();
    const fim = (msgOk, tom) => {
      if (ok) setGuideText(msgOk, tom);
      else setGuideText('Fora da ordem. Agora: ' + NOME_ACAO[hwState.expectedAction], '#e74c3c');
    };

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
      fim('Naveta passou! Agora: batente');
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

      fim('Passada registrada! Agora: ' + NOME_ACAO[hwState.expectedAction], '#2ecc71');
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
      fim('Naveta voltou! Agora: batente');
      await smoothTransitionToT(targetPick + 0.50, 280);
    }
  }

  // ==========================================================
  // 1. CONEXÃO COM O ESP32: USB (Web Serial) e Bluetooth (Web Bluetooth)
  // ==========================================================
  // O firmware certo é firmware_esp32/firmware_esp32.ino. Ele manda uma linha JSON por evento e
  // responde "ping" com {"event":"hello",...}. Assim dá para dizer exatamente o que está errado.
  const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const NOME_SENSOR = { pedal_esq: 'pedal esq', pedal_dir: 'pedal dir', batente: 'batente' };

  // diagnóstico do que chega do ESP32
  const diag = { linhas: 0, json: 0, outras: 0, hello: null, ultima: '', ultimoSensor: '' };
  let verifyTimer = null;
  function resetDiag() { diag.linhas = diag.json = diag.outras = 0; diag.hello = null; diag.ultima = ''; diag.ultimoSensor = ''; }
  function setDiag(text) {
    const el = document.getElementById('hw-diag');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }
  function refreshDiag() {
    if (!hwState.connected || hwState.mode === 'virtual') { setDiag(''); return; }
    const partes = [];
    if (diag.hello) partes.push('Firmware v' + (diag.hello.versao || 1));
    if (diag.ultimoSensor) partes.push('último: ' + diag.ultimoSensor);
    else if (diag.linhas) partes.push(diag.linhas + ' linha(s) recebida(s)');
    setDiag(partes.join(' · '));
  }

  function processIncomingLine(rawLine) {
    const line = String(rawLine || '').trim();
    if (!line) return;
    diag.linhas++;
    diag.ultima = line.slice(0, 80);
    let payload = null;
    try { payload = JSON.parse(line); } catch (_) { payload = null; }
    if (!payload || typeof payload !== 'object') {
      diag.outras++;  // linha de boot do ESP32 ou de outro programa
      refreshDiag();
      return;
    }
    diag.json++;
    if (payload.sensor && payload.action) {
      diag.ultimoSensor = (NOME_SENSOR[payload.sensor] || payload.sensor) + (payload.action === 'press' ? ' ↓' : ' ↑');
      if (!diag.hello) diag.hello = { versao: 1 };
      refreshDiag();
      handleHardwareEvent(payload);
      return;
    }
    if (payload.event === 'hello' || payload.event === 'system_ready') {
      const primeira = !diag.hello || !diag.hello.fw;
      diag.hello = { versao: payload.versao || 1, fw: payload.fw || 'v1' };
      refreshDiag();
      if (primeira && hwState.mode !== 'virtual') confirmarConexao();
      return;
    }
    console.log('[ESP32]', payload);
  }

  function nomeTransporte(m) { return m === 'ble' ? 'Bluetooth' : m === 'ws' ? 'ponte Python' : 'USB'; }
  function confirmarConexao() {
    setGuideText('ESP32 pronto via ' + nomeTransporte(hwState.mode) + '! Pise no pedal esquerdo', '#2ecc71');
  }
  // Depois de conectar, confere se o ESP32 respondeu e explica o que fazer se não respondeu
  function agendarVerificacao(modo) {
    clearTimeout(verifyTimer);
    verifyTimer = setTimeout(() => {
      if (!hwState.connected || hwState.mode !== modo) return;
      if (diag.hello) return;
      if (diag.json) { confirmarConexao(); return; }
      if (diag.outras) {
        setGuideText('O ESP32 respondeu, mas com outro programa. Grave o firmware_esp32.ino nele.', '#e74c3c');
        setDiag('Recebido: ' + diag.ultima);
        return;
      }
      if (modo === 'ble') {
        setGuideText('Bluetooth conectado. Pise num pedal para testar (sem resposta ao teste automático).', '#74c0fc');
      } else {
        setGuideText('A porta abriu, mas o ESP32 não respondeu. Aperte o botão EN/RST da placa ou escolha outra porta.', '#e74c3c');
      }
    }, 3000);
  }

  // ---------- USB (Web Serial) ----------
  const USB_ESP32 = [
    { usbVendorId: 0x10c4 },  // Silicon Labs CP210x
    { usbVendorId: 0x1a86 },  // WCH CH340 / CH9102
    { usbVendorId: 0x0403 },  // FTDI
    { usbVendorId: 0x303a },  // Espressif (USB nativo)
    { usbVendorId: 0x067b }   // Prolific
  ];
  let serialWriter = null;
  let serialBusy = false;

  async function enviarSerial(texto) {
    try {
      if (!serialPort || !serialPort.writable) return;
      if (!serialWriter) serialWriter = serialPort.writable.getWriter();
      await serialWriter.write(new TextEncoder().encode(texto));
    } catch (_) {}
  }

  function explicarErroUSB(err) {
    const n = err && err.name;
    const msg = String((err && err.message) || '');
    if (n === 'NetworkError' || n === 'InvalidStateError' || /open|busy|access/i.test(msg)) {
      return 'A porta USB está em uso. Feche a janela "Ponte ESP32" (Python) e o Monitor Serial do Arduino e tente de novo.';
    }
    if (n === 'SecurityError') return 'O navegador bloqueou a USB nesta página. Abra o site direto no Chrome ou Edge (não dentro de outro app).';
    return 'Não foi possível abrir a porta USB (' + (n || 'erro') + '). Tire e coloque o cabo e tente de novo.';
  }

  async function connectWebSerial(portaConhecida) {
    if (!supportsWebSerial || serialBusy) return;
    serialBusy = true;
    let port = portaConhecida || null;
    try {
      // Só portas USB dos chips usados em placas ESP32 (some com fones e portas COM de Bluetooth da lista)
      if (!port) port = await navigator.serial.requestPort({ filters: USB_ESP32 });
      await disconnectBluetooth(true);
      if (ws) { try { ws.close(); } catch (_) {} }
      setGuideText('Abrindo a porta USB...', '#74c0fc');
      await port.open({ baudRate: 115200, bufferSize: 4096 });
      // Com DTR/RTS desligados o ESP32 roda normalmente (não fica preso em reset ou em modo de gravação)
      // (placas com USB nativo da Espressif, VID 0x303A, precisam do DTR ligado; nelas não mexemos)
      let info = {};
      try { info = port.getInfo ? port.getInfo() : {}; } catch (_) {}
      if (info.usbVendorId !== 0x303a) {
        try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (_) {}
      }
      serialPort = port;
      serialStopping = false;
      resetDiag();
      hwState.mode = 'serial';
      hwState.connected = true;
      updateHUD();
      setGuideText('USB aberta. Conferindo o ESP32...', '#74c0fc');
      serialBusy = false;
      setTimeout(() => enviarSerial('ping\n'), 400);
      setTimeout(() => { if (!diag.hello) enviarSerial('ping\n'); }, 1600);
      agendarVerificacao('serial');
      lerSerial(port);
    } catch (err) {
      serialBusy = false;
      if (err && err.name === 'NotFoundError') {
        if (!portaConhecida) setGuideText('Nenhuma porta escolhida. Se o ESP32 não apareceu na lista, o Windows não o reconheceu: troque o cabo (tem que ser de dados) ou instale o driver CP210x ou CH340. Enquanto isso, dá para usar o Bluetooth.', '#e74c3c');
        return;
      }
      console.error('[WEB SERIAL]', err);
      setGuideText(explicarErroUSB(err), '#e74c3c');
      try { if (port && port !== serialPort) await port.close(); } catch (_) {}
      await disconnectWebSerial(true);
    }
  }

  async function lerSerial(port) {
    const decoder = new TextDecoder();
    let buffer = '';
    while (port.readable && !serialStopping) {
      try {
        serialReader = port.readable.getReader();
        while (true) {
          const { value, done } = await serialReader.read();
          if (done) break;
          if (!value) continue;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop();
          if (buffer.length > 2000) buffer = '';
          lines.forEach(processIncomingLine);
        }
      } catch (err) {
        // erros de leitura (ruído, reinício do ESP32) não derrubam a conexão; a porta perdida, sim
        if (!serialStopping) console.warn('[WEB SERIAL] leitura:', err && err.name);
      } finally {
        try { serialReader && serialReader.releaseLock(); } catch (_) {}
        serialReader = null;
      }
    }
    if (!serialStopping && serialPort === port) {
      setGuideText('O ESP32 saiu da USB. Ligue o cabo de novo para reconectar.', '#e74c3c');
      await disconnectWebSerial(true);
    }
  }

  async function disconnectWebSerial(keepGuide = false) {
    serialStopping = true;
    clearTimeout(verifyTimer);
    const port = serialPort;
    serialPort = null;
    try { if (serialReader) await serialReader.cancel(); } catch (_) {}
    try { if (serialWriter) { serialWriter.releaseLock(); } } catch (_) {}
    serialWriter = null;
    try { if (port) await port.close(); } catch (_) {}
    if (hwState.mode === 'serial') {
      hwState.mode = 'virtual';
      hwState.connected = false;
    }
    updateHUD();
    if (!keepGuide) setGuideText('USB desconectada. Modo virtual ativo.');
  }

  if (supportsWebSerial) {
    navigator.serial.addEventListener('disconnect', (event) => {
      if (serialPort && event.target === serialPort) {
        setGuideText('O ESP32 saiu da USB. Ligue o cabo de novo para reconectar.', '#e74c3c');
        disconnectWebSerial(true);
      }
    });
    // ESP32 já autorizado antes neste navegador: ao ligar o cabo, conecta sozinho
    navigator.serial.addEventListener('connect', (event) => {
      if (!serialPort && !bleDevice) connectWebSerial(event.target);
    });
  }
  async function autoConectarUSB() {
    if (!supportsWebSerial) return;
    try {
      const portas = await navigator.serial.getPorts();
      if (portas.length === 1 && !serialPort && !bleDevice) connectWebSerial(portas[0]);
    } catch (_) {}
  }

  // ---------- Bluetooth (Web Bluetooth) ----------
  let bleDevice = null;
  let bleRx = null;
  let bleTx = null;
  let bleBuffer = '';
  let bleManualClose = false;
  let bleRetries = 0;
  const bleDecoder = new TextDecoder();

  function onBleData(event) {
    const dv = event.target.value;
    bleBuffer += bleDecoder.decode(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), { stream: true });
    const lines = bleBuffer.split(/\r?\n/);
    bleBuffer = lines.pop();
    if (bleBuffer.length > 1000) bleBuffer = '';
    lines.forEach(processIncomingLine);
  }

  async function enviarBLE(texto) {
    if (!bleRx) return;
    try {
      const dados = new TextEncoder().encode(texto);
      if (bleRx.writeValueWithoutResponse && bleRx.properties.writeWithoutResponse) await bleRx.writeValueWithoutResponse(dados);
      else await bleRx.writeValue(dados);
    } catch (_) {}
  }

  async function abrirGattBLE(device) {
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(NUS_SERVICE);
    bleTx = await service.getCharacteristic(NUS_TX);
    try { bleRx = await service.getCharacteristic(NUS_RX); } catch (_) { bleRx = null; }
    bleTx.addEventListener('characteristicvaluechanged', onBleData);
    await bleTx.startNotifications();
    bleBuffer = '';
    resetDiag();
    hwState.mode = 'ble';
    hwState.connected = true;
    bleRetries = 0;
    updateHUD();
    setGuideText('Bluetooth conectado. Conferindo o ESP32...', '#74c0fc');
    setTimeout(() => enviarBLE('ping\n'), 300);
    agendarVerificacao('ble');
  }

  function explicarErroBLE(err) {
    const n = err && err.name;
    if (n === 'NotFoundError') {
      return 'Nenhum Tear-ESP32 escolhido. Se não apareceu na lista: confira se o ESP32 está ligado com o firmware_esp32.ino e feche a ponte Python (ela pode estar conectada a ele).';
    }
    if (n === 'SecurityError') return 'O navegador bloqueou o Bluetooth nesta página. Abra o site direto no Chrome ou Edge.';
    if (n === 'NotSupportedError') return 'O ESP32 não tem o serviço esperado. Grave o firmware_esp32.ino.';
    if (n === 'NetworkError') return 'O ESP32 não aceitou a conexão. Aperte EN/RST na placa e tente de novo.';
    return 'Não foi possível conectar pelo Bluetooth (' + (n || 'erro') + ').';
  }

  async function connectBluetooth() {
    if (!supportsWebBluetooth || bleDevice) return;
    try {
      if (navigator.bluetooth.getAvailability && !(await navigator.bluetooth.getAvailability())) {
        setGuideText('O Bluetooth do computador está desligado ou não existe. Ligue-o e tente de novo.', '#e74c3c');
        return;
      }
    } catch (_) {}
    let device = null;
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [NUS_SERVICE] }, { namePrefix: 'Tear' }],
        optionalServices: [NUS_SERVICE]
      });
      if (serialPort) await disconnectWebSerial(true);
      if (ws) { try { ws.close(); } catch (_) {} }
      bleDevice = device;
      bleManualClose = false;
      device.addEventListener('gattserverdisconnected', onBleDisconnected);
      setGuideText('Conectando ao ' + (device.name || 'ESP32') + '...', '#74c0fc');
      await abrirGattBLE(device);
    } catch (err) {
      console.error('[WEB BLUETOOTH]', err);
      if (err && err.name === 'NotFoundError' && !device) {
        setGuideText(explicarErroBLE(err), '#e74c3c');
      } else {
        setGuideText(explicarErroBLE(err), '#e74c3c');
      }
      await disconnectBluetooth(true);
    }
  }

  async function onBleDisconnected() {
    if (bleManualClose || !bleDevice) return;
    hwState.connected = false;
    updateHUD();
    // tenta voltar sozinho algumas vezes (ESP32 reiniciou ou saiu do alcance)
    while (bleDevice && !bleManualClose && bleRetries < 4) {
      bleRetries++;
      setGuideText('Bluetooth caiu. Reconectando (' + bleRetries + '/4)...', '#74c0fc');
      await new Promise((r) => setTimeout(r, 800 * bleRetries));
      try { await abrirGattBLE(bleDevice); return; } catch (_) {}
    }
    if (!bleManualClose) {
      setGuideText('O Bluetooth caiu. Clique em "Conectar Bluetooth" de novo.', '#e74c3c');
      await disconnectBluetooth(true);
    }
  }

  async function disconnectBluetooth(keepGuide = false) {
    const device = bleDevice;
    if (!device) return;
    bleManualClose = true;
    clearTimeout(verifyTimer);
    try { if (bleTx) bleTx.removeEventListener('characteristicvaluechanged', onBleData); } catch (_) {}
    try { if (device.gatt && device.gatt.connected) device.gatt.disconnect(); } catch (_) {}
    bleDevice = null; bleTx = null; bleRx = null;
    if (hwState.mode === 'ble') {
      hwState.mode = 'virtual';
      hwState.connected = false;
    }
    updateHUD();
    if (!keepGuide) setGuideText('Bluetooth desconectado. Modo virtual ativo.');
  }

  // ==========================================================
  // 2. WEBSOCKET LOCAL (ponte Python opcional, só em http://localhost)
  // ==========================================================
  function connectWebSocket() {
    // Em HTTPS (ex.: Netlify) o navegador bloqueia ws:// inseguro; lá a conexão é direta (USB ou Bluetooth).
    if (isHttps || !isLocalHost || serialPort || bleDevice) return;

    try {
      ws = new WebSocket(WS_URL);

      ws.onopen = function () {
        if (serialPort || bleDevice) { ws.close(); return; }
        resetDiag();
        hwState.mode = 'ws';
        hwState.connected = true;
        updateHUD();
        setGuideText('Ponte Python ligada. Esperando o ESP32...', '#74c0fc');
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
    if (isHttps || !isLocalHost || serialPort || bleDevice) return;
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
    const heldKeysBySensor = {
      pedal_esq: new Set(),
      batente: new Set(),
      pedal_dir: new Set()
    };

    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;

      const key = (e.key || '').toLowerCase();
      const sensor = KEY_TO_SENSOR[key];
      if (!sensor) return;

      e.preventDefault();
      const wasEmpty = heldKeysBySensor[sensor].size === 0;
      heldKeysBySensor[sensor].add(key);
      if (wasEmpty) {
        handleHardwareEvent({ sensor, action: 'press' });
      }
    });

    window.addEventListener('keyup', (e) => {
      const key = (e.key || '').toLowerCase();
      const sensor = KEY_TO_SENSOR[key];
      if (!sensor) return;
      heldKeysBySensor[sensor].delete(key);
      if (heldKeysBySensor[sensor].size === 0) {
        handleHardwareEvent({ sensor, action: 'release' });
      }
    });

    window.addEventListener('blur', () => {
      Object.keys(heldKeysBySensor).forEach((sensor) => {
        if (heldKeysBySensor[sensor].size > 0) {
          heldKeysBySensor[sensor].clear();
          handleHardwareEvent({ sensor, action: 'release' });
        }
      });
    });
  }

  window.tearHW = Object.assign(window.tearHW || {}, {
    reset(){ hwState.expectedAction = 'pedal_esq'; hwState.pedal_esq = hwState.pedal_dir = hwState.batente = false; setGuideText('Comece pelo pedal esquerdo'); updateHUD(); },
    mode(){ return hwState.connected ? hwState.mode : 'virtual'; },
    diagnostico(){ return Object.assign({ modo: hwState.mode, conectado: hwState.connected }, diag); },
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
    autoConectarUSB();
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
