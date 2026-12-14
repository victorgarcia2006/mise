import 'package:flutter_test/flutter_test.dart';
import 'package:mise_comanda/models.dart';

void main() {
  test('money formatea centavos como pesos MXN', () {
    expect(money(1800), '\$18.00');
    expect(money(5), '\$0.05');
    expect(money(123456), '\$1,234.56');
  });

  test('Order detecta platillos sin enviar', () {
    final order = Order({
      'id': 'o1',
      'tableId': 't1',
      'subtotalCents': 3000,
      'lines': [
        {'id': 'l1', 'name': 'Taco', 'unitPriceCents': 1500, 'quantity': 2, 'state': 'sent'},
        {'id': 'l2', 'name': 'Agua', 'unitPriceCents': 0, 'quantity': 1, 'state': 'draft'},
      ],
    });
    expect(order.hasDrafts, isTrue);
    expect(order.lines.first.totalCents, 3000);
  });
}
