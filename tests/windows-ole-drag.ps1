param([Parameter(Mandatory=$true)][string]$Instructions)
$ErrorActionPreference = 'Stop'
$probe = Get-Content -LiteralPath $Instructions -Raw | ConvertFrom-Json
$probeFile = (Resolve-Path -LiteralPath $probe.file).Path
$probeFolder = [IO.Path]::GetDirectoryName($probeFile)
if ($probeFolder -notlike '*\.dsh-prism-test-temp\desktop-ole-*') { throw 'Only synthetic OLE fixtures may be dragged' }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class PrismOleMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint first, uint second, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left; public int top; public int right; public int bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x; public int y; }
  public static uint ProcessAt(int x, int y) { uint process; GetWindowThreadProcessId(WindowFromPoint(new Point{x=x,y=y}), out process); return process; }
  public static uint RootProcessAt(int x, int y) { uint process; GetWindowThreadProcessId(GetAncestor(WindowFromPoint(new Point{x=x,y=y}),2), out process); return process; }
  public static long RootAt(int x, int y) { return GetAncestor(WindowFromPoint(new Point{x=x,y=y}),2).ToInt64(); }
}
'@
[PrismOleMouse]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
$shellView = New-Object -ComObject Shell.Application
$ownedWindow = $null
try {
  $shellView.Open($probeFolder)
  for ($attempt = 0; $attempt -lt 40 -and !$ownedWindow; $attempt++) {
    $ownedWindow = @($shellView.Windows()) | Where-Object { try { $_.Document.Folder.Self.Path -eq $probeFolder } catch { $false } } | Select-Object -Last 1
    if (!$ownedWindow) { Start-Sleep -Milliseconds 150 }
  }
  if (!$ownedWindow) { throw 'Synthetic fixture Explorer window did not open' }
  $windowHandle = [IntPtr]([Int64]$ownedWindow.HWND)
  $rootHandle = [PrismOleMouse]::GetAncestor($windowHandle, 2)
  if ($rootHandle -ne [IntPtr]::Zero) { $windowHandle = $rootHandle }
  [PrismOleMouse]::ShowWindow($windowHandle, 9) | Out-Null
  if (![PrismOleMouse]::SetWindowPos($windowHandle, [IntPtr](-1), 20, 100, 560, 650, 64)) { throw 'Could not position the synthetic Explorer window' }
  if (![PrismOleMouse]::SetForegroundWindow($windowHandle)) {
    $foregroundProcess = [uint32]0
    $foregroundThread = [PrismOleMouse]::GetWindowThreadProcessId([PrismOleMouse]::GetForegroundWindow(), [ref]$foregroundProcess)
    $helperThread = [PrismOleMouse]::GetCurrentThreadId()
    $inputJoined = [PrismOleMouse]::AttachThreadInput($helperThread, $foregroundThread, $true)
    try { [PrismOleMouse]::SetForegroundWindow($windowHandle) | Out-Null }
    finally { if ($inputJoined) { [PrismOleMouse]::AttachThreadInput($helperThread, $foregroundThread, $false) | Out-Null } }
  }
  $selected = $ownedWindow.Document.Folder.ParseName([IO.Path]::GetFileName($probeFile))
  $ownedWindow.Document.SelectItem($selected, 29)
  Start-Sleep -Milliseconds 400
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($windowHandle)
  $rows = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $stem = [IO.Path]::GetFileNameWithoutExtension($probeFile)
  $item = $null
  foreach ($row in $rows) {
    if ($row.Current.Name -eq [IO.Path]::GetFileName($probeFile) -or $row.Current.Name -eq $stem) {
      if ($row.Current.ControlType -eq [System.Windows.Automation.ControlType]::ListItem -or $row.Current.ControlType -eq [System.Windows.Automation.ControlType]::DataItem) { $item = $row; break }
    }
  }
  if (!$item) { throw 'Synthetic file item was not exposed by Explorer accessibility' }
  $bounds = $item.Current.BoundingRectangle
  if ($bounds.Width -le 0 -or $bounds.Height -le 0) { throw 'Synthetic file accessibility bounds are empty' }
  $point = @{ X = $bounds.Left + [Math]::Min(90, $bounds.Width / 2); Y = $bounds.Top + $bounds.Height / 2 }
  [PrismOleMouse]::SetCursorPos([int]$point.X, [int]$point.Y) | Out-Null
  $startProcess = [PrismOleMouse]::ProcessAt([int]$point.X, [int]$point.Y)
  for ($foregroundAttempt = 0; $foregroundAttempt -lt 5 -and (Get-Process -Id $startProcess).ProcessName -ne 'explorer'; $foregroundAttempt++) {
    [PrismOleMouse]::SetWindowPos($windowHandle, [IntPtr](-1), 20, 100, 560, 650, 64) | Out-Null
    [PrismOleMouse]::SetForegroundWindow($windowHandle) | Out-Null
    Start-Sleep -Milliseconds 180
    $startProcess = [PrismOleMouse]::ProcessAt([int]$point.X, [int]$point.Y)
  }
  if ((Get-Process -Id $startProcess).ProcessName -ne 'explorer') {
    $actualBounds = New-Object PrismOleMouse+Rect
    [PrismOleMouse]::GetWindowRect($windowHandle, [ref]$actualBounds) | Out-Null
    @{ sourcePoint=$point; accessibility=@{ left=$bounds.Left; top=$bounds.Top; width=$bounds.Width; height=$bounds.Height }; window=$actualBounds; sourceProcess=$startProcess; sourceName=(Get-Process -Id $startProcess).ProcessName; foreground=[PrismOleMouse]::GetForegroundWindow().ToInt64() } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath ([IO.Path]::Combine([IO.Path]::GetDirectoryName($Instructions), 'source-occlusion.json')) -Encoding utf8
    throw 'The synthetic Explorer source is occluded; no desktop drag was attempted'
  }
  # Raise only this fixture's Electron window. Other always-on-top applications
  # can otherwise cover the intended drop point between automation steps.
  $fixtureHandle = [IntPtr]([Int64]$probe.window)
  $fixtureProcess = [uint32]0
  [PrismOleMouse]::GetWindowThreadProcessId($fixtureHandle, [ref]$fixtureProcess) | Out-Null
  if ((Get-Process -Id $fixtureProcess).ProcessName -ne 'DeepSeek Harness') { throw 'The isolated fixture window no longer exists' }
  [PrismOleMouse]::SetWindowPos($fixtureHandle, [IntPtr](-1), 0, 0, 0, 0, 19) | Out-Null
  Start-Sleep -Milliseconds 120
  $targetProcess = [PrismOleMouse]::ProcessAt([int]$probe.x,[int]$probe.y)
  $targetRootProcess = [PrismOleMouse]::RootProcessAt([int]$probe.x,[int]$probe.y)
  $targetWindow = [PrismOleMouse]::RootAt([int]$probe.x,[int]$probe.y)
  if ((Get-Process -Id $targetProcess).ProcessName -ne 'DeepSeek Harness' -or $targetWindow -ne [Int64]$probe.window) { throw "Only the isolated Harness window may receive the fixture drop (actual=$targetWindow, expected=$($probe.window))" }
  [PrismOleMouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  try {
    Start-Sleep -Milliseconds 180
    for ($step = 1; $step -le 30; $step++) {
      [PrismOleMouse]::SetCursorPos([int]($point.X + ($probe.x - $point.X) * $step / 30), [int]($point.Y + ($probe.y - $point.Y) * $step / 30)) | Out-Null
      Start-Sleep -Milliseconds 30
    }
    Start-Sleep -Milliseconds 350
  } finally { [PrismOleMouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
  @{ source = 'Windows Explorer'; file = [IO.Path]::GetFileName($probeFile); sourceProcess=$startProcess; targetProcess=$targetProcess; targetRootProcess=$targetRootProcess } | ConvertTo-Json -Compress
} finally {
  if ($ownedWindow) { $ownedWindow.Quit() }
}
