/** Read-only Win32 window geometry. No capture, focus changes, hooks or application patching. */
// The helper lives for a short request lease. It never reads window titles or pixels.
export const WINDOW_VISIBILITY_CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class PrismWindowVisibility {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct PROCESSENTRY32 {
    public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID;
    public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase;
    public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExeFile;
  }
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr window, out uint key, out byte alpha, out uint flags);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attr, out RECT rect, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attr, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref PROCESSENTRY32 entry);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref PROCESSENTRY32 entry);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  static HashSet<uint> Ancestors(uint host, string executable) {
    var entries = new Dictionary<uint, PROCESSENTRY32>();
    var snap = CreateToolhelp32Snapshot(2, 0);
    if (snap == new IntPtr(-1)) return new HashSet<uint>();
    try {
      var entry = new PROCESSENTRY32(); entry.dwSize = (uint)Marshal.SizeOf(entry);
      if (Process32FirstW(snap, ref entry)) do { entries[entry.th32ProcessID] = entry; } while (Process32NextW(snap, ref entry));
    } finally { CloseHandle(snap); }
    var result = new HashSet<uint>(); var seen = new HashSet<uint>();
    PROCESSENTRY32 current;
    for (int depth=0; depth<12 && entries.TryGetValue(host, out current) && seen.Add(host); depth++) {
      host = current.th32ParentProcessID;
      PROCESSENTRY32 parent;
      if (entries.TryGetValue(host, out parent) && String.Equals(parent.szExeFile, executable, StringComparison.OrdinalIgnoreCase)) result.Add(host);
    }
    return result;
  }
  static bool Bounds(IntPtr window, out RECT rect) {
    if (DwmGetWindowAttribute(window, 9, out rect, Marshal.SizeOf(typeof(RECT))) != 0) return GetWindowRect(window, out rect);
    return rect.Right > rect.Left && rect.Bottom > rect.Top;
  }
  static string JsonRect(RECT r) { return "{\"x\":"+r.Left+",\"y\":"+r.Top+",\"width\":"+(r.Right-r.Left)+",\"height\":"+(r.Bottom-r.Top)+"}"; }
  public static string Sample(uint host, string executable) {
    var owners = Ancestors(host, executable);
    if (owners.Count == 0) return "{\"available\":false}";
    return SampleOwnedWindows(owners);
  }
  public static string SampleOwnedWindows(HashSet<uint> owners) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var windows = new List<IntPtr>(); var candidates = new List<IntPtr>();
    EnumWindows((window, data) => {
      uint pid; GetWindowThreadProcessId(window, out pid);
      int cloaked=0; DwmGetWindowAttribute(window, 14, out cloaked, 4);
      if (cloaked != 0) return true;
      if (owners.Contains(pid)) {
        var name = new StringBuilder(128); GetClassName(window, name, name.Capacity);
        if (name.ToString() == "Chrome_WidgetWin_1" && (IsWindowVisible(window) || IsIconic(window))
          && (GetWindowLong(window, -20) & 0x80) == 0) candidates.Add(window);
      }
      if (IsWindowVisible(window) && !IsIconic(window)) windows.Add(window);
      return true;
    }, IntPtr.Zero);
    // No guess when another native window could own this renderer.
    if (candidates.Count != 1) return "{\"available\":false}";
    var target = candidates[0]; RECT bounds;
    if (IsIconic(target)) return "{\"available\":true,\"minimized\":true}";
    if (!Bounds(target, out bounds)) return "{\"available\":false}";
    var covers = new List<string>(); bool found=false;
    foreach (var window in windows) {
      if (window == target) { found=true; break; }
      int ex = GetWindowLong(window, -20);
      if ((ex & 0x20) != 0) continue; // Transparent input overlays do not establish opaque coverage.
      if ((ex & 0x80000) != 0) {
        uint key, flags; byte alpha;
        if (!GetLayeredWindowAttributes(window, out key, out alpha, out flags) || flags != 2 || alpha != 255) continue;
      }
      RECT r; if (Bounds(window, out r) && r.Right > bounds.Left && r.Left < bounds.Right && r.Bottom > bounds.Top && r.Top < bounds.Bottom) covers.Add(JsonRect(r));
    }
    return found ? "{\"available\":true,\"minimized\":false,\"target\":"+JsonRect(bounds)+",\"covers\":["+String.Join(",", covers)+"]}" : "{\"available\":false}";
  }
}`
