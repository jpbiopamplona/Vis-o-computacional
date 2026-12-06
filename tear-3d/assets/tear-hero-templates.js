/**
 * TEAR HERO – Sistema Escalável de Templates de Peças & Renderizador de Trama
 *
 * Arquitetura desacoplada: novos templates (tecidos, roupas, acessórios, decoração,
 * utilitários) podem ser registrados via window.TearHeroTemplates.register({...})
 * sem modificar a engine do jogo.
 */
(function () {
  const CATEGORIES = [
    { id: 'tecido',     label: 'Tecido Artesanal' },
    { id: 'roupa',      label: 'Roupa' },
    { id: 'acessorio',  label: 'Acessório' },
    { id: 'decoracao',  label: 'Decoração' },
    { id: 'utilitario', label: 'Utilitário' }
  ];

  const CATEGORY_MAP = {};
  CATEGORIES.forEach((c) => { CATEGORY_MAP[c.id] = c.label; });

  const registry = [];

  // PRNG determinístico simples (Mulberry32) para textura têxtil consistente
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Desenha o urdume cru (fios verticais esticados aguardando a trama colorida)
   */
  function drawRawWarpBase(ctx, w, h, totalRows) {
    const rand = mulberry32(4219);
    ctx.fillStyle = '#e7e2d7';
    ctx.fillRect(0, 0, w, h);

    // Sutil variação de fundo cru
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(130, 118, 102, 0.14)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(1, 'rgba(130, 118, 102, 0.14)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Fios verticais de urdume
    const warpStep = 8;
    for (let x = 0; x < w; x += warpStep) {
      const shade = 128 + Math.floor(rand() * 24);
      ctx.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 10}, 0.42)`;
      ctx.fillRect(x, 0, 2, h);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(x + 2, 0, 1, h);
    }

    // Linhas guias horizontais muito sutis por fileira
    const rowH = h / totalRows;
    ctx.fillStyle = 'rgba(100, 92, 82, 0.08)';
    for (let r = 0; r < totalRows; r++) {
      ctx.fillRect(0, Math.round(r * rowH), w, 1);
    }
  }

  /**
   * Aplica textura realista de entrelaçamento de fios sobre uma faixa horizontal já desenhada
   */
  function applyWeaveTextureToStrip(ctx, w, y0, stripH, rowIndex, rand) {
    const warpStep = 8;
    const offset = (rowIndex % 2) * (warpStep / 2);

    // Sombra fina entre passadas da naveta
    ctx.fillStyle = 'rgba(0, 0, 0, 0.20)';
    ctx.fillRect(0, y0 + stripH - 1.2, w, 1.2);

    // Brilho sutil na crista da tira de retalho
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(0, y0, w, Math.max(1, stripH * 0.25));

    // Cruzamento de cada fio de urdume (efeito tafetá alternado)
    for (let x = 0; x < w; x += warpStep) {
      const wx = x + offset;
      const alphaDark = 0.09 + rand() * 0.09;
      ctx.fillStyle = `rgba(0, 0, 0, ${alphaDark.toFixed(3)})`;
      ctx.fillRect(wx, y0, 2, stripH);

      const alphaLight = 0.07 + rand() * 0.10;
      ctx.fillStyle = `rgba(255, 255, 255, ${alphaLight.toFixed(3)})`;
      ctx.fillRect(wx + 2.5, y0 + 1, 3.5, Math.max(1, stripH - 2));
    }
  }

  /**
   * Desenha acabamento artesanal de tapete/tecido pronto (com franjas e ourelas)
   */
  function renderDefaultWovenMockup(sourceCanvas, targetCtx, width, height, template) {
    targetCtx.save();

    // Fundo neutro suave tipo estúdio têxtil
    const bg = targetCtx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#f4efe6');
    bg.addColorStop(1, '#e2dad0');
    targetCtx.fillStyle = bg;
    targetCtx.fillRect(0, 0, width, height);

    const padX = Math.round(width * 0.11);
    const padY = Math.round(height * 0.12);
    const clothW = width - padX * 2;
    const clothH = height - padY * 2;
    const fringeLen = Math.round(height * 0.068);

    // Franjas de algodão cru no topo e na base
    const rand = mulberry32(991);
    const strandCount = 46;
    for (let i = 0; i < strandCount; i++) {
      const sx = padX + 4 + (i / (strandCount - 1)) * (clothW - 8);
      const swayTop = (rand() - 0.5) * 4;
      const swayBot = (rand() - 0.5) * 4;

      targetCtx.strokeStyle = i % 2 === 0 ? '#ebe4d5' : '#d8cebc';
      targetCtx.lineWidth = 2.4;
      targetCtx.lineCap = 'round';

      // Franja superior
      targetCtx.beginPath();
      targetCtx.moveTo(sx, padY + 2);
      targetCtx.quadraticCurveTo(sx + swayTop * 0.5, padY - fringeLen * 0.5, sx + swayTop, padY - fringeLen);
      targetCtx.stroke();

      // Franja inferior
      targetCtx.beginPath();
      targetCtx.moveTo(sx, padY + clothH - 2);
      targetCtx.quadraticCurveTo(sx + swayBot * 0.5, padY + clothH + fringeLen * 0.5, sx + swayBot, padY + clothH + fringeLen);
      targetCtx.stroke();
    }

    // Sombra projetada pelo tecido
    targetCtx.save();
    targetCtx.shadowColor = 'rgba(20, 24, 28, 0.28)';
    targetCtx.shadowBlur = 22;
    targetCtx.shadowOffsetY = 10;
    targetCtx.fillStyle = '#ffffff';
    targetCtx.fillRect(padX, padY, clothW, clothH);
    targetCtx.restore();

    // Tecido tecido pelo jogador
    targetCtx.drawImage(sourceCanvas, padX, padY, clothW, clothH);

    // Ourelas costuradas nas laterais esquerda e direita
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    targetCtx.fillRect(padX, padY, 5, clothH);
    targetCtx.fillRect(padX + clothW - 5, padY, 5, clothH);

    targetCtx.strokeStyle = 'rgba(28, 36, 39, 0.22)';
    targetCtx.lineWidth = 1.5;
    targetCtx.strokeRect(padX + 0.5, padY + 0.5, clothW - 1, clothH - 1);

    // Etiqueta discreta no rodapé do mockup
    targetCtx.fillStyle = 'rgba(28, 36, 39, 0.55)';
    targetCtx.font = `600 ${Math.max(11, Math.round(width * 0.022))}px "Archivo", sans-serif`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(
      `TEAR HERO  •  ${(template && template.name ? template.name : 'PEÇA ARTESANAL').toUpperCase()}`,
      width / 2,
      height - Math.round(height * 0.032)
    );

    targetCtx.restore();
  }

  /**
   * Cria o motor de revelação progressiva linha a linha de um template
   */
  function createWeaveRenderer(template) {
    const w = template.canvasWidth || 512;
    const h = template.canvasHeight || 512;
    const totalRows = template.totalRows || 64;
    const rowsPerHit = Object.assign({ perfect: 1.0, good: 0.85 }, template.rowsPerHit || {});

    const targetCanvas = document.createElement('canvas');
    targetCanvas.width = w;
    targetCanvas.height = h;
    const targetCtx = targetCanvas.getContext('2d');
    template.renderFullDesign(targetCtx, w, h);

    // Aplica micro-textura de tecido sobre toda a arte-alvo para consistência visual
    const texRand = mulberry32(1337);
    const rowH = h / totalRows;
    for (let r = 0; r < totalRows; r++) {
      applyWeaveTextureToStrip(targetCtx, w, r * rowH, rowH, r, texRand);
    }

    const liveCanvas = document.createElement('canvas');
    liveCanvas.width = w;
    liveCanvas.height = h;
    const liveCtx = liveCanvas.getContext('2d');

    let wovenRows = 0;
    let paintedRows = 0;
    let pendingMissFlag = false;
    let missCount = 0;
    const stripRand = mulberry32(777);

    function reset() {
      wovenRows = 0;
      paintedRows = 0;
      pendingMissFlag = false;
      missCount = 0;
      drawRawWarpBase(liveCtx, w, h, totalRows);
    }

    function paintRow(rowIdx, hadMiss) {
      if (rowIdx < 0 || rowIdx >= totalRows) return;
      const y = Math.floor(rowIdx * rowH);
      const nextY = Math.ceil((rowIdx + 1) * rowH);
      const sh = Math.max(1, nextY - y);

      if (hadMiss) {
        // Desalinhamento artesanal sutil de 2-4px na fileira com erro (sem estragar a peça)
        const shift = (rowIdx % 2 === 0 ? 1 : -1) * (2.5 + stripRand() * 2);
        liveCtx.save();
        liveCtx.beginPath();
        liveCtx.rect(0, y, w, sh);
        liveCtx.clip();

        // Preenche borda exposta pelo deslocamento
        liveCtx.drawImage(targetCanvas, 0, y, w, sh, 0, y, w, sh);
        liveCtx.drawImage(targetCanvas, 0, y, w, sh, shift, y, w, sh);

        // Leve marca de variação de tensão da trama
        liveCtx.fillStyle = 'rgba(24, 18, 16, 0.16)';
        liveCtx.fillRect(0, y + sh * 0.45, w, 1.5);
        liveCtx.restore();
      } else {
        liveCtx.drawImage(targetCanvas, 0, y, w, sh, 0, y, w, sh);
      }
    }

    function drawFrontierLine() {
      if (paintedRows <= 0 || paintedRows >= totalRows) return;
      const fy = Math.floor(paintedRows * rowH);
      liveCtx.save();
      liveCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      liveCtx.fillRect(0, fy, w, 1.5);
      liveCtx.restore();
    }

    function weaveNextRow(opts) {
      const options = opts || {};
      const quality = options.quality === 'good' ? 'good' : 'perfect';
      const hadMiss = Boolean(options.hadMiss || pendingMissFlag);
      const allowComplete = options.allowComplete !== false;
      pendingMissFlag = false;

      const delta = typeof options.rowDelta === 'number'
        ? Math.max(0, options.rowDelta)
        : (quality === 'perfect' ? rowsPerHit.perfect : rowsPerHit.good);
      const maxTarget = allowComplete ? totalRows : Math.max(0, totalRows - 0.12);
      wovenRows = Math.min(maxTarget, wovenRows + delta);

      const targetPainted = (allowComplete && wovenRows >= totalRows - 0.05) ? totalRows : Math.floor(wovenRows);
      while (paintedRows < targetPainted) {
        paintRow(paintedRows, hadMiss && paintedRows === targetPainted - 1);
        paintedRows++;
      }

      // Garante que cada acerto revele pelo menos a progressão visual parcial na fileira atual
      if (paintedRows < totalRows && wovenRows > paintedRows) {
        const frac = wovenRows - paintedRows;
        const y = Math.floor(paintedRows * rowH);
        const sh = Math.max(1, Math.ceil(rowH * frac));
        liveCtx.drawImage(targetCanvas, 0, y, w, sh, 0, y, w, sh);
      }

      if (allowComplete && wovenRows >= totalRows - 0.05) {
        wovenRows = totalRows;
        while (paintedRows < totalRows) {
          paintRow(paintedRows, false);
          paintedRows++;
        }
      } else {
        drawFrontierLine();
      }

      return {
        progress: Math.min(1, wovenRows / totalRows),
        completed: allowComplete && wovenRows >= totalRows,
        rowsWoven: paintedRows,
        totalRows
      };
    }

    function advanceWithMiss(rowDelta) {
      missCount++;
      pendingMissFlag = true;
      const delta = typeof rowDelta === 'number' ? Math.max(0, rowDelta) : 0;
      if (delta > 0) {
        const prevPainted = paintedRows;
        const res = weaveNextRow({ quality: 'good', hadMiss: true, rowDelta: delta, allowComplete: false });
        // Se o delta foi menor que 1 fileira inteira, deixa marca sutil de tensão no urdume
        if (paintedRows === prevPainted && paintedRows > 0 && paintedRows < totalRows) {
          const y = Math.max(2, Math.floor(paintedRows * rowH));
          liveCtx.save();
          liveCtx.fillStyle = 'rgba(184, 69, 95, 0.22)';
          liveCtx.fillRect(0, y, w, Math.max(2, rowH * 0.35));
          liveCtx.restore();
        }
        return res;
      }
      registerMiss();
      return {
        progress: Math.min(1, wovenRows / totalRows),
        completed: false,
        rowsWoven: paintedRows,
        totalRows
      };
    }

    function completeRemaining() {
      wovenRows = totalRows;
      while (paintedRows < totalRows) {
        paintRow(paintedRows, false);
        paintedRows++;
      }
      return {
        progress: 1,
        completed: true,
        rowsWoven: paintedRows,
        totalRows
      };
    }

    function registerMiss() {
      pendingMissFlag = true;
      missCount++;
      // Pequeno sinal de folga no urdume na linha ativa (evita pintar y=0 para não afetar ClampToEdge no 3D)
      if (paintedRows > 0 && paintedRows < totalRows) {
        const y = Math.max(2, Math.floor(paintedRows * rowH));
        liveCtx.save();
        liveCtx.fillStyle = 'rgba(184, 69, 95, 0.22)';
        liveCtx.fillRect(0, y, w, Math.max(2, rowH * 0.35));
        liveCtx.restore();
      }
    }

    function drawFinishedMockup(destCanvas) {
      const ctx = destCanvas.getContext('2d');
      if (typeof template.renderFinishedMockup === 'function') {
        template.renderFinishedMockup(liveCanvas, ctx, destCanvas.width, destCanvas.height);
      } else {
        renderDefaultWovenMockup(liveCanvas, ctx, destCanvas.width, destCanvas.height, template);
      }
    }

    reset();

    return {
      template,
      weaveNextRow,
      advanceWithMiss,
      completeRemaining,
      registerMiss,
      reset,
      getProgress: () => Math.min(1, wovenRows / totalRows),
      getRowsWoven: () => paintedRows,
      getTotalRows: () => totalRows,
      getMissCount: () => missCount,
      getCanvas: () => liveCanvas,
      getTargetCanvas: () => targetCanvas,
      drawFinishedMockup
    };
  }

  /**
   * Renderiza uma prévia em miniatura de qualquer template registrado
   */
  function renderPreviewThumbnail(template, width, height) {
    const c = document.createElement('canvas');
    c.width = width || 256;
    c.height = height || 256;
    const ctx = c.getContext('2d');
    template.renderFullDesign(ctx, c.width, c.height);
    const rand = mulberry32(2025);
    const rows = 40;
    const rowH = c.height / rows;
    for (let r = 0; r < rows; r++) {
      applyWeaveTextureToStrip(ctx, c.width, r * rowH, rowH, r, rand);
    }
    return c;
  }

  function register(templateDef) {
    if (!templateDef || !templateDef.id || !templateDef.name || typeof templateDef.renderFullDesign !== 'function') {
      throw new Error('Template TearHero inválido: campos obrigatórios id, name e renderFullDesign.');
    }
    const category = templateDef.category || 'tecido';
    const normalized = Object.assign({
      category,
      categoryLabel: templateDef.categoryLabel || CATEGORY_MAP[category] || 'Peça Artesanal',
      description: '',
      badgeColor: '#e30613',
      canvasWidth: 512,
      canvasHeight: 512,
      totalRows: 64,
      rowsPerHit: { perfect: 1.0, good: 0.85 },
      palette: ['#005CA9', '#E30613', '#F59E0B', '#10B981', '#EC4899', '#FFFFFF']
    }, templateDef);

    const existingIdx = registry.findIndex((t) => t.id === normalized.id);
    if (existingIdx >= 0) {
      registry[existingIdx] = normalized;
    } else {
      registry.push(normalized);
    }
    return normalized;
  }

  function getAll() {
    return registry.slice();
  }

  function getById(id) {
    return registry.find((t) => t.id === id) || null;
  }

  function getCategories() {
    return CATEGORIES.slice();
  }

  // =========================================================================
  // TEMPLATE V1 — TECIDO COLORIDO COM LOGO INSTITUCIONAL DO SENAI
  // =========================================================================
  function drawChevronBand(ctx, w, y, h, colors) {
    const segW = 24;
    const count = Math.ceil(w / segW) + 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, w, h);
    ctx.clip();

    // Fundo contrastante da faixa geométrica
    ctx.fillStyle = '#12263a';
    ctx.fillRect(0, y, w, h);

    // Zigue-zague colorido artesanal
    const layers = [
      { dy: -h * 0.25, color: colors[0], thick: h * 0.42 },
      { dy:  h * 0.18, color: colors[1], thick: h * 0.36 },
      { dy:  h * 0.52, color: colors[2], thick: h * 0.30 }
    ];
    layers.forEach((layer) => {
      ctx.beginPath();
      for (let i = -1; i <= count; i++) {
        const px = i * segW;
        const py = y + layer.dy + (i % 2 === 0 ? 0 : h * 0.56);
        if (i === -1) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = layer.thick;
      ctx.lineJoin = 'miter';
      ctx.stroke();
    });

    // Losangos centrais para acabamento típico de tapete tecido
    for (let i = 0; i < count; i++) {
      const cx = i * segW + segW * 0.5;
      const cy = y + h * 0.5;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.moveTo(cx, cy - h * 0.22);
      ctx.lineTo(cx + 6, cy);
      ctx.lineTo(cx, cy + h * 0.22);
      ctx.lineTo(cx - 6, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function renderSenaiClothDesign(ctx, w, h) {
    const rand = mulberry32(2026);

    // 1. Listras vibrantes de retalhos coloridos (simétricas no topo e na base)
    const stripePlan = [
      // Faixa superior (0% -> 26%)
      { from: 0.00, to: 0.045, color: '#005CA9' },
      { from: 0.045, to: 0.085, color: '#0EA5E9' },
      { from: 0.085, to: 0.125, color: '#F59E0B' },
      { from: 0.125, to: 0.160, color: '#FEF3C7' },
      { from: 0.160, to: 0.205, color: '#E30613' },
      { from: 0.205, to: 0.245, color: '#10B981' },
      { from: 0.245, to: 0.270, color: '#EC4899' },
      // Faixa inferior espelhada (73% -> 100%)
      { from: 0.730, to: 0.755, color: '#EC4899' },
      { from: 0.755, to: 0.795, color: '#10B981' },
      { from: 0.795, to: 0.840, color: '#E30613' },
      { from: 0.840, to: 0.875, color: '#FEF3C7' },
      { from: 0.875, to: 0.915, color: '#F59E0B' },
      { from: 0.915, to: 0.955, color: '#0EA5E9' },
      { from: 0.955, to: 1.000, color: '#005CA9' }
    ];

    // Fundo base
    ctx.fillStyle = '#005CA9';
    ctx.fillRect(0, 0, w, h);

    stripePlan.forEach((band) => {
      const y0 = Math.floor(band.from * h);
      const bh = Math.ceil((band.to - band.from) * h) + 1;
      ctx.fillStyle = band.color;
      ctx.fillRect(0, y0, w, bh);

      // Mescla sutil de retalhos (fios de cores vizinhas em micro-blocos)
      for (let i = 0; i < 18; i++) {
        const rx = rand() * w;
        const rw = 10 + rand() * 34;
        const ry = y0 + rand() * Math.max(2, bh - 3);
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.10)';
        ctx.fillRect(rx, ry, rw, 2.5);
      }
    });

    // 2. Bordas geométricas artesanais (Chevron colorido) emoldurando o emblema central
    const chevH = Math.round(h * 0.056);
    const topChevY = Math.round(h * 0.268);
    const botChevY = Math.round(h * 0.676);
    drawChevronBand(ctx, w, topChevY, chevH, ['#F59E0B', '#38BDF8', '#FFFFFF', '#EC4899']);
    drawChevronBand(ctx, w, botChevY, chevH, ['#F59E0B', '#38BDF8', '#FFFFFF', '#EC4899']);

    // 3. Faixa Central Institucional SENAI (de 32.4% até 67.6%)
    const midY = topChevY + chevH;
    const midH = botChevY - midY;

    // Filetes branco e vermelho característicos
    const trimH = Math.max(4, Math.round(h * 0.012));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, midY, w, trimH);
    ctx.fillRect(0, botChevY - trimH, w, trimH);

    // Fundo azul institucional vibrante do SENAI com gradiente têxtil sutil
    const blueGrad = ctx.createLinearGradient(0, midY, w, midY + midH);
    blueGrad.addColorStop(0, '#004B8D');
    blueGrad.addColorStop(0.5, '#005CA9');
    blueGrad.addColorStop(1, '#004785');
    ctx.fillStyle = blueGrad;
    ctx.fillRect(0, midY + trimH, w, midH - trimH * 2);

    // Card institucional retangular de alto contraste (identidade SENAI)
    const boxMarginX = Math.round(w * 0.095);
    const boxMarginY = Math.round(midH * 0.15);
    const bx = boxMarginX;
    const by = midY + boxMarginY;
    const bw = w - boxMarginX * 2;
    const bh = midH - boxMarginY * 2;

    // Moldura dupla branca + barra lateral vermelha SENAI
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(bx - 5, by - 5, bw + 10, bh + 10);

    // Retângulo principal vermelho/azul característico
    ctx.fillStyle = '#E30613';
    ctx.fillRect(bx, by, bw, bh);

    // Detalhe geométrico diagonal nas extremidades em azul institucional (estilo moderno SENAI)
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();

    // Faixas horizontais sutis de trama no emblema (remetendo ao grafismo clássico de linhas do SENAI)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
    for (let ly = by + 6; ly < by + bh - 4; ly += 10) {
      ctx.fillRect(bx, ly, bw, 2);
    }

    // Bloco diagonal esquerdo e direito em azul SENAI para moldura tricolor vibrante
    ctx.fillStyle = '#005CA9';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + bw * 0.13, by);
    ctx.lineTo(bx + bw * 0.06, by + bh);
    ctx.lineTo(bx, by + bh);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(bx + bw, by);
    ctx.lineTo(bx + bw * 0.94, by);
    ctx.lineTo(bx + bw * 0.87, by + bh);
    ctx.lineTo(bx + bw, by + bh);
    ctx.closePath();
    ctx.fill();

    // Filetes brancos nas diagonais
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2.5, w * 0.006);
    ctx.beginPath();
    ctx.moveTo(bx + bw * 0.13, by);
    ctx.lineTo(bx + bw * 0.06, by + bh);
    ctx.moveTo(bx + bw * 0.94, by);
    ctx.lineTo(bx + bw * 0.87, by + bh);
    ctx.stroke();

    // Tipografia geométrica forte: SENAI em branco nítido de alto contraste
    const fontSize = Math.round(bh * 0.64);
    ctx.font = `900 ${fontSize}px "Archivo", "Arial Black", "Impact", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Sombra sutil tecida sob as letras
    ctx.fillStyle = 'rgba(18, 22, 32, 0.28)';
    ctx.fillText('SENAI', w / 2 + 2.5, by + bh * 0.53 + 2.5);

    // Letras principais
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('SENAI', w / 2, by + bh * 0.53);

    // Filetes horizontais finos que integram a palavra à estética listrada do logo SENAI
    ctx.fillStyle = 'rgba(227, 6, 19, 0.18)';
    for (let sy = by + bh * 0.25; sy < by + bh * 0.80; sy += 9) {
      ctx.fillRect(bx + bw * 0.15, sy, bw * 0.70, 1.5);
    }

    ctx.restore();

    // Pequenos pontos decorativos coloridos nos cantos da faixa central
    const dotColors = ['#F59E0B', '#10B981', '#38BDF8'];
    [bx - 24, bx + bw + 24].forEach((dx) => {
      if (dx < 8 || dx > w - 8) return;
      dotColors.forEach((col, idx) => {
        const dy = midY + midH * (0.28 + idx * 0.22);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      });
    });
  }

  register({
    id: 'tecido-senai',
    name: 'Tecido SENAI',
    category: 'tecido',
    categoryLabel: 'Tecido Artesanal',
    description: 'Trama multicolorida de retalhos artesanais com o emblema institucional do SENAI tecido ao centro.',
    badgeColor: '#E30613',
    canvasWidth: 512,
    canvasHeight: 512,
    totalRows: 64,
    rowsPerHit: {
      perfect: 1.0,
      good: 0.85
    },
    palette: ['#005CA9', '#E30613', '#F59E0B', '#10B981', '#0EA5E9', '#EC4899', '#FFFFFF'],
    renderFullDesign: renderSenaiClothDesign,
    renderFinishedMockup(sourceCanvas, targetCtx, width, height) {
      renderDefaultWovenMockup(sourceCanvas, targetCtx, width, height, this);
    }
  });

  window.TearHeroTemplates = {
    register,
    getAll,
    getById,
    getCategories,
    createWeaveRenderer,
    renderPreviewThumbnail
  };
})();
