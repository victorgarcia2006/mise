# Manda bytes crudos (ESC/POS) a una cola de impresión de Windows con el tipo de dato RAW (winspool.drv).
# No cambia el controlador ni la cola: sirve con la impresora instalada como "Genérica / Solo texto".
param(
  [Parameter(Mandatory = $true)][string]$Printer,
  [Parameter(Mandatory = $true)][string]$File,
  [string]$DocName = 'Mise ticket',
  [int]$WaitSeconds = 15
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class MiseRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string name, out IntPtr h, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] bytes, int count, out int written);

  public static string Send(string printer, byte[] data, string docName) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "No se pudo abrir la impresora '" + printer + "' (error " + Marshal.GetLastWin32Error() + ").";
    try {
      var di = new DOCINFO { pDocName = docName, pOutputFile = null, pDataType = "RAW" };
      int job = StartDocPrinter(h, 1, di);
      if (job == 0) return "StartDocPrinter falló (error " + Marshal.GetLastWin32Error() + ").";
      try {
        if (!StartPagePrinter(h)) return "StartPagePrinter falló (error " + Marshal.GetLastWin32Error() + ").";
        int written;
        bool ok = WritePrinter(h, data, data.Length, out written);
        EndPagePrinter(h);
        if (!ok || written != data.Length) return "WritePrinter escribió " + written + " de " + data.Length + " bytes (error " + Marshal.GetLastWin32Error() + ").";
        return "OK " + written + " bytes, trabajo " + job;
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@

# Una cola "sin conexión" acepta el trabajo y lo deja esperando para siempre: mejor fallar rápido y decir por qué.
$q = Get-CimInstance Win32_Printer -Filter ("Name='" + $Printer.Replace("'", "''") + "'") -ErrorAction SilentlyContinue
if (-not $q) { Write-Output "No existe la cola '$Printer'. Colas: $((Get-Printer).Name -join ', ')"; exit 1 }
if ($q.WorkOffline) { Write-Output "La cola '$Printer' esta SIN CONEXION (puerto $($q.PortName)): la impresora no esta conectada o apagada. Conectala por USB, enciendela y vuelve a intentar."; exit 3 }

$bytes = [System.IO.File]::ReadAllBytes($File)
$result = [MiseRawPrinter]::Send($Printer, $bytes, $DocName)
Write-Output $result
if (-not $result.StartsWith('OK')) { exit 1 }

# El spooler acepta el trabajo al instante; "impreso" es cuando sale de la cola. Esperamos a que se vacíe.
$jobId = [int]($result -replace '.*trabajo ', '')
$deadline = (Get-Date).AddSeconds($WaitSeconds)
do {
  Start-Sleep -Milliseconds 400
  $j = Get-PrintJob -PrinterName $Printer -ID $jobId -ErrorAction SilentlyContinue
} while ($j -and (Get-Date) -lt $deadline)
if ($j) { Write-Output "PENDIENTE: el trabajo $jobId sigue en la cola ($($j.JobStatus))"; exit 4 }
Write-Output 'IMPRESO: el trabajo salio de la cola'
