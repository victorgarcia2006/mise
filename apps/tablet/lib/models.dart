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
        sent = j['state'] == 'sent';

  final String id;
  final String name;
  final int unitPriceCents;
  final int quantity;
  final String? comment;
  final bool sent;

  int get totalCents => unitPriceCents * quantity;
}

class Order {
  Order(Json j)
      : id = j['id'] as String,
        tableId = j['tableId'] as String,
        lines = (j['lines'] as List).map((e) => OrderLine(e as Json)).toList(),
        subtotalCents = j['subtotalCents'] as int,
        billId = j['billId'] as String?;

  final String id;
  final String tableId;
  final List<OrderLine> lines;
  final int subtotalCents;
  final String? billId;

  bool get hasDrafts => lines.any((l) => !l.sent);
}

class BillLine {
  BillLine(Json j)
      : name = j['name'] as String,
        quantity = j['quantity'] as int,
        unitPriceCents = j['unitPriceCents'] as int,
        totalCents = j['totalCents'] as int,
        comment = j['comment'] as String?;

  final String name;
  final int quantity;
  final int unitPriceCents;
  final int totalCents;
  final String? comment;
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
        qrString = (j['qr'] as Map?)?['qrString'] as String?,
        concept = (j['qr'] as Map?)?['concept'] as String?,
        expiresAt = DateTime.tryParse(((j['qr'] as Map?)?['expiresAt'] ?? j['expiresAt'] ?? '') as String);

  final String id;
  final String billId;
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
      : payment = j['payment'] == null ? null : PaymentInfo(j['payment'] as Json),
        id = j['id'] as String,
        number = j['number'] as int,
        tableNumber = j['tableNumber'] as int,
        lines = (j['lines'] as List).map((e) => BillLine(e as Json)).toList(),
        totalCents = j['totalCents'] as int,
        status = j['status'] as String;

  final String id;
  final int number;
  final int tableNumber;
  final List<BillLine> lines;
  final int totalCents;
  final String status; // open | paying | paid | void
  final PaymentInfo? payment;
}
