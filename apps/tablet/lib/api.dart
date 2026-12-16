import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:socket_io_client/socket_io_client.dart' as sio;

import 'models.dart';

/// URL del backend. Se cambia al compilar: `--dart-define=API_URL=https://...`
/// En el emulador de Android el equipo anfitrión es http://10.0.2.2:3000.
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://localhost:3000');

class ApiException implements Exception {
  ApiException(this.code, this.message, {this.status});
  final String code;
  final String message;
  final int? status;

  @override
  String toString() => message;
}

class ServerInfo {
  const ServerInfo({required this.payLimitCents, required this.simulated});
  final int payLimitCents;
  final bool simulated;
}

class Api {
  Api({String? base, http.Client? client})
      : base = base ?? apiUrl,
        _http = client ?? http.Client();

  final String base;
  final http.Client _http;
  String? token;

  Uri _uri(String path) => Uri.parse('$base/api/v1$path');

  Future<dynamic> _send(String method, String path, {Object? body, Map<String, String>? headers}) async {
    final req = http.Request(method, _uri(path));
    req.headers['Content-Type'] = 'application/json';
    if (token != null) req.headers['Authorization'] = 'Bearer $token';
    if (headers != null) req.headers.addAll(headers);
    if (body != null) req.body = jsonEncode(body);
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 15)));
    } on TimeoutException {
      throw ApiException('NETWORK', 'El servidor tardó demasiado en responder. Revisa la conexión.');
    } catch (_) {
      throw ApiException('NETWORK', 'No hay conexión con el servidor. Revisa el Wi-Fi e inténtalo de nuevo.');
    }
    final text = utf8.decode(res.bodyBytes);
    final data = text.isEmpty ? null : jsonDecode(text);
    if (res.statusCode >= 400) {
      final err = (data is Map ? data['error'] : null) as Map?;
      throw ApiException(
        (err?['code'] as String?) ?? 'INTERNAL',
        (err?['message'] as String?) ?? 'Algo salió mal. Inténtalo de nuevo.',
        status: res.statusCode,
      );
    }
    return data;
  }

  // ---- sesión ----
  Future<String> demoLogin() async {
    final r = await _send('POST', '/auth/demo') as Json;
    token = r['token'] as String;
    return (r['user'] as Json)['name'] as String;
  }

  // ---- catálogo ----
  Future<List<MenuCategory>> menu() async {
    final r = await _send('GET', '/menu') as Json;
    return (r['categories'] as List).map((e) => MenuCategory(e as Json)).toList();
  }

  Future<List<TableInfo>> tables() async =>
      ((await _send('GET', '/tables')) as List).map((e) => TableInfo(e as Json)).toList();

  // ---- pedido ----
  Future<Order> openTable(String tableId, {int? guests}) async =>
      Order(await _send('POST', '/tables/$tableId/open', body: {'guests': ?guests}) as Json);

  Future<Order> order(String id) async => Order(await _send('GET', '/orders/$id') as Json);

  Future<Order> addLine(String orderId, String menuItemId, {int quantity = 1, String? comment, int? diner}) async => Order(
      await _send('POST', '/orders/$orderId/lines', body: {
        'menuItemId': menuItemId,
        'quantity': quantity,
        if (comment != null && comment.isNotEmpty) 'comment': comment,
        'diner': ?diner,
      }) as Json);

  Future<Order> patchLine(String orderId, String lineId, {int? quantity, String? comment, int? diner, bool clearDiner = false}) async => Order(
      await _send('PATCH', '/orders/$orderId/lines/$lineId', body: {
        'quantity': ?quantity,
        'comment': ?comment,
        if (clearDiner) 'diner': null else if (diner != null) 'diner': diner,
      }) as Json);

  Future<Order> removeLine(String orderId, String lineId) async =>
      Order(await _send('DELETE', '/orders/$orderId/lines/$lineId') as Json);

  /// Devuelve el número de comanda.
  Future<int> confirm(String orderId) async {
    final r = await _send('POST', '/orders/$orderId/confirm') as Json;
    return (r['ticket'] as Json)['number'] as int;
  }

  // ---- cuenta ----
  Future<Bill> requestBill(String orderId) async => Bill(await _send('POST', '/orders/$orderId/bill') as Json);

  Future<Bill> bill(String id) async => Bill(await _send('GET', '/bills/$id') as Json);

  Future<Bill> voidBill(String id) async => Bill(await _send('POST', '/bills/$id/void') as Json);

  // ---- cobro CoDi ----
  /// `key` identifica el intento: repetirla devuelve el mismo cobro (no crea otro QR).
  Future<PaymentInfo> payCodi(String billId, String key) async {
    final r = await _send('POST', '/bills/$billId/pay/codi', body: null, headers: {'Idempotency-Key': key}) as Json;
    return PaymentInfo({...(r['payment'] as Json), 'qr': r['qr']});
  }

  /// Configura la cuenta: cómo se divide (`none` | `equal` | `diners`), la propina y si se imprime el ticket.
  Future<Bill> checkout(String billId, Json body) async => Bill(await _send('POST', '/bills/$billId/checkout', body: body) as Json);

  /// QR de CoDi de una subcuenta.
  Future<PaymentInfo> payPartCodi(String billId, String partId, String key) async {
    final r = await _send('POST', '/bills/$billId/parts/$partId/pay/codi', body: null, headers: {'Idempotency-Key': key}) as Json;
    return PaymentInfo({...(r['payment'] as Json), 'qr': r['qr']});
  }

  /// Efectivo o tarjeta: el mesero confirma que ya cobró la subcuenta.
  Future<void> payPartManual(String billId, String partId, String method) async =>
      _send('POST', '/bills/$billId/parts/$partId/pay/manual', body: {'method': method});

  Future<PaymentInfo> payment(String id) async => PaymentInfo(await _send('GET', '/payments/$id') as Json);

  Future<PaymentInfo> cancelPayment(String id) async => PaymentInfo(await _send('POST', '/payments/$id/cancel') as Json);

  /// Ajustes del servidor: tope de cobro y si el cobro es simulado (solo desarrollo).
  Future<ServerInfo> serverInfo() async {
    final settings = await _send('GET', '/settings') as Json;
    final health = await _send('GET', '/health') as Json;
    return ServerInfo(
      payLimitCents: settings['payLimitCents'] as int,
      simulated: ((health['pey'] as Map?)?['simulated']) == true,
    );
  }

  /// Solo si el servidor corre con PEY_SIMULATE=true; en cualquier otro caso responde 404.
  Future<void> simulatePay(String paymentId) async => _send('POST', '/dev/pay/$paymentId', body: <String, dynamic>{});

  // ---- impresión ----
  Future<String> printTransport() async => (await _send('GET', '/settings') as Json)['printTransport'] as String;

  Future<void> setPrintTransport(String transport) async => _send('PATCH', '/settings', body: {'printTransport': transport});

  Future<List<Json>> queuedPrintJobs() async =>
      ((await _send('GET', '/print-jobs?status=queued') as List).cast<Map<String, dynamic>>()).where((j) => j['createdAt'] != null && DateTime.now().difference(DateTime.parse(j['createdAt'] as String)).inMinutes < 15).toList();

  Future<void> ackPrintJob(String id, String status, String? error) async =>
      _send('POST', '/print-jobs/$id/ack', body: {'status': status, 'error': ?error});

  /// Ticket de prueba (logo, acentos y QR) para ver cómo sale en la impresora.
  Future<void> printTest() async => _send('POST', '/print-jobs/test', body: <String, dynamic>{});

  // ---- tiempo real ----
  sio.Socket connectSocket(void Function(String event, Json data) onEvent) {
    final socket = sio.io(
      '$base/ws',
      sio.OptionBuilder().setTransports(['websocket']).setAuth({'token': token}).enableReconnection().build(),
    );
    for (final e in const ['table.updated', 'order.updated', 'bill.updated', 'ticket.updated', 'payment.updated', 'payment.paid', 'print.job.created']) {
      socket.on(e, (msg) {
        if (msg is Map && msg['data'] is Map) onEvent(e, Map<String, dynamic>.from(msg['data'] as Map));
      });
    }
    return socket;
  }
}
