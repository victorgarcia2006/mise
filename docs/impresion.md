# Impresión en la WW-POS58U (spike de 90 minutos)

Impresora: WW-POS58U, 58 mm, USB, sin ficha técnica. Se asume ESC/POS genérico: 384 puntos de ancho, 32 columnas, probablemente sin cortador y sin garantía de QR nativo.

## Estado

| Prueba | Resultado |
|---|---|
| Bytes ESC/POS generados (ticket de prueba, comanda, cuenta con QR) | Hecho, con pruebas: `apps/api/test/escpos.spec.ts` (18) y `print.e2e.spec.ts` (14). Binarios en `docs/capturas/impresion/`. |
| QR impreso como imagen: se lee | Hecho en el binario: se reconstruyó la imagen enviada y OpenCV la decodificó (238 caracteres). Falta leerlo con un teléfono sobre el papel. |
| Envío crudo por el spooler de Windows | La cola aceptó el trabajo RAW (`StartDocPrinter` + `WritePrinter`, trabajo creado en la cola «POS 58»). **No salió papel**: ver «Lo que bloquea». |
| Acentos y ñ en papel | **Pendiente de papel.** Hay un ticket que imprime las variantes para elegir. |
| Cuenta/comanda con avance de papel | Generados; **pendiente de papel**. |

### Lo que bloquea la prueba en papel
En esta laptop la cola **«POS 58»** (controlador «Generic / Text Only», puerto `USB001`) está **sin conexión** (`WorkOffline = True`) y Windows no tiene ningún dispositivo `USBPRINT` registrado: lo conectado son teclados, ratones y hubs. O la impresora no está conectada/encendida, o la cola se creó antes de conectarla. Sin dispositivo, un trabajo RAW se queda en la cola con tamaño 0 para siempre (así quedaron mis dos primeros intentos; los borré). `raw-print.ps1` ahora lo detecta y falla de inmediato con ese motivo.

**Qué hacer:** conecta la impresora por USB, enciéndela (con papel) y revisa que la cola deje de estar sin conexión:
```powershell
Get-Printer "POS 58" | Format-List Name,PrinterStatus,PortName,DriverName
(Get-CimInstance Win32_Printer -Filter "Name='POS 58'").WorkOffline   # debe decir False
```
Si el puerto cambió (por ejemplo `USB002`) o la cola tiene otro nombre, usa ese nombre en `--printer`. No hace falta cambiar el controlador.

## Cómo probar (3 comandos)
```powershell
cd apps/api; npm run build
node dist/print/cli.js test --page PC858 --out ../../.tools/print     # también PC850 y ASCII
cd ../print-agent; npm install
node send.mjs ../../.tools/print/test-PC858.bin --printer "POS 58"
```
Mira el papel y compara con `docs/capturas/impresion/test-PC858.txt`:

1. **Ancho:** las dos líneas de 32 caracteres deben caber sin partirse. Si parten antes, la impresora tiene menos columnas (se ajusta `PAPER_COLS`).
2. **Estilos:** negritas, doble tamaño y doble alto.
3. **Acentos:** `PC858`, `PC850`, `ESC t 16` y `ESC t 0` imprimen la misma frase. **La línea que se lea bien dice qué página usar**: si es PC858 o PC850, nada que cambiar; si es otra, avísame cuál. Si ninguna se lee bien, usa `PRINT_CODE_PAGE=ASCII` (quita los acentos solos; también hay `test-ASCII.bin`).
4. **Logo** de 192 puntos centrado y **QR** de 57×57 módulos a 5 puntos. Escanéalo con el teléfono: debe leer `MISE-PRUEBA|https://mise.example/prueba…`.
5. **Fin:** el papel avanza 6 líneas para arrancar el ticket. Si la impresora sí tiene cortador, dímelo y se agrega (hoy no se envía ningún comando de corte).

Si algo sale como basura o la impresora se queda en blanco, no son los acentos: prueba con `--page ASCII` y avísame qué imprimió.

## Print Agent en vivo
```powershell
$env:API_URL = "http://localhost:3000"      # o la URL pública del backend
$env:AGENT_TOKEN = "<el mismo AGENT_TOKEN del backend>"
$env:PRINTER_NAME = "POS 58"
cd apps/print-agent; npm start
```
En la API: `PATCH /settings {"printTransport":"agent"}` y confirma una comanda: el trabajo llega al agente y este responde `sent`/`printed`/`failed` con el motivo. `DRY_RUN=true` recibe y confirma sin imprimir (prueba de conexión).

Verificado con la API real y la impresora desconectada: el agente recibió el trabajo, falló con «La cola 'POS 58' está SIN CONEXIÓN…» y el trabajo quedó `failed` con ese texto; con `DRY_RUN` quedó `printed`.

## Qué se manda
- `docs/capturas/impresion/test-PC858.bin` (ticket de prueba, 25 582 bytes: `1b 40 1b 74 13` = reinicio + PC858, texto, dos imágenes `1d 76 30 00 30 00 …` de 384 puntos de ancho, avance `1b 64 06` al final). También `test-PC850.bin`, `test-ASCII.bin`, `kitchen-PC858.bin` (287 bytes, sin imágenes) y `bill-PC858.bin` (cuenta con QR).
- `*.txt`: el texto y estilos línea por línea. `*-imagen1.png` (logo) y `*-imagen2.png` (QR): exactamente lo que se envía, reconstruido de los bytes.
