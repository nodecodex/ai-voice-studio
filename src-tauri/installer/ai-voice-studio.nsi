!include "MUI2.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.2.0"
!endif

Name "AI Voice Studio"
OutFile "C:\cargo-target\ai-voice-studio\release\bundle\nsis\AI-Voice-Studio_${APP_VERSION}_x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\AI Voice Studio"
InstallDirRegKey HKCU "Software\AIVoiceStudioDesktop" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "..\icons\icon.ico"
!define MUI_UNICON "..\icons\icon.ico"
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\ai-voice-studio-desktop.exe"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

!macro CloseRunningApp
  nsExec::Exec 'taskkill.exe /IM ai-voice-studio-desktop.exe /T /F'
  Pop $0
  Sleep 700
!macroend

Section "AI Voice Studio Desktop" SecMain
  SectionIn RO
  !insertmacro CloseRunningApp
  SetOutPath "$INSTDIR"
  File "C:\cargo-target\ai-voice-studio\release\ai-voice-studio-desktop.exe"
  File "..\icons\icon.ico"

  WriteRegStr HKCU "Software\AIVoiceStudioDesktop" "InstallDir" "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "DisplayName" "AI Voice Studio"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "Publisher" "AI Voice Studio"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop" "NoRepair" 1

  CreateDirectory "$SMPROGRAMS\AI Voice Studio"
  CreateShortcut "$SMPROGRAMS\AI Voice Studio\AI Voice Studio.lnk" "$INSTDIR\ai-voice-studio-desktop.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\AI Voice Studio\Uninstall AI Voice Studio.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\AI Voice Studio.lnk" "$INSTDIR\ai-voice-studio-desktop.exe" "" "$INSTDIR\icon.ico"
SectionEnd

Section "Uninstall"
  !insertmacro CloseRunningApp
  Delete "$DESKTOP\AI Voice Studio.lnk"
  Delete "$SMPROGRAMS\AI Voice Studio\AI Voice Studio.lnk"
  Delete "$SMPROGRAMS\AI Voice Studio\Uninstall AI Voice Studio.lnk"
  RMDir "$SMPROGRAMS\AI Voice Studio"
  Delete "$INSTDIR\ai-voice-studio-desktop.exe"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIVoiceStudioDesktop"
  DeleteRegKey HKCU "Software\AIVoiceStudioDesktop"
SectionEnd
