import 'dart:typed_data';
import 'dart:ui';

import 'package:flutter/widgets.dart' show Matrix4;
import 'package:mise_brand/mise_tokens.dart';

/// Geometría del logo de Mise, copiada de `packages/brand/logo_mise.svg` (única fuente).
/// `test/logo_geometry_test.dart` comprueba que estas cadenas siguen siendo idénticas a las del SVG.
abstract final class LogoGeometry {
  /// Lado del lienzo del SVG (viewBox 41 41.25 1110.5 1110.5).
  static const double side = 1110.5;
  static const double originX = 41;
  static const double originY = 41.25;
  static const double frameRadius = 127.5; // radio exterior del marco
  static const double frameStroke = 31.5; // grosor del contorno café

  static const List<LogoTile> tiles = [
    LogoTile('mosaico-1-1', 'M155.5 123H374.5A36 36 0 0 1 410.5 159V378A36 36 0 0 1 374.5 414H155.5A36 36 0 0 1 119.5 378V159A36 36 0 0 1 155.5 123Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-1-2-chevron', 'M486.5 123H705.5A36 36 0 0 1 741.5 159V358.68A72 72 0 0 1 720.41 409.59L611.56 518.44A22 22 0 0 1 580.44 518.44L471.59 409.59A72 72 0 0 1 450.5 358.68V159A36 36 0 0 1 486.5 123Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-1-3', 'M817.5 123H1036.5A36 36 0 0 1 1072.5 159V378A36 36 0 0 1 1036.5 414H817.5A36 36 0 0 1 781.5 378V159A36 36 0 0 1 817.5 123Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-2-1', 'M155.5 454H374.5A36 36 0 0 1 410.5 490V709A36 36 0 0 1 374.5 745H155.5A36 36 0 0 1 119.5 709V490A36 36 0 0 1 155.5 454Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-2-2-muesca', 'M450.5 490.74A18.74 18.74 0 0 1 482.49 477.49L572.1 567.1A33.8 33.8 0 0 0 619.9 567.1L709.51 477.49A18.74 18.74 0 0 1 741.5 490.74V709A36 36 0 0 1 705.5 745H486.5A36 36 0 0 1 450.5 709Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-2-3-durazno', 'M817.5 454H1036.5A36 36 0 0 1 1072.5 490V709A36 36 0 0 1 1036.5 745H817.5A36 36 0 0 1 781.5 709V490A36 36 0 0 1 817.5 454Z', MiseColors.durazno),
    LogoTile('mosaico-3-1', 'M155.5 785H374.5A36 36 0 0 1 410.5 821V1039.5A36 36 0 0 1 374.5 1075.5H155.5A36 36 0 0 1 119.5 1039.5V821A36 36 0 0 1 155.5 785Z', MiseColors.naranjaLogo),
    LogoTile('mosaico-3-2-ancho', 'M486.5 785H1036.5A36 36 0 0 1 1072.5 821V1039.5A36 36 0 0 1 1036.5 1075.5H486.5A36 36 0 0 1 450.5 1039.5V821A36 36 0 0 1 486.5 785Z', MiseColors.naranjaLogo),
  ];

  /// Línea central de la "V" que forma el hueco entre el chevron y la muesca (coordenadas del SVG).
  /// Ancho del hueco ≈ 40 unidades.
  static const List<Offset> vStroke = [Offset(477, 443), Offset(596, 556), Offset(715, 443)];
  static const double vStrokeWidth = 40;

  /// La palomita final: su caja (con el grosor del trazo) queda centrada en el marco, en (596, 596.5). Mismos tres puntos que la V para poder interpolarlos.
  static const List<Offset> checkStroke = [Offset(395, 598), Offset(537, 740), Offset(797, 453)];
  static const double checkStrokeWidth = 66;

  /// Transformación del sistema del SVG a un lienzo cuadrado de lado [size].
  static Float64List matrix(double size) {
    final u = size / side;
    return (Matrix4.identity()
          ..scaleByDouble(u, u, 1, 1)
          ..translateByDouble(-originX, -originY, 0, 1))
        .storage;
  }

  static Offset toCanvas(Offset p, double size) {
    final u = size / side;
    return Offset((p.dx - originX) * u, (p.dy - originY) * u);
  }
}

class LogoTile {
  const LogoTile(this.id, this.d, this.color);
  final String id;
  final String d;
  final Color color;

  /// Ruta en las coordenadas del SVG.
  Path path() => parseSvgPath(d);
}

/// Intérprete mínimo de los comandos que usa el logo (M H V L A Z, absolutos).
Path parseSvgPath(String d) {
  final tokens = RegExp(r'([MHVLAZ])|(-?\d*\.?\d+)').allMatches(d).map((m) => m.group(0)!).toList();
  final path = Path();
  var i = 0;
  var x = 0.0, y = 0.0;
  double num() => double.parse(tokens[i++]);
  String cmd = '';
  while (i < tokens.length) {
    if (RegExp(r'[A-Z]').hasMatch(tokens[i])) cmd = tokens[i++];
    switch (cmd) {
      case 'M':
        x = num();
        y = num();
        path.moveTo(x, y);
      case 'H':
        x = num();
        path.lineTo(x, y);
      case 'V':
        y = num();
        path.lineTo(x, y);
      case 'L':
        x = num();
        y = num();
        path.lineTo(x, y);
      case 'A':
        final r = num();
        final ry = num();
        num(); // rotación (0 en el logo)
        final large = num() == 1;
        final sweep = num() == 1;
        x = num();
        y = num();
        path.arcToPoint(Offset(x, y), radius: Radius.elliptical(r, ry), largeArc: large, clockwise: sweep);
      case 'Z':
        path.close();
      default:
        throw FormatException('Comando SVG no soportado: $cmd');
    }
  }
  return path;
}
