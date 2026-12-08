@echo off
setlocal
set "ARENA_STRESS_CLIENT=%~dp0LifeInArena.exe"
set "ARENA_STRESS_REPORT_DIR=%LOCALAPPDATA%\LifeInArena\benchmarks"
"%~dp0arena-server\node.exe" "%~dp0arena-server\scripts\godot\stress.cjs" windows
set "result=%ERRORLEVEL%"
echo.
if "%result%"=="0" echo PASS
if "%result%"=="2" echo One or more performance targets were missed.
if "%result%"=="1" echo Benchmark could not finish.
if /I not "%~1"=="--no-pause" pause
exit /b %result%
