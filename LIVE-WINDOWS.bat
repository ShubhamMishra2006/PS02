@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node >nul 2>&1
if errorlevel 1 goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto neednode
node server.js --local-live
set "result=%errorlevel%"
goto finish
:neednode
echo Install Node.js 24 or newer and restart VS Code.
set "result=1"
:finish
popd
if not defined CI pause
exit /b %result%
