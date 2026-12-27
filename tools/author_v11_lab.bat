@echo off
setlocal
cd /d "%~dp0.."
echo Ravenholdt V11 Tiled authoring preview. Official JSON will NOT be overwritten.
python tools\publish_tiled_battle_v11.py
if errorlevel 1 exit /b 1
echo To publish after review, run tools\publish_v11_lab.bat
endlocal
