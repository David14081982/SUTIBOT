@echo off
title WhatsApp Agent System
color 0A

echo.
echo  ================================================
echo   WHATSAPP AGENT SYSTEM v12
echo   Bot de WhatsApp con IA + Panel de Agentes
echo  ================================================
echo.

:: Rutas del proyecto
set ROOT=%~dp0
set BACKEND=%ROOT%whatsapp-agent-system\backend
set FRONTEND=%ROOT%whatsapp-agent-system\frontend

:: Verificar que existen las carpetas
if not exist "%BACKEND%\index.js" (
    echo  ERROR: No se encontro la carpeta backend.
    echo  Asegurate de que este archivo .bat este en la misma
    echo  carpeta que contiene "whatsapp-agent-system"
    echo.
    pause
    exit
)

if not exist "%FRONTEND%\package.json" (
    echo  ERROR: No se encontro la carpeta frontend.
    pause
    exit
)

:: Evitar que Windows suspenda la PC
powercfg /change standby-timeout-ac 0 >nul 2>&1
powercfg /change monitor-timeout-ac 0 >nul 2>&1

:: Crear .env si no existe
if not exist "%BACKEND%\.env" (
    echo  Creando archivo de configuracion .env...
    copy "%BACKEND%\.env.example" "%BACKEND%\.env" >nul
    echo  .env creado con tus credenciales.
)

:: Instalar dependencias backend si no existen
if not exist "%BACKEND%\node_modules" (
    echo  [PRIMERA VEZ] Instalando dependencias del backend...
    echo  Esto puede tardar 2-3 minutos, por favor espera...
    cd /d "%BACKEND%"
    call npm install
    echo  Dependencias del backend instaladas.
)

:: Instalar dependencias frontend si no existen
if not exist "%FRONTEND%\node_modules" (
    echo  [PRIMERA VEZ] Instalando dependencias del frontend...
    echo  Esto puede tardar 3-5 minutos, por favor espera...
    cd /d "%FRONTEND%"
    call npm install
    echo  Dependencias del frontend instaladas.
)

echo.
echo  ================================================
echo  [1/2] Iniciando Backend...
echo  ================================================
start "WA Agent - Backend" cmd /k "cd /d "%BACKEND%" && echo Iniciando backend... && node index.js"

echo  Esperando que el backend arranque (5 segundos)...
timeout /t 5 /nobreak >nul

echo.
echo  ================================================
echo  [2/2] Iniciando Frontend...
echo  ================================================
start "WA Agent - Frontend" cmd /k "cd /d "%FRONTEND%" && echo Iniciando frontend... && npm start"

echo.
echo  ================================================
echo.
echo   Sistema iniciado correctamente!
echo.
echo   Abre tu navegador en:
echo   http://localhost:3000
echo.
echo   Credenciales de acceso:
echo   Usuario:    dadcorv@gmail.com
echo   Contrasena: 123456
echo.
echo   Para DETENER el sistema:
echo   Cierra las 2 ventanas negras que se abrieron
echo  ================================================
echo.
echo  Esta ventana se puede cerrar.
pause
