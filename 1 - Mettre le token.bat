@echo off
rem Sans cette ligne, le chiffrement echoue quand la fenetre est ouverte depuis PowerShell 7.
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0mettre-token.ps1"
pause
