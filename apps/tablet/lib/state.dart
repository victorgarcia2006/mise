import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as sio;

import 'api.dart';
import 'models.dart';
import 'printing.dart';

/// Estado de la app del mesero. Una sola fuente: el servidor; aquí solo se refleja.
class AppState extends ChangeNotifier {
  AppState({Api? api, PrinterLink? printer}) : api = api ?? Api() {
    this.printer = PrintCoordinator(
      link: printer ?? UsbHostLink(),
      transport: () => this.api.printTransport(),
      ack: (id, status, error) => this.api.ackPrintJob(id, status, error),
      fetchQueued: () => this.api.queuedPrintJobs(),
    )..addListener(notifyListeners);
  }

  final Api api;
  late final PrintCoordinator printer;
  sio.Socket? _socket;

  String? userName;
  bool busy = false;
  bool online = true;
  String? error; // último error mostrable; la UI lo consume con takeError()

  List<TableInfo> tables = [];
  List<MenuCategory> menu = [];

  TableInfo? currentTable;
  Order? order;
  Bill? bill;

  // Cobro CoDi en curso
  ServerInfo serverInfo = const ServerInfo(payLimitCents: 5000, simulated: false);
  PaymentInfo? payment;
  /// ¿La pantalla de cobro se abrió con el pago ya confirmado? Entonces no hay animación ni retraso.
  bool paidAtOpen = false;
  String? _payKey; // Idempotency-Key del intento actual; se conserva para reintentar sin crear otro QR
  Timer? _payPoll;

  bool get loggedIn => userName != null;

  String? takeError() {
    final e = error;
    error = null;
    return e;
  }

  Future<T?> _run<T>(Future<T> Function() action) async {
    busy = true;
    notifyListeners();
    try {
      final r = await action();
      online = true;
      return r;
    } on ApiException catch (e) {
      error = e.message;
      if (e.code == 'NETWORK') online = false;
      if (e.code == 'UNAUTHORIZED') _logoutLocal();
      return null;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  // ---- sesión ----
  Future<bool> loginDemo() async {
    final name = await _run(api.demoLogin);
    if (name == null) return false;
    userName = name;
    _socket = api.connectSocket(_onEvent);
    await refreshAll();
    unawaited(printer.catchUp());
    return true;
  }

  void _logoutLocal() {
    _socket?.dispose();
    _socket = null;
    userName = null;
    api.token = null;
    currentTable = null;
    order = null;
    bill = null;
  }

  void logout() {
    _logoutLocal();
    notifyListeners();
  }

  Future<void> refreshAll() async {
    await _run(() async {
      final results = await Future.wait([api.tables(), api.menu(), api.serverInfo()]);
      tables = results[0] as List<TableInfo>;
      menu = results[1] as List<MenuCategory>;
      serverInfo = results[2] as ServerInfo;
    });
  }

  Future<void> refreshTables() async {
    final t = await _run(api.tables);
    if (t != null) tables = t;
    notifyListeners();
  }

  // ---- tiempo real ----
  void _onEvent(String event, Json data) {
    switch (event) {
      case 'print.job.created':
        printer.onJob(data);
        return;
      case 'table.updated':
        final t = TableInfo(data);
        final i = tables.indexWhere((x) => x.id == t.id);
        if (i >= 0) {
          tables[i] = t;
        } else {
          tables = [...tables, t]..sort((a, b) => a.number.compareTo(b.number));
        }
        if (currentTable?.id == t.id) currentTable = t;
      case 'order.updated':
        if (order?.id == data['id']) order = Order(data);
      case 'bill.updated':
        if (bill?.id == data['id']) bill = Bill({...data, 'payment': bill?.payment == null ? null : _paymentJson(bill!.payment!)});
      case 'payment.updated':
        if (payment?.id == data['id']) _setPayment(PaymentInfo(data));
      case 'payment.paid':
        final p = data['payment'];
        if (p is Map && payment?.id == p['id']) _setPayment(PaymentInfo(Map<String, dynamic>.from(p)));
    }
    notifyListeners();
  }

  // ---- mesa / pedido ----
  /// Abre la mesa si está libre; si ya tiene pedido, lo retoma. Devuelve true si quedó lista la pantalla de pedido.
  Future<bool> enterTable(TableInfo t, {int? guests}) async {
    final o = await _run(() => t.openOrderId == null ? api.openTable(t.id, guests: guests) : api.order(t.openOrderId!));
    if (o == null) {
      await refreshTables();
      return false;
    }
    // El evento table.updated puede llegar antes que la respuesta: toma la versión más reciente de la lista.
    currentTable = tables.firstWhere((x) => x.id == t.id, orElse: () => t);
    order = o;
    bill = null;
    if (o.billId != null) bill = await _run(() => api.bill(o.billId!));
    return true;
  }

  void leaveTable() {
    _stopPayPoll();
    payment = null;
    _payKey = null;
    currentTable = null;
    order = null;
    bill = null;
    notifyListeners();
  }

  Future<void> addItem(MenuItem item, {String? comment}) async {
    final o = order;
    if (o == null) return;
    final r = await _run(() => api.addLine(o.id, item.id, comment: comment));
    if (r != null) order = r;
  }

  Future<void> setQuantity(OrderLine line, int quantity) async {
    final o = order;
    if (o == null) return;
    final r = quantity <= 0
        ? await _run(() => api.removeLine(o.id, line.id))
        : await _run(() => api.patchLine(o.id, line.id, quantity: quantity));
    if (r != null) order = r;
  }

  Future<void> setComment(OrderLine line, String comment) async {
    final o = order;
    if (o == null) return;
    final r = await _run(() => api.patchLine(o.id, line.id, comment: comment));
    if (r != null) order = r;
  }

  /// Devuelve el número de comanda enviada, o null si falló.
  Future<int?> sendToKitchen() async {
    final o = order;
    if (o == null) return null;
    final n = await _run(() => api.confirm(o.id));
    if (n != null) {
      final fresh = await _run(() => api.order(o.id));
      if (fresh != null) order = fresh;
    }
    return n;
  }

  Future<bool> requestBill() async {
    final o = order;
    if (o == null) return false;
    final b = await _run(() => api.requestBill(o.id));
    if (b == null) return false;
    bill = b;
    final fresh = await _run(() => api.order(o.id));
    if (fresh != null) order = fresh;
    return true;
  }

  Future<bool> voidBill() async {
    final b = bill;
    final o = order;
    if (b == null || o == null) return false;
    final r = await _run(() => api.voidBill(b.id));
    if (r == null) return false;
    bill = null;
    final fresh = await _run(() => api.order(o.id));
    if (fresh != null) order = fresh;
    return true;
  }

  // ---- cobro CoDi ----
  static Json _paymentJson(PaymentInfo p) => {
        'id': p.id, 'billId': p.billId, 'status': p.status, 'amountCents': p.amountCents, 'paidLate': p.paidLate,
        'qr': p.qrString == null ? null : {'qrString': p.qrString, 'concept': p.concept, 'expiresAt': p.expiresAt?.toIso8601String()},
      };

  /// ¿Se puede cobrar esta cuenta con CoDi? Devuelve el motivo si no.
  String? payBlockedReason(Bill b) {
    if (b.totalCents > serverInfo.payLimitCents) {
      return 'Esta cuenta (${money(b.totalCents)}) pasa del límite de cobro de la demostración (${money(serverInfo.payLimitCents)}).';
    }
    if (b.totalCents <= 0) return 'La cuenta no tiene importe por cobrar.';
    return null;
  }

  static String _newKey() {
    final r = Random.secure();
    final b = List<int>.generate(16, (_) => r.nextInt(256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    String h(int from, int to) => b.sublist(from, to).map((x) => x.toRadixString(16).padLeft(2, '0')).join();
    return '${h(0, 4)}-${h(4, 6)}-${h(6, 8)}-${h(8, 10)}-${h(10, 16)}';
  }

  void _setPayment(PaymentInfo p) {
    if (payment == null) paidAtOpen = p.paid;
    // Una actualización sin QR (p. ej. "expiró") no debe borrar el QR que ya teníamos.
    payment = p;
    if (p.pending) {
      _startPayPoll();
    } else {
      _stopPayPoll();
    }
    if (p.paid) {
      final b = bill;
      if (b != null) bill = Bill({..._billJson(b), 'status': 'paid'});
    }
    notifyListeners();
  }

  static Json _billJson(Bill b) => {
        'id': b.id, 'number': b.number, 'tableNumber': b.tableNumber, 'totalCents': b.totalCents, 'status': b.status,
        'lines': [for (final l in b.lines) {'name': l.name, 'quantity': l.quantity, 'unitPriceCents': l.unitPriceCents, 'totalCents': l.totalCents, 'comment': l.comment}],
      };

  /// Crea el QR. `retry: true` reutiliza la misma Idempotency-Key (tras un error de red o de pey).
  Future<bool> startPayment({bool retry = false}) async {
    final b = bill;
    if (b == null) return false;
    if (!retry || _payKey == null) _payKey = _newKey();
    final p = await _run(() => api.payCodi(b.id, _payKey!));
    if (p == null) return false;
    _setPayment(p);
    return true;
  }

  /// Retoma un cobro pendiente que la cuenta ya trae (tras reconectar o volver a abrir la mesa).
  void resumePayment() {
    final p = bill?.payment;
    if (p != null && p.pending) _setPayment(p);
  }

  /// Respaldo si se pierde el WebSocket: consulta el cobro cada 3 s mientras esté pendiente.
  void _startPayPoll() {
    _payPoll ??= Timer.periodic(const Duration(seconds: 3), (_) async {
      final id = payment?.id;
      if (id == null) return _stopPayPoll();
      try {
        final fresh = await api.payment(id);
        if (payment?.id == id && fresh.status != payment?.status) _setPayment(fresh);
      } on ApiException {
        // se reintenta en el siguiente ciclo
      }
    });
  }

  void _stopPayPoll() {
    _payPoll?.cancel();
    _payPoll = null;
  }

  Future<bool> cancelPayment() async {
    final p = payment;
    if (p == null) return false;
    final r = await _run(() => api.cancelPayment(p.id));
    if (r == null) return false;
    _setPayment(r);
    final b = await _run(() => api.bill(p.billId));
    if (b != null) bill = b;
    notifyListeners();
    return true;
  }

  /// Recarga la cuenta vigente (con su cobro) desde el servidor.
  Future<bool> refreshBill() async {
    final b = bill;
    if (b == null) return false;
    final fresh = await _run(() => api.bill(b.id));
    if (fresh == null) return false;
    bill = fresh;
    notifyListeners();
    return true;
  }

  /// Vuelve de "expirado/cancelado/fallido" a la cuenta para generar otro QR.
  void clearPayment() {
    paidAtOpen = false;
    _stopPayPoll();
    payment = null;
    _payKey = null;
    notifyListeners();
  }

  /// Solo desarrollo: el servidor simulado marca el cobro como pagado.
  Future<void> simulatePay() async {
    final p = payment;
    if (p == null) return;
    await _run(() => api.simulatePay(p.id));
  }

  @override
  void dispose() {
    printer.dispose();
    _stopPayPoll();
    _socket?.dispose();
    super.dispose();
  }
}
