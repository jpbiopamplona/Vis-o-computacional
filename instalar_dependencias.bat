@echo off
title Instalador de Dependencias - Projeto Tear
echo ==========================================================
echo    PROJETO TEAR - INSTALACAO DE DEPENDENCIAS (PYTHON)
echo ==========================================================
echo.

set PY=python
where python >nul 2>nul || set PY=py

echo Verificando instalacao do Python...
%PY% --version
if %errorlevel% neq 0 (
    echo [ERRO] Python nao foi encontrado no sistema!
    echo Certifique-se de instalar o Python 3.10+ e marcar a opcao "Add Python to PATH".
    pause
    exit /b 1
)

echo.
echo Atualizando o pip...
%PY% -m pip install --upgrade pip

echo.
echo Instalando dependencias (pyserial, websockets)...
%PY% -m pip install -r "%~dp0bridge\requirements.txt"

if %errorlevel% equ 0 (
    echo.
    echo ==========================================================
    echo [SUCESSO] Todas as dependencias foram instaladas com exito!
    echo ==========================================================
) else (
    echo.
    echo [ERRO] Ocorreu uma falha na instalacao das dependencias.
)

pause
