/** Real Win32 z-order/geometry using only owned, non-activating windows far off screen. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { WINDOW_VISIBILITY_CSHARP } from '../src/theme/host/window-visibility-probe.ts'
import { coveredWindowRatio } from '../src/theme/shared/window-visibility.ts'

assert.equal(process.platform, 'win32')
const fixture = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class PrismOwnedWindowsTest {
  delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct WNDCLASS {
    public uint style; public WndProc proc; public int extraClass, extraWindow;
    public IntPtr instance, icon, cursor, brush; public string menu, name;
  }
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern ushort RegisterClassW(ref WNDCLASS wc);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowExW(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr data);
  [DllImport("user32.dll")] static extern IntPtr DefWindowProcW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int command);
  static WndProc proc = DefWindowProcW;
  public static string Run() {
    var before=GetForegroundWindow();
    var cls=new WNDCLASS(); cls.proc=proc; cls.name="Chrome_WidgetWin_1"; RegisterClassW(ref cls);
    IntPtr target=IntPtr.Zero, cover=IntPtr.Zero, cover2=IntPtr.Zero;
    try {
      target=CreateWindowExW(0x08000000,"Chrome_WidgetWin_1","",0x90000000,-20000,-20000,1000,800,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
      cover=CreateWindowExW(0x08000080,"Chrome_WidgetWin_1","",0x90000000,-20000,-20000,790,800,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
      cover2=CreateWindowExW(0x08000080,"Chrome_WidgetWin_1","",0x90000000,-20000,-20000,790,800,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
      if(target==IntPtr.Zero || cover==IntPtr.Zero || cover2==IntPtr.Zero) throw new Exception("Owned test HWND creation failed");
      var owners=new HashSet<uint>(); owners.Add((uint)Process.GetCurrentProcess().Id);
      SetWindowPos(cover,IntPtr.Zero,-20000,-20000,790,800,0x10);
      SetWindowPos(cover2,IntPtr.Zero,-20000,-20000,790,800,0x10);
      var at79=PrismWindowVisibility.SampleOwnedWindows(owners);
      SetWindowPos(cover,IntPtr.Zero,-20000,-20000,800,800,0x10);
      var at80=PrismWindowVisibility.SampleOwnedWindows(owners);
      SetWindowPos(cover,IntPtr.Zero,-18000,-20000,800,800,0x10);
      SetWindowPos(cover2,IntPtr.Zero,-18000,-20000,790,800,0x10);
      var resumed=PrismWindowVisibility.SampleOwnedWindows(owners);
      if(before!=GetForegroundWindow()) throw new Exception("Test must not change foreground window");
      return "{\"at79\":"+at79+",\"at80\":"+at80+",\"resumed\":"+resumed+",\"foregroundUnchanged\":true}";
    } finally { if(cover2!=IntPtr.Zero)DestroyWindow(cover2); if(cover!=IntPtr.Zero)DestroyWindow(cover); if(target!=IntPtr.Zero)DestroyWindow(target); }
  }
}`
const script = `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${WINDOW_VISIBILITY_CSHARP}\n${fixture.replace(/^using .+;$/gm, '')}\n'@\n[Console]::WriteLine([PrismOwnedWindowsTest]::Run())`
const child = spawn(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let output = '', errors = ''
child.stdout.on('data', chunk => { output += chunk }); child.stderr.on('data', chunk => { errors += chunk })
const timer = setTimeout(() => child.kill(), 20000)
const code = await new Promise((done, reject) => { child.once('error', reject); child.once('close', done) })
clearTimeout(timer)
assert.equal(code, 0, errors)
const samples = JSON.parse(output.trim())
for (const [name, ratio] of [['at79', .79], ['at80', .8], ['resumed', 0]]) {
  assert.equal(samples[name].available, true, name)
  assert.equal(coveredWindowRatio(samples[name].target, samples[name].covers), ratio, name)
}
assert.equal(samples.foregroundUnchanged, true)
const directory = resolve('.artifacts/window-visibility-win32-20261212')
await mkdir(directory, { recursive: true })
await writeFile(join(directory, 'result.json'), JSON.stringify({ checks: ['real Win32 windows at 79% and 80%, duplicate cover counted once', 'moving owned covers away restores zero coverage', 'non-activating off-screen windows leave foreground unchanged'], errors: [], samples,
  limits: ['Tests owned off-screen HWND geometry, not the daily Harness window or compositor scheduling.'] }, null, 2))
console.log('Win32 geometry: 79%, 80%, resume passed; foreground unchanged.')
