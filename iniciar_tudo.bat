@echo off
title Iniciar Sistema - Projeto Tear
echo ==========================================================
echo    PROJETO TEAR - INICIANDO O SITE DO TEAR
echo ==========================================================
echo.

set PY=python
where python >nul 2>nul || set PY=py

set "WEB_DIR=%~dp0tear-3d"
if not exist "%WEB_DIR%\index.html" set "WEB_DIR=%~dp0Vis-o-computacional\tear-3d"

echo Iniciando o servidor do site na porta 8000...
start "Tear 3D - Servidor HTTP" %PY% -m http.server 8000 --directory "%WEB_DIR%"

timeout /t 2 /nobreak >nul
echo Abrindo o modelo 3D no navegador...
start "" http://localhost:8000/index.html

echo.
echo ==========================================================
echo Sistema em execucao! Mantenha a janela do Servidor aberta.
echo.
echo Para ligar o ESP32: na aba Circuito do site, clique em
echo "Conectar USB" ou "Conectar Bluetooth" (Chrome ou Edge).
echo A ponte Python NAO e mais necessaria. Se quiser usa-la,
echo rode iniciar_com_ponte.bat (ela ocupa a porta USB do ESP32).
echo ==========================================================
