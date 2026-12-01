@echo off
setlocal
set "MAVEN_VERSION=3.9.9"
set "MAVEN_ROOT=%USERPROFILE%\.m2\wrapper\dists"
set "MAVEN_HOME=%MAVEN_ROOT%\apache-maven-%MAVEN_VERSION%"
set "MAVEN_CMD=%MAVEN_HOME%\bin\mvn.cmd"

if not exist "%MAVEN_CMD%" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $root='%MAVEN_ROOT%'; $version='%MAVEN_VERSION%'; New-Item -ItemType Directory -Force -Path $root | Out-Null; $url='https://archive.apache.org/dist/maven/maven-3/' + $version + '/binaries/apache-maven-' + $version + '-bin.zip'; $zip=Join-Path $env:TEMP ('apache-maven-' + $version + '-bin.zip'); Invoke-WebRequest -Uri $url -OutFile $zip; $expected='8beac8d11ef208f1e2a8df0682b9448a9a363d2ad13ca74af43705549e72e74c9378823bf689287801cbbfc2f6ea9596201d19ccacfdfb682ee8a2ff4c4418ba'; $actual=(Get-FileHash -Path $zip -Algorithm SHA512).Hash.ToLower(); if ($actual -ne $expected) { Remove-Item -LiteralPath $zip -Force; throw 'Maven archive SHA-512 verification failed.' }; Expand-Archive -LiteralPath $zip -DestinationPath $root -Force; Remove-Item -LiteralPath $zip -Force"
  if errorlevel 1 exit /b 1
)

call "%MAVEN_CMD%" %*
exit /b %errorlevel%
