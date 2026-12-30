; O Scriptorium original também cria atalhos chamados "Scriptorium". Sem isto, o nosso ficaria no lugar deles.
!macro keepOriginalShortcut FOLDER
  ${If} ${FileExists} "${FOLDER}\Scriptorium.lnk"
  ${AndIfNot} ${FileExists} "${FOLDER}\Scriptorium original.lnk"
    Rename "${FOLDER}\Scriptorium.lnk" "${FOLDER}\Scriptorium original.lnk"
  ${EndIf}
!macroend

!macro customInit
  Push $0
  ; Se a instalação anterior já se chamava assim, o atalho é nosso.
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" ShortcutName
  ${If} $0 != "${SHORTCUT_NAME}"
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Programs\Scriptorium\Scriptorium.exe"
    !insertmacro keepOriginalShortcut "$DESKTOP"
    !insertmacro keepOriginalShortcut "$SMPROGRAMS"
  ${EndIf}
  ClearErrors
  Pop $0
!macroend
