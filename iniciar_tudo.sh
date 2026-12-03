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

echo "[1/2] Iniciando Servidor Web Three.js na porta 8000..."
python3 -m http.server 8000 --directory "$SCRIPT_DIR/Vis-o-computacional/tear-3d" > /tmp/tear_http.log 2>&1 &
HTTP_PID=$!
echo "Servidor HTTP iniciado com PID $HTTP_PID (http://localhost:8000/index.html)"

echo "[2/2] Iniciando Ponte Serial-WebSocket na porta 8765..."
$PY "$SCRIPT_DIR/bridge/bridge_serial_ws.py" > /tmp/tear_bridge.log 2>&1 &
BRIDGE_PID=$!
echo "Ponte ESP32 iniciada com PID $BRIDGE_PID"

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
echo "Logs: /tmp/tear_http.log e /tmp/tear_bridge.log"
echo "Para parar os serviços execute: kill $HTTP_PID $BRIDGE_PID"
echo "=========================================================="
