@echo off
setlocal
cd /d "%~dp0.."
rem Legacy alias: keep one audited, validated, non-publishing authoring pipeline.
call tools\author_v11_lab.bat
exit /b %errorlevel%
