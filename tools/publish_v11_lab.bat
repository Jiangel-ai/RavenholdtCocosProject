@echo off
setlocal
cd /d "%~dp0.."
echo Ravenholdt V11 Tiled authoring: audit - export - real TS validate - preview - review - publish.
echo No official JSON will be modified unless validation succeeds and you type the Scenario ID.
python tools\publish_tiled_battle_v11.py --publish
if errorlevel 1 (
  echo FAILED: official JSON was not published. Check the errors above.
  exit /b 1
)
echo Completed. Check build\generated\v11-lab-publication-report.json
endlocal
