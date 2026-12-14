package mx.mise.mise_comanda

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executors

/**
 * Transporte A del contrato: la tableta manda los bytes ESC/POS a la impresora térmica por USB host.
 * Sin paquetes de terceros: solo UsbManager. Canal "mx.mise/usb_printer":
 *   devices()                          -> lista de dispositivos USB candidatos a impresora
 *   print(bytes, vendorId?, productId?) -> bytes enviados (pide permiso al usuario si hace falta)
 */
class UsbPrinter(private val activity: Activity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val usb = activity.getSystemService(Context.USB_SERVICE) as UsbManager
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor() // un trabajo a la vez: la impresora no mezcla tickets
    private val pendingPermission = HashMap<String, (Boolean) -> Unit>()

    init {
        MethodChannel(messenger, CHANNEL).setMethodCallHandler(this)
        val filter = IntentFilter(ACTION_PERMISSION)
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val device: UsbDevice? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                if (device != null) synchronized(pendingPermission) { pendingPermission.remove(device.deviceName) }?.invoke(granted)
            }
        }
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED) else activity.registerReceiver(receiver, filter)
    }

    /** Una interfaz con salida en bloque (bulk OUT) sirve para imprimir. Primero la de clase 7 (impresora), luego las específicas del fabricante. */
    private fun bulkOut(device: UsbDevice): Pair<UsbInterface, UsbEndpoint>? {
        var fallback: Pair<UsbInterface, UsbEndpoint>? = null
        for (i in 0 until device.interfaceCount) {
            val itf = device.getInterface(i)
            if (itf.interfaceClass != UsbConstants.USB_CLASS_PRINTER && itf.interfaceClass != UsbConstants.USB_CLASS_VENDOR_SPEC) continue
            for (e in 0 until itf.endpointCount) {
                val ep = itf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.direction == UsbConstants.USB_DIR_OUT) {
                    if (itf.interfaceClass == UsbConstants.USB_CLASS_PRINTER) return Pair(itf, ep)
                    if (fallback == null) fallback = Pair(itf, ep)
                }
            }
        }
        return fallback
    }

    private fun candidates(): List<UsbDevice> = usb.deviceList.values.filter { bulkOut(it) != null }.sortedBy { d -> if ((0 until d.interfaceCount).any { d.getInterface(it).interfaceClass == UsbConstants.USB_CLASS_PRINTER }) 0 else 1 }

    private fun describe(d: UsbDevice): Map<String, Any?> = mapOf(
        "name" to d.deviceName,
        "vendorId" to d.vendorId,
        "productId" to d.productId,
        "productName" to (if (Build.VERSION.SDK_INT >= 21) d.productName else null),
        "manufacturer" to (if (Build.VERSION.SDK_INT >= 21) d.manufacturerName else null),
        "printerClass" to ((0 until d.interfaceCount).any { d.getInterface(it).interfaceClass == UsbConstants.USB_CLASS_PRINTER }),
        "hasPermission" to usb.hasPermission(d),
    )

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "devices" -> result.success(candidates().map(::describe))
            "print" -> {
                val bytes = call.argument<ByteArray>("bytes")
                if (bytes == null || bytes.isEmpty()) return result.error("BAD_ARGS", "No hay bytes que imprimir.", null)
                val vid = call.argument<Int>("vendorId")
                val pid = call.argument<Int>("productId")
                val device = candidates().firstOrNull { (vid == null || it.vendorId == vid) && (pid == null || it.productId == pid) }
                    ?: return result.error("NO_PRINTER", "No hay una impresora USB conectada a la tableta.", null)
                withPermission(device) { granted ->
                    if (!granted) result.error("PERMISSION_DENIED", "Android no dio permiso de usar la impresora USB.", null)
                    else io.execute {
                        try {
                            val n = write(device, bytes)
                            main.post { result.success(n) }
                        } catch (e: PrintError) {
                            main.post { result.error(e.code, e.message, null) }
                        } catch (e: Exception) {
                            main.post { result.error("IO_ERROR", e.message ?: "Error de USB.", null) }
                        }
                    }
                }
            }
            else -> result.notImplemented()
        }
    }

    private fun withPermission(device: UsbDevice, then: (Boolean) -> Unit) {
        if (usb.hasPermission(device)) return then(true)
        synchronized(pendingPermission) { pendingPermission[device.deviceName] = then }
        // Android 14 exige un PendingIntent explícito (con paquete) y mutable para que le añada el extra del permiso.
        val intent = Intent(ACTION_PERMISSION).setPackage(activity.packageName)
        val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        usb.requestPermission(device, PendingIntent.getBroadcast(activity, 0, intent, flags))
    }

    private class PrintError(val code: String, message: String) : Exception(message)

    private fun write(device: UsbDevice, bytes: ByteArray): Int {
        val (itf, ep) = bulkOut(device) ?: throw PrintError("NO_PRINTER", "La impresora ya no está conectada.")
        val conn = usb.openDevice(device) ?: throw PrintError("OPEN_FAILED", "No se pudo abrir la impresora USB.")
        try {
            if (!conn.claimInterface(itf, true)) throw PrintError("CLAIM_FAILED", "Otra aplicación está usando la impresora.")
            var sent = 0
            val chunk = 4096
            while (sent < bytes.size) {
                val len = minOf(chunk, bytes.size - sent)
                // El tiempo de espera es por bloque: una impresora sin papel o con la tapa abierta deja de aceptar datos.
                val n = conn.bulkTransfer(ep, bytes, sent, len, 8000)
                if (n < 0) throw PrintError("IO_ERROR", "La impresora dejó de responder tras $sent de ${bytes.size} bytes. Revisa papel, tapa y cable.")
                sent += n
            }
            return sent
        } finally {
            conn.close()
        }
    }

    companion object {
        const val CHANNEL = "mx.mise/usb_printer"
        const val ACTION_PERMISSION = "mx.mise.mise_comanda.USB_PERMISSION"
    }
}
