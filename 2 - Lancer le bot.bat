@echo off
chcp 65001 >nul
title Bot musique
cd /d "%~dp0"
"node_modules\node\bin\node.exe" bot.js %*
pause
