/// Modelos del contrato (docs/api-contract.md §2). Dinero siempre en centavos enteros.
library;

import 'package:intl/intl.dart';

typedef Json = Map<String, dynamic>;

final _mxn = NumberFormat.currency(locale: 'es_MX', symbol: '\$', decimalDigits: 2);

/// 1800 → "$18.00"
String money(int cents) => _mxn.format(cents / 100);

class TableInfo {
  TableInfo(Json j)
      : id = j['id'] as String,
        number = j['number'] as int,
        seats = j['seats'] as int,
        status = j['status'] as String,
        openOrderId = j['openOrderId'] as String?,
        openBillId = j['openBillId'] as String?;

  final String id;
  final int number;
  final int seats;
  final String status; // free | occupied | billing | paying
  final String? openOrderId;
  final String? openBillId;
}

class MenuItem {
  MenuItem(Json j)
      : id = j['id'] as String,
        name = j['name'] as String,
        description = j['description'] as String?,
        priceCents = j['priceCents'] as int;

  final String id;
  final String name;
  final String? description;
  final int priceCents;
}

class MenuCategory {
  MenuCategory(Json j)
      : id = j['id'] as String,
        name = j['name'] as String,
        items = (j['items'] as List).map((e) => MenuItem(e as Json)).toList();

  final String id;
  final String name;
  final List<MenuItem> items;
}

class OrderLine {
  OrderLine(Json j)
      : id = j['id'] as String,
        name = j['name'] as String,
        unitPriceCents = j['unitPriceCents'] as int,
        quantity = j['quantity'] as int,
        comment = j['comment'] as String?,
        diner = j['diner'] as int?,
        sent = j['state'] == 'sent';

  final String id;
  final String name;
  final int unitPriceCents;
  final int quantity;
  final String? comment;

  /// Comensal (1..N) al que pertenece; null = compartido.
  final int? diner;
  final bool sent;

  int get totalCents => unitPriceCents * quantity;
}

class Order {
  Order(Json j)
      : id = j['id'] as String,
        tableId = j['tableId'] as String,
        lines = (j['lines'] as List).map((e) => OrderLine(e as Json)).toList(),
        subtotalCents = j['subtotalCents'] as int,
        guests = j['guests'] as int?,
        billId = j['billId'] as String?;

  final String id;
  final String tableId;
  final List<OrderLine> lines;
  final int subtotalCents;
  final int? guests;
  final String? billId;

  bool get hasDrafts => lines.any((l) => !l.sent);
}

class BillLine {
  BillLine(Json j)
      : name = j['name'] as String,
        quantity = j['quantity'] as int,
        unitPriceCents = j['unitPriceCents'] as int,
        totalCents = j['totalCents'] as int,
        diner = j['diner'] as int?,
        comment = j['comment'] as String?;

  final String name;
  final int quantity;
  final int unitPriceCents;
  final int totalCents;
  final String? comment;
  final int? diner;
}

/// Subcuenta: una parte de la cuenta que se cobra por separado (con su propina y su QR).
class BillPart {
  BillPart(Json j)
      : id = j['id'] as String,
        label = j['label'] as String,
        diner = j['diner'] as int?,
        items = ((j['items'] as List?) ?? const []).map((e) => BillLine(e as Json)).toList(),
        subtotalCents = j['subtotalCents'] as int,
        tipCents = (j['tipCents'] as int?) ?? 0,
        totalCents = j['totalCents'] as int,
        status = j['status'] as String,
        method = j['method'] as String?;

  final String id;
  final String label;
  final int? diner;
  final List<BillLine> items;
  final int subtotalCents;
  final int tipCents;
  final int totalCents;
  final String status; // open | paying | paid
  final String? method; // codi | cash | card

  bool get paid => status == 'paid';
  bool get open => status == 'open';

  String get methodLabel => switch (method) {
        'codi' => 'CoDi',
        'cash' => 'efectivo',
        'card' => 'tarjeta',
        _ => '',
      };
}

/// Cobro CoDi (contrato: Payment + qr).
class PaymentInfo {
  PaymentInfo(Json j)
      : id = j['id'] as String,
        billId = j['billId'] as String,
        status = j['status'] as String,
        amountCents = j['amountCents'] as int,
        paidLate = j['paidLate'] == true,
        failureReason = j['failureReason'] as String?,
        raw = j,
        partId = j['partId'] as String?,
        method = (j['method'] as String?) ?? 'codi_qr',
        qrString = (j['qr'] as Map?)?['qrString'] as String?,
        concept = (j['qr'] as Map?)?['concept'] as String?,
        expiresAt = DateTime.tryParse(((j['qr'] as Map?)?['expiresAt'] ?? j['expiresAt'] ?? '') as String);

  /// El JSON original, para poder reconstruir el cobro conservando su QR.
  final Json raw;
  final String id;
  final String billId;
  final String? partId;
  final String method; // codi_qr | cash | card
  final String status; // creating | pending | paid | expired | failed | cancelled
  final int amountCents;
  final bool paidLate;
  final String? failureReason;
  final String? qrString;
  final String? concept;
  final DateTime? expiresAt;

  bool get pending => status == 'pending';
  bool get paid => status == 'paid';
}

class Bill {
  Bill(Json j)
      : raw = j,
        payment = j['payment'] == null ? null : PaymentInfo(j['payment'] as Json),
        payments = ((j['payments'] as List?) ?? const []).map((e) => PaymentInfo(Map<String, dynamic>.from(e as Map))).toList(),
        tipCents = (j['tipCents'] as int?) ?? 0,
        tipPercent = j['tipPercent'] as int?,
        printTicket = j['printTicket'] as bool?,
        parts = ((j['parts'] as List?) ?? const []).map((e) => BillPart(Map<String, dynamic>.from(e as Map))).toList(),
        id = j['id'] as String,
        number = j['number'] as int,
        tableNumber = j['tableNumber'] as int,
        lines = (j['lines'] as List).map((e) => BillLine(e as Json)).toList(),
        totalCents = j['totalCents'] as int,
        status = j['status'] as String;

  final Json raw;
  final String id;
  final int number;
  final int tableNumber;
  final List<BillLine> lines;

  /// Consumo, sin propina.
  final int totalCents;
  final int tipCents;
  final int? tipPercent;
  final bool? printTicket;
  final List<BillPart> parts;
  final String status; // open | paying | paid | void
  final PaymentInfo? payment;

  /// Cobros de cada subcuenta (solo los trae `GET /bills/:id`).
  final List<PaymentInfo> payments;

  /// Lo que se cobra en total: consumo + propina.
  int get grandTotalCents => totalCents + tipCents;

  /// Con alguna subcuenta en cobro o pagada ya no se puede cambiar la división.
  bool get locked => parts.any((p) => !p.open);
}
