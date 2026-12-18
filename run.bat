@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Musafir - setup and run
cd /d "%~dp0"

echo.
echo  ==========================================
echo    MUSAFIR  -  one-click setup and run
echo  ==========================================
echo.

rem ---------- 1. find Python 3.10+ ----------
set "PY="
where py >nul 2>&1 && (py -3.12 -c "import sys" >nul 2>&1 && set "PY=py -3.12")
if not defined PY where py >nul 2>&1 && (py -3 -c "import sys;assert sys.version_info>=(3,10)" >nul 2>&1 && set "PY=py -3")
if not defined PY where python >nul 2>&1 && (python -c "import sys;assert sys.version_info>=(3,10)" >nul 2>&1 && set "PY=python")
if not defined PY (
  echo [X] Python 3.10 or newer was not found.
  echo     Install Python 3.12 from https://www.python.org/downloads/
  echo     and tick "Add python.exe to PATH" during install. Then run this file again.
  pause & exit /b 1
)
for /f "delims=" %%v in ('%PY% --version') do echo [ok] %%v

rem ---------- 2. find Node.js ----------
where npm >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js was not found.
  echo     Install the LTS version from https://nodejs.org/ then run this file again.
  pause & exit /b 1
)
for /f "delims=" %%v in ('node --version') do echo [ok] Node %%v

rem ---------- 3. backend virtualenv + packages ----------
if not exist "backend\.venv\Scripts\python.exe" (
  echo [..] Creating Python virtual environment
  %PY% -m venv backend\.venv || (echo [X] Could not create the venv & pause & exit /b 1)
)
set "VPY=%~dp0backend\.venv\Scripts\python.exe"

rem reinstall only when requirements.txt changed
set "REQ_STAMP=backend\.venv\.req_installed"
set "NEED_PIP=1"
if exist "%REQ_STAMP%" (
  fc /b "backend\requirements.txt" "%REQ_STAMP%" >nul 2>&1 && set "NEED_PIP=0"
)
if "%NEED_PIP%"=="1" (
  echo [..] Installing backend packages. First time takes a few minutes.
  "%VPY%" -m pip install --upgrade pip >nul
  "%VPY%" -m pip install -r backend\requirements.txt
  if errorlevel 1 (echo [X] pip install failed. See the error above. & pause & exit /b 1)
  copy /y "backend\requirements.txt" "%REQ_STAMP%" >nul
) else (
  echo [ok] Backend packages up to date
)

rem ---------- 4. backend\.env with API keys ----------
if not exist "backend\.env" (
  copy /y "backend\.env.example" "backend\.env" >nul
  echo [ok] Created backend\.env from .env.example
)

call :readkey GROQ_API_KEY
call :readkey GEMINI_API_KEY
if "!GROQ_API_KEY!!GEMINI_API_KEY!"=="" (
  echo.
  echo  The AI needs at least one API key. They are saved only in backend\.env
  echo  on this computer, which git ignores, so they never get pushed.
  echo  Press Enter to skip a key.
  echo.
)
if "!GROQ_API_KEY!"=="" (
  set /p "GROQ_API_KEY=  Paste your Groq API key (starts with gsk_): "
  if not "!GROQ_API_KEY!"=="" call :writekey GROQ_API_KEY "!GROQ_API_KEY!"
)
if "!GEMINI_API_KEY!"=="" (
  set /p "GEMINI_API_KEY=  Paste your Gemini API key: "
  if not "!GEMINI_API_KEY!"=="" call :writekey GEMINI_API_KEY "!GEMINI_API_KEY!"
)
rem use Groq first and Gemini as fallback when both keys exist
if not "!GROQ_API_KEY!"=="" if not "!GEMINI_API_KEY!"=="" call :writekey LLM_PROVIDER auto
call :readkey GROQ_API_KEY
call :readkey GEMINI_API_KEY
if "!GROQ_API_KEY!!GEMINI_API_KEY!"=="" (
  echo [!] No API key set. Musafir will run with the rule-based planner only.
) else (
  if not "!GROQ_API_KEY!"=="" echo [ok] Groq key set
  if not "!GEMINI_API_KEY!"=="" echo [ok] Gemini key set
)

rem ---------- 4b. Firebase (sign in with Google / email) ----------
if exist "backend\secrets\firebase-service-account.json" (
  echo [ok] Firebase service account found - profiles will be saved to Firestore
) else (
  echo [!] backend\secrets\firebase-service-account.json not found.
  echo     Sign in with Google and email still works. To also save profiles to Firestore,
  echo     create the folder backend\secrets and put the service account file there
  echo     named firebase-service-account.json  ^(ask Usman for it, never commit it^).
)

rem ---------- 5. frontend packages ----------
set "NPM_STAMP=frontend\node_modules\.lock_installed"
set "NEED_NPM=1"
if exist "%NPM_STAMP%" (
  fc /b "frontend\package-lock.json" "%NPM_STAMP%" >nul 2>&1 && set "NEED_NPM=0"
)
if "%NEED_NPM%"=="1" (
  echo [..] Installing frontend packages
  pushd frontend
  call npm install --no-audit --no-fund
  if errorlevel 1 (popd & echo [X] npm install failed. See the error above. & pause & exit /b 1)
  popd
  copy /y "frontend\package-lock.json" "%NPM_STAMP%" >nul
) else (
  echo [ok] Frontend packages up to date
)

rem ---------- 6. free the ports if an old run is still going ----------
for %%P in (8000 5173) do (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr /r /c:":%%P .*LISTENING"') do (
    echo [..] Port %%P is busy, stopping old process %%a
    taskkill /f /pid %%a >nul 2>&1
  )
)

rem ---------- 7. load the travel guides into the vector store ----------
echo [..] Checking the travel knowledge base
pushd backend
"%VPY%" -c "from app.memory.vector_store import ensure_ingested; ensure_ingested()" || echo [!] Knowledge base check failed; the app will retry on first use.
popd

rem ---------- 8. start both servers ----------
echo [..] Starting backend on http://localhost:8000
start "Musafir backend" /d "%~dp0backend" cmd /k ""%VPY%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

echo [..] Starting frontend on http://localhost:5173
start "Musafir frontend" /d "%~dp0frontend" cmd /k npm run dev

echo [..] Waiting for the backend to come up
set /a tries=0
:wait_backend
set /a tries+=1
powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/health -TimeoutSec 2)|Out-Null;exit 0}catch{exit 1}" >nul 2>&1
if errorlevel 1 (
  if !tries! geq 60 (echo [!] Backend is slow to start. Check the "Musafir backend" window. & goto open)
  timeout /t 1 /nobreak >nul
  goto wait_backend
)
echo [ok] Backend is up

:open
timeout /t 3 /nobreak >nul
start "" http://localhost:5173
echo.
echo  Musafir is running:  http://localhost:5173
echo  Close the two "Musafir" windows to stop it.
echo.
pause
exit /b 0

rem ---------- helpers ----------
:readkey
set "%~1="
for /f "usebackq tokens=1,* delims==" %%a in ("backend\.env") do (
  if /i "%%a"=="%~1" set "%~1=%%b"
)
exit /b 0

:writekey
powershell -NoProfile -Command ^
  "$p='backend\.env'; $k='%~1'; $v='%~2'; $t=Get-Content $p -Raw; if($t -match ('(?m)^'+$k+'=')){ $t=[regex]::Replace($t,'(?m)^'+$k+'=.*$',$k+'='+$v) } else { $t=$t.TrimEnd()+[Environment]::NewLine+$k+'='+$v+[Environment]::NewLine }; Set-Content -Path $p -Value $t -NoNewline -Encoding utf8"
exit /b 0
