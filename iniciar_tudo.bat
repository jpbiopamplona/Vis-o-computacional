@echo off
title Iniciar Sistema - Projeto Tear
echo ==========================================================
echo    PROJETO TEAR - INICIANDO SISTEMA COMPLETO (WEB + ESP32)
echo ==========================================================
echo.

set PY=python
where python >nul 2>nul || set PY=py

echo [1/2] Iniciando Servidor Web Three.js na porta 8000...
start "Tear 3D - Servidor HTTP" %PY% -m http.server 8000 --directory "%~dp0Vis-o-computacional\tear-3d"

echo [2/2] Iniciando Ponte Serial-WebSocket na porta 8765...
start "Tear 3D - Ponte ESP32" cmd /k "cd /d ""%~dp0bridge"" && %PY% bridge_serial_ws.py"

timeout /t 2 /nobreak >nul
echo Abrindo o modelo 3D no navegador...
start "" http://localhost:8000/index.html

echo.
echo ==========================================================
echo Sistema em execucao!
echo Mantenha as janelas do Servidor e da Ponte abertas enquanto
echo estiver utilizando o tear.
echo ==========================================================
