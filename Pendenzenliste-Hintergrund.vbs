' Startet den lokalen Dienst der Pendenzenliste (inkl. automatischer Zeiterfassung) unsichtbar
' im Hintergrund -- fuer den Autostart bei der Windows-Anmeldung. Oeffnet KEIN Fenster.
' Waechter: beendet sich der Dienst unerwartet (Absturz), wird er nach 15 Sekunden neu
' gestartet. Laeuft der Dienst bereits (Port 3001 belegt), wird nur gewartet.
' Einrichten: Zeiterfassung-Autostart-einrichten.ps1 (legt eine Verknuepfung im Autostart an).

Option Explicit
Dim WshShell, fso, skriptOrdner, versuche, code, beginn
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

skriptOrdner = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = skriptOrdner & "\backend"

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

versuche = 0
Do
  If DienstLaeuft() Then
    WScript.Sleep 60000
  Else
    versuche = versuche + 1
    beginn = Now
    ' Laeuft bis der Dienst endet (True = warten).
    code = WshShell.Run("cmd /c npm start", 0, True)
    ' Lief er laenger als 2 Minuten, war es kein Startfehler -> Zaehler zuruecksetzen.
    If DateDiff("s", beginn, Now) > 120 Then versuche = 0
    ' Mehr als 20 schnelle Abbrueche hintereinander: aufgeben (z.B. Node fehlt).
    If versuche > 20 Then Exit Do
    WScript.Sleep 15000
  End If
Loop
