import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mise_comanda/widgets/logo_geometry.dart';

void main() {
  test('los mosaicos de Dart son idénticos a los del SVG de la marca', () {
    final svg = File('../../packages/brand/logo_mise.svg').readAsStringSync();
    for (final t in LogoGeometry.tiles) {
      final m = RegExp('id="${t.id}"[^>]*? d="([^"]+)"').firstMatch(svg);
      expect(m, isNotNull, reason: 'no está ${t.id} en el SVG');
      expect(t.d, m!.group(1), reason: t.id);
    }
    expect(LogoGeometry.tiles.length, 8);
  });

  test('las rutas se interpretan y quedan dentro del lienzo del logo', () {
    for (final t in LogoGeometry.tiles) {
      final b = t.path().getBounds();
      expect(b.left, greaterThanOrEqualTo(LogoGeometry.originX));
      expect(b.top, greaterThanOrEqualTo(LogoGeometry.originY));
      expect(b.right, lessThanOrEqualTo(LogoGeometry.originX + LogoGeometry.side));
      expect(b.bottom, lessThanOrEqualTo(LogoGeometry.originY + LogoGeometry.side));
    }
  });
}
