import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as sio;

import 'api.dart';
import 'models.dart';

/// Estado de la app del mesero. Una sola fuente: el servidor; aquí solo se refleja.
class AppState extends ChangeNotifier {
  AppState({Api? api}) : api = api ?? Api();

  final Api api;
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
      final results = await Future.wait([api.tables(), api.menu()]);
      tables = results[0] as List<TableInfo>;
      menu = results[1] as List<MenuCategory>;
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
        if (bill?.id == data['id']) bill = Bill(data);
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

  @override
  void dispose() {
    _socket?.dispose();
    super.dispose();
  }
}
