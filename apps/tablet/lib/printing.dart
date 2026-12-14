import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'models.dart';

/// Una impresora USB que Android ve conectada a la tableta.
class UsbPrinterInfo {
  UsbPrinterInfo(Json j)
      : vendorId = j['vendorId'] as int,
        productId = j['productId'] as int,
        name = ((j['productName'] as String?)?.trim().isNotEmpty ?? false) ? (j['productName'] as String).trim() : 'Impresora USB',
        manufacturer = (j['manufacturer'] as String?)?.trim() ?? '',
        hasPermission = j['hasPermission'] == true;

  final int vendorId;
  final int productId;
  final String name;
  final String manufacturer;
  final bool hasPermission;

  String get id => '${vendorId.toRadixString(16).padLeft(4, '0')}:${productId.toRadixString(16).padLeft(4, '0')}';
}

class PrintException implements Exception {
  PrintException(this.code, this.message);
  final String code;
  final String message;
  @override
  String toString() => message;
}

/// El enlace con la impresora (PrintTransport del lado de la tableta). En pruebas se sustituye por uno falso.
abstract class PrinterLink {
  Future<List<UsbPrinterInfo>> devices();

  /// Manda los bytes y devuelve cuántos aceptó la impresora. Lanza [PrintException].
  Future<int> send(Uint8List bytes);
}

/// Transporte A: USB host de Android, por el canal nativo `UsbPrinter.kt`.
class UsbHostLink implements PrinterLink {
  static const _channel = MethodChannel('mx.mise/usb_printer');

  static bool get available => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  @override
  Future<List<UsbPrinterInfo>> devices() async {
    if (!available) return const [];
    final r = await _channel.invokeListMethod<Map<dynamic, dynamic>>('devices') ?? const [];
    return r.map((e) => UsbPrinterInfo(Map<String, dynamic>.from(e))).toList();
  }

  @override
  Future<int> send(Uint8List bytes) async {
    if (!available) throw PrintException('NO_PRINTER', 'Este dispositivo no puede imprimir por USB.');
    try {
      return await _channel.invokeMethod<int>('print', {'bytes': bytes}) ?? 0;
    } on PlatformException catch (e) {
      throw PrintException(e.code, e.message ?? 'No se pudo imprimir.');
    }
  }
}

/// Recibe los PrintJob del servidor y los imprime en esta tableta si el servidor usa el transporte `usb_host`.
///
/// - Sin impresora conectada no responde nada: otra tableta podría tenerla. El trabajo sigue en cola.
/// - Con impresora: manda los bytes y confirma `sent` (la tableta no sabe si ya salió el papel) o `failed` con el motivo.
/// - Un trabajo se imprime una sola vez por sesión aunque el servidor lo reenvíe.
class PrintCoordinator extends ChangeNotifier {
  PrintCoordinator({
    required this.link,
    required this.transport,
    required this.ack,
    required this.fetchQueued,
  });

  final PrinterLink link;
  final Future<String> Function() transport;
  final Future<void> Function(String jobId, String status, String? error) ack;
  final Future<List<Json>> Function() fetchQueued;

  final _seen = <String>{};
  Future<void> _chain = Future.value();

  /// Último resultado para mostrarlo al mesero ("Impresa la comanda 12", "Sin papel…").
  String? lastMessage;
  bool lastFailed = false;
  int printed = 0;

  void onJob(Json job) {
    _chain = _chain.then((_) => _handle(job)).catchError((Object _) {});
  }

  /// Al conectarse: recoge lo que quedó en cola mientras la tableta estaba apagada o sin red.
  Future<void> catchUp() async {
    try {
      for (final j in await fetchQueued()) {
        onJob(j);
      }
    } catch (_) {}
  }

  Future<void> _handle(Json job) async {
    final id = job['id'] as String?;
    final b64 = job['escposBase64'] as String?;
    if (id == null || b64 == null || _seen.contains(id) || job['status'] != 'queued') return;
    if (await transport() != 'usb_host') return;
    final printers = await link.devices();
    if (printers.isEmpty) return;
    _seen.add(id);
    final kind = job['kind'] == 'kitchen_ticket' ? 'comanda' : 'cuenta';
    try {
      await link.send(base64Decode(b64));
      await ack(id, 'sent', null);
      printed++;
      _say('Se envió la $kind a ${printers.first.name}.', failed: false);
    } on PrintException catch (e) {
      await _fail(id, e.message);
    } catch (e) {
      await _fail(id, 'No se pudo imprimir: $e');
    }
  }

  Future<void> _fail(String id, String message) async {
    _say(message, failed: true);
    try {
      await ack(id, 'failed', message);
    } catch (_) {}
  }

  void _say(String message, {required bool failed}) {
    lastMessage = message;
    lastFailed = failed;
    notifyListeners();
  }
}
