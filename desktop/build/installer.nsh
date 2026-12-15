; Removes the Explorer right-click entries when Diablo is uninstalled.
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\DiabloSend"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\DiabloSend"
!macroend
