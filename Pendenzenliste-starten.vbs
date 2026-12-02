' Startet die Pendenzenliste im Hintergrund und oeffnet sie als eigenstaendiges Fenster.
' Dieses Skript bleibt an seinem Ort liegen -- fuer den Desktop erstellst du eine
' VERKNUEPFUNG (Rechtsklick -> Senden an -> Desktop), nicht eine Kopie der Datei.

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

Function DienstLaeuft()
  ' Antwortet der Dienst auf localhost:3001? (sprachunabhaengig, ohne netstat)
  Dim http
  DienstLaeuft = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 2000, 2000, 2000, 2000
  http.open "GET", "http://localhost:3001/api/auth/status", False
  http.send
  If Err.Number = 0 Then DienstLaeuft = (http.status > 0)
  Err.Clear
  On Error GoTo 0
End Function


skriptOrdner = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = skriptOrdner & "\backend"

' Server im Hintergrund starten (kein sichtbares Konsolenfenster) -- ausser er laeuft schon
' (z.B. ueber den Autostart der Zeiterfassung, Pendenzenliste-Hintergrund.vbs).
If Not DienstLaeuft() Then
  WshShell.Run "cmd /c npm start", 0, False
  ' Kurz warten, bis der Server bereit ist
  WScript.Sleep 5000
End If

' Edge im App-Modus oeffnen: eigenes Fenster ohne Tabs/Adressleiste, mit dem
' Pendenzen-Icon in der Taskleiste. Faellt auf den Standardbrowser zurueck,
' falls Edge nicht gefunden wird.
edge1 = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
edge2 = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"

If fso.FileExists(edge1) Then
  WshShell.Run """" & edge1 & """ --app=http://localhost:3001 --window-size=1280,900", 1, False
ElseIf fso.FileExists(edge2) Then
  WshShell.Run """" & edge2 & """ --app=http://localhost:3001 --window-size=1280,900", 1, False
Else
  WshShell.Run "http://localhost:3001"
End If
