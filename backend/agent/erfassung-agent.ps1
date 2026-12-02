# Erfassungs-Agent der Zeiterfassung (Auftragsmanagement).
# Wird vom lokalen Node-Dienst gestartet (backend/src/erfassung/agent.js) und laeuft unsichtbar:
#  - fragt alle paar Sekunden das Vordergrundfenster (Programm, Titel) und die Leerlaufzeit ab
#  - zeigt das Taskleistensymbol mit Menue und registriert die Tastenkuerzel
#  - schreibt JSON-Zeilen auf stdout, liest Befehle (JSON-Zeilen) von stdin
# Es werden KEINE Bildschirminhalte, Tastatureingaben, Dokument- oder Mailinhalte gelesen.
# Endet automatisch, wenn der Node-Dienst beendet wird (stdin geschlossen).

param(
  [int]$Intervall = 2,
  [string]$TastenSchnell = 'Ctrl+Alt+Z',
  [string]$TastenMandant = 'Ctrl+Alt+M',
  [string]$Icon = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type -ReferencedAssemblies System.Windows.Forms @"
using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public static class ZeAgent {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII p);
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr h, int id);

  public static long Fenster() { return GetForegroundWindow().ToInt64(); }
  public static string Titel(long h) {
    var sb = new StringBuilder(1024);
    GetWindowText(new IntPtr(h), sb, 1024);
    return sb.ToString();
  }
  public static uint Prozess(long h) { uint p; GetWindowThreadProcessId(new IntPtr(h), out p); return p; }
  public static uint Leerlauf() {
    var l = new LII(); l.cbSize = (uint)Marshal.SizeOf(typeof(LII));
    if (!GetLastInputInfo(ref l)) return 0;
    return unchecked((uint)Environment.TickCount - l.dwTime);
  }
}

public class ZeTasten : NativeWindow, IDisposable {
  public readonly ConcurrentQueue<int> Gedrueckt = new ConcurrentQueue<int>();
  public ZeTasten() { CreateHandle(new CreateParams()); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0312) Gedrueckt.Enqueue(m.WParam.ToInt32());
    base.WndProc(ref m);
  }
  public bool Registriere(int id, uint mods, uint vk) { return ZeAgent.RegisterHotKey(Handle, id, mods | 0x4000, vk); }
  public void Dispose() { ZeAgent.UnregisterHotKey(Handle, 1); ZeAgent.UnregisterHotKey(Handle, 2); DestroyHandle(); }
}
"@

function Senden($objekt) {
  [Console]::Out.WriteLine(($objekt | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}

function Tasten-Lesen([string]$text) {
  $mods = 0; $vk = 0
  foreach ($teil in ($text -split '\+')) {
    $t = $teil.Trim()
    switch -regex ($t) {
      '^(ctrl|strg|control)$' { $mods = $mods -bor 2; continue }
      '^alt$' { $mods = $mods -bor 1; continue }
      '^(shift|umschalt)$' { $mods = $mods -bor 4; continue }
      '^win$' { $mods = $mods -bor 8; continue }
      default { try { $vk = [int][System.Windows.Forms.Keys]::Parse([System.Windows.Forms.Keys], $t, $true) } catch { $vk = 0 } }
    }
  }
  return @{ mods = $mods; vk = $vk }
}

# ---- Prozessnamen zwischenspeichern (Get-Process ist vergleichsweise teuer) ----
$prozesse = @{}
function Prozess-Info([uint32]$id) {
  if ($prozesse.ContainsKey($id)) { return $prozesse[$id] }
  $info = @{ name = ''; pfad = '' }
  try {
    $p = Get-Process -Id $id
    $info.name = $p.ProcessName
    try { $info.pfad = [string]$p.Path } catch { }
  } catch { }
  if ($prozesse.Count -gt 500) { $prozesse.Clear() }
  $prozesse[$id] = $info
  return $info
}

# Explorer: Ordnerpfad des aktiven Fensters (nur bei Fensterwechsel abgefragt).
$shell = $null
function Explorer-Pfad([long]$hwnd) {
  try {
    if (-not $script:shell) { $script:shell = New-Object -ComObject Shell.Application }
    foreach ($w in $script:shell.Windows()) {
      try { if ([long]$w.HWND -eq $hwnd) { return [string]$w.Document.Folder.Self.Path } } catch { }
    }
  } catch { }
  return ''
}

# ---- Taskleistensymbol ----
$symbol = New-Object System.Windows.Forms.NotifyIcon
if ($Icon -and (Test-Path $Icon)) { $symbol.Icon = New-Object System.Drawing.Icon $Icon }
else { $symbol.Icon = [System.Drawing.SystemIcons]::Application }
$symbol.Text = 'Zeiterfassung – läuft'
$symbol.Visible = $true

$menue = New-Object System.Windows.Forms.ContextMenuStrip
$mSchnell = $menue.Items.Add("Schnellerfassung ($TastenSchnell)")
$mMandant = $menue.Items.Add("Mandant setzen ($TastenMandant)")
$mUebersicht = $menue.Items.Add('Tagesübersicht öffnen')
[void]$menue.Items.Add('-')
$mPause = $menue.Items.Add('Erfassung pausieren')
[void]$menue.Items.Add('-')
$mBeenden = $menue.Items.Add('Erfassung beenden')
$symbol.ContextMenuStrip = $menue

$mSchnell.add_Click({ Senden @{ t = 'aktion'; aktion = 'schnell' } })
$mMandant.add_Click({ Senden @{ t = 'aktion'; aktion = 'mandant' } })
$mUebersicht.add_Click({ Senden @{ t = 'aktion'; aktion = 'uebersicht' } })
$mPause.add_Click({ Senden @{ t = 'aktion'; aktion = $(if ($script:pausiert) { 'fortsetzen' } else { 'pausieren' }) } })
$mBeenden.add_Click({ Senden @{ t = 'aktion'; aktion = 'beenden' } })
$symbol.add_MouseDoubleClick({ Senden @{ t = 'aktion'; aktion = 'uebersicht' } })
$symbol.add_BalloonTipClicked({ Senden @{ t = 'aktion'; aktion = $script:ballonAktion } })

$script:pausiert = $false
$script:ballonAktion = 'uebersicht'

# ---- Tastenkuerzel ----
$tasten = New-Object ZeTasten
$ts = Tasten-Lesen $TastenSchnell
$tm = Tasten-Lesen $TastenMandant
$okS = $false; $okM = $false
if ($ts.vk -ne 0) { $okS = $tasten.Registriere(1, $ts.mods, $ts.vk) }
if ($tm.vk -ne 0) { $okM = $tasten.Registriere(2, $tm.mods, $tm.vk) }
Senden @{ t = 'bereit'; pid = $PID; tastenSchnell = $okS; tastenMandant = $okM }

# ---- Befehle von Node (stdin, asynchron gelesen) ----
$eingabe = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:lesen = $eingabe.ReadLineAsync()

function Befehl($b) {
  switch ($b.befehl) {
    'status' {
      $script:pausiert = [bool]$b.pausiert
      $mPause.Text = $(if ($script:pausiert) { 'Erfassung fortsetzen' } else { 'Erfassung pausieren' })
      $text = [string]$b.text
      if (-not $text) { $text = $(if ($script:pausiert) { 'Zeiterfassung – pausiert' } else { 'Zeiterfassung – läuft' }) }
      if ($text.Length -gt 63) { $text = $text.Substring(0, 63) }
      $symbol.Text = $text
    }
    'hinweis' {
      $script:ballonAktion = $(if ($b.aktion) { [string]$b.aktion } else { 'uebersicht' })
      $symbol.ShowBalloonTip(10000, [string]$b.titel, [string]$b.text, [System.Windows.Forms.ToolTipIcon]::Info)
    }
    'beenden' { [System.Windows.Forms.Application]::Exit() }
  }
}

# ---- Abfrage-Takt ----
$letzterSchluessel = ''
$letzterPfad = ''
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(1, $Intervall) * 1000
$timer.add_Tick({
  try {
    # Befehle
    while ($script:lesen.IsCompleted) {
      $zeile = $script:lesen.Result
      if ($null -eq $zeile) { [System.Windows.Forms.Application]::Exit(); return }
      if ($zeile.Trim()) { try { Befehl ($zeile | ConvertFrom-Json) } catch { } }
      $script:lesen = $eingabe.ReadLineAsync()
    }
    # Tastenkuerzel
    $id = 0
    while ($tasten.Gedrueckt.TryDequeue([ref]$id)) {
      Senden @{ t = 'aktion'; aktion = $(if ($id -eq 1) { 'schnell' } else { 'mandant' }) }
    }
    # Vordergrundfenster
    $h = [ZeAgent]::Fenster()
    $titel = ''; $name = ''; $exe = ''
    if ($h -ne 0) {
      $titel = [ZeAgent]::Titel($h)
      $info = Prozess-Info ([ZeAgent]::Prozess($h))
      $name = $info.name; $exe = $info.pfad
    }
    $schluessel = "$h|$titel"
    if ($schluessel -ne $script:letzterSchluessel) {
      $script:letzterPfad = $(if ($name -eq 'explorer' -and $titel) { Explorer-Pfad $h } else { '' })
      $script:letzterSchluessel = $schluessel
    }
    Senden @{
      t = 'abfrage'
      zeit = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      programm = $name
      exe = $exe
      titel = $titel
      pfad = $script:letzterPfad
      leerlaufMs = [ZeAgent]::Leerlauf()
    }
  } catch {
    Senden @{ t = 'fehler'; text = $_.Exception.Message }
  }
})
$timer.Start()

try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $timer.Stop()
  $tasten.Dispose()
  $symbol.Visible = $false
  $symbol.Dispose()
}
