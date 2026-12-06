@echo off
title Ponte ESP32 (opcional) - Projeto Tear
echo ==========================================================
echo    PONTE PYTHON (OPCIONAL) - ESP32 USB/BLE -^> SITE LOCAL
echo ==========================================================
echo.
echo So use se o "Conectar USB" / "Conectar Bluetooth" do site nao funcionar.
echo Enquanto esta janela estiver aberta, a porta USB do ESP32 fica ocupada
echo e o ESP32 fica preso a esta ponte pelo Bluetooth.
echo O site precisa estar aberto em http://localhost:8000 (iniciar_tudo.bat).
echo.
set PY=python
where python >nul 2>nul || set PY=py
cd /d "%~dp0bridge"
%PY% bridge_serial_ws.py %*
pause
