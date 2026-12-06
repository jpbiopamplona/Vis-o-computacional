#!/usr/bin/env bash
# ==========================================================
#    PROJETO TEAR - INICIANDO SISTEMA COMPLETO (WEB + ESP32)
# ==========================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Prioriza o ambiente virtual se existir
if [ -f "$SCRIPT_DIR/bridge/.venv/bin/python" ]; then
    PY="$SCRIPT_DIR/bridge/.venv/bin/python"
else
    PY="python3"
fi

if [ -d "$SCRIPT_DIR/tear-3d" ]; then
    WEB_DIR="$SCRIPT_DIR/tear-3d"
else
    WEB_DIR="$SCRIPT_DIR/Vis-o-computacional/tear-3d"
fi

# Encerra eventuais instâncias anteriores na porta 8000 para evitar servir diretório antigo
if command -v pkill > /dev/null 2>&1; then
    pkill -f "http\.server 8000" 2>/dev/null || true
fi

echo "Iniciando Servidor Web Three.js na porta 8000 ($WEB_DIR)..."
python3 -m http.server 8000 --directory "$WEB_DIR" > /tmp/tear_http.log 2>&1 &
HTTP_PID=$!
echo "Servidor HTTP iniciado com PID $HTTP_PID (http://localhost:8000/index.html)"

# A ponte Python é opcional: o site conecta direto pelo "Conectar USB" ou "Conectar Bluetooth".
# Ela ocupa a porta USB do ESP32, então só sobe com: ./iniciar_tudo.sh --ponte
BRIDGE_PID=""
if [ "$1" = "--ponte" ]; then
    echo "[2/2] Iniciando a ponte Python (opcional) na porta 8765..."
    $PY "$SCRIPT_DIR/bridge/bridge_serial_ws.py" > /tmp/tear_bridge.log 2>&1 &
    BRIDGE_PID=$!
    echo "Ponte ESP32 iniciada com PID $BRIDGE_PID"
fi

echo "$HTTP_PID $BRIDGE_PID" > /tmp/tear_pids.txt

sleep 2

# Tenta abrir o navegador se xdg-open estiver disponível
if command -v xdg-open > /dev/null 2>&1; then
    echo "Abrindo navegador..."
    xdg-open "http://localhost:8000/index.html" > /dev/null 2>&1 &
fi

echo "=========================================================="
echo "Sistema em execução!"
echo "HTTP: http://localhost:8000/index.html"
echo "No site, aba Circuito: Conectar USB ou Conectar Bluetooth (Chrome/Edge)"
echo "Para parar os serviços execute: kill $HTTP_PID $BRIDGE_PID"
echo "=========================================================="
