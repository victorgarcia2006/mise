import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mise_comanda/widgets/qr_to_check.dart';
import 'package:qr/qr.dart';

/// Cadena del tamaño de un QR de CoDi real (no es un cobro: solo sirve para dibujar).
final String kQr = 'cod=${'A1B2C3D4E5F6' * 14}|monto=34.00|ref=000123|exp=600|mise=prueba-de-animacion';

const outDir = '../../docs/capturas/animacion';
const size = 520.0;

Future<Uint8List> grab(WidgetTester t, GlobalKey key) async {
  final boundary = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
  late Uint8List raw;
  await t.runAsync(() async {
    final img = await boundary.toImage(pixelRatio: 1);
    raw = (await img.toByteData(format: ui.ImageByteFormat.rawRgba))!.buffer.asUint8List();
    final png = (await img.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List();
    _last = png;
  });
  return raw;
}

Uint8List? _last;

Widget harness(GlobalKey key, ValueNotifier<bool> paid, {bool reduced = false}) => MaterialApp(
      home: MediaQuery(
        data: MediaQueryData(disableAnimations: reduced),
        child: Scaffold(
          backgroundColor: const Color(0xFFFEF4E6),
          body: Center(
            child: RepaintBoundary(
              key: key,
              child: ColoredBox(
                color: const Color(0xFFFEF4E6),
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: ValueListenableBuilder<bool>(
                    valueListenable: paid,
                    builder: (_, p, _) => QrToCheck(qrString: kQr, paid: p, size: size),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );

double changed(Uint8List a, Uint8List b) {
  var n = 0;
  for (var i = 0; i < a.length; i += 4) {
    if ((a[i] - b[i]).abs() > 10 || (a[i + 1] - b[i + 1]).abs() > 10 || (a[i + 2] - b[i + 2]).abs() > 10) n++;
  }
  return n / (a.length / 4);
}

const _w = 560; // lado del fotograma: tarjeta + margen del arnés

/// Píxeles naranja/durazno (restos de mosaicos) en el fotograma.
int orangePixels(Uint8List raw) {
  var n = 0;
  for (var i = 0; i < raw.length; i += 4) {
    if (raw[i] > 200 && raw[i + 1] < 170 && raw[i + 2] < 120) n++;
  }
  return n;
}

/// Caja de los píxeles verdes (la palomita): (minX, minY, maxX, maxY), o null si no hay.
List<int>? greenBox(Uint8List raw) {
  int? x0, y0, x1, y1;
  for (var i = 0; i < raw.length; i += 4) {
    if (raw[i + 1] > raw[i] + 30 && raw[i + 1] > raw[i + 2] + 20) {
      final p = i ~/ 4;
      final x = p % _w, y = p ~/ _w;
      x0 = x0 == null ? x : (x < x0 ? x : x0);
      y0 = y0 == null ? y : (y < y0 ? y : y0);
      x1 = x1 == null ? x : (x > x1 ? x : x1);
      y1 = y1 == null ? y : (y > y1 ? y : y1);
    }
  }
  return x0 == null ? null : [x0, y0!, x1!, y1!];
}

void main() {
  testWidgets('fotogramas de la animación QR → logo → palomita (todos distintos entre sí)', (t) async {
    Directory(outDir).createSync(recursive: true);
    for (final f in Directory(outDir).listSync()) {
      if (f is File && f.path.endsWith('.png') && f.path.contains('frame-')) f.deleteSync();
    }
    final key = GlobalKey();
    final paid = ValueNotifier(false);
    await t.binding.setSurfaceSize(const Size(700, 700));
    await t.pumpWidget(harness(key, paid));
    final idle = await grab(t, key);

    paid.value = true;
    await t.pump();
    await t.pump(Duration.zero);

    final times = [0.0, 0.2, 0.35, 0.5, 0.8, 1.0, 1.15, 1.3, 1.6, 1.9, 2.2, 2.5, 2.7];
    final frames = <Uint8List>[];
    var prev = 0.0;
    final report = StringBuffer('t(s)  pixeles distintos respecto al fotograma anterior\n');
    for (var i = 0; i < times.length; i++) {
      final dt = times[i] - prev;
      if (dt > 0) await t.pump(Duration(microseconds: (dt * 1e6).round()));
      prev = times[i];
      final raw = await grab(t, key);
      final name = 'frame-${(i + 1).toString().padLeft(2, '0')}-t${times[i].toStringAsFixed(2)}s${i == times.length - 1 ? '-final' : ''}.png';
      File('$outDir/$name').writeAsBytesSync(_last!);
      final d = frames.isEmpty ? 0.0 : changed(frames.last, raw);
      report.writeln('${times[i].toStringAsFixed(2)}  ${(d * 100).toStringAsFixed(2)} %');
      frames.add(raw);
    }
    File('$outDir/diferencias.txt').writeAsStringSync(report.toString());
    // ignore: avoid_print
    print(report);

    // El primer fotograma de la animación es el QR en reposo; el último, distinto del primero.
    expect(changed(idle, frames.first), lessThan(0.002));
    expect(changed(frames.first, frames.last), greaterThan(0.05));
    // Ningún par consecutivo es idéntico (salvo el reposo final, que puede ser casi igual al anterior).
    for (var i = 1; i < frames.length - 1; i++) {
      expect(changed(frames[i - 1], frames[i]), greaterThan(0.002), reason: 'fotogramas ${times[i - 1]} s y ${times[i]} s casi idénticos');
    }
    // Desde 1.9 s ya no quedan restos de mosaicos junto a la palomita.
    for (var i = 0; i < times.length; i++) {
      if (times[i] >= 1.9) expect(orangePixels(frames[i]), lessThan(30), reason: 'restos de mosaicos en t = ${times[i]} s');
    }
    // La palomita final queda centrada en el marco (±4 px de ${_w}).
    final box = greenBox(frames.last)!;
    expect(((box[0] + box[2]) / 2 - _w / 2).abs(), lessThan(4), reason: 'palomita descentrada en x: $box');
    expect(((box[1] + box[3]) / 2 - _w / 2).abs(), lessThan(4), reason: 'palomita descentrada en y: $box');
    await t.pumpAndSettle();
  });

  testWidgets('con "reducir movimiento" hay un fundido simple, sin desplazamientos', (t) async {
    final key = GlobalKey();
    final paid = ValueNotifier(false);
    await t.binding.setSurfaceSize(const Size(700, 700));
    await t.pumpWidget(harness(key, paid, reduced: true));
    final idle = await grab(t, key);
    paid.value = true;
    await t.pump();
    await t.pump(Duration.zero);
    await t.pump(const Duration(milliseconds: 120));
    final mid = await grab(t, key);
    await t.pump(const Duration(milliseconds: 300));
    final end = await grab(t, key);
    expect(changed(idle, mid), greaterThan(0.01));
    expect(changed(mid, end), greaterThan(0.01));
  });

  testWidgets('antes de pagar el QR es oscuro sobre claro, con zona de silencio de 4 módulos', (t) async {
    final key = GlobalKey();
    await t.binding.setSurfaceSize(const Size(700, 700));
    await t.pumpWidget(harness(key, ValueNotifier(false)));
    final raw = await grab(t, key);
    const pad = 20; // margen del arnés
    final qr = QrImage(QrCode(payload: QrPayload.fromString(kQr), errorCorrectLevel: QrErrorCorrectLevel.medium));
    final n = qr.moduleCount;
    final m = size / (n + 8);
    final width = (size + 2 * pad).round();
    double lum(double x, double y) {
      final i = ((y.round()) * width + x.round()) * 4;
      return 0.2126 * raw[i] + 0.7152 * raw[i + 1] + 0.0722 * raw[i + 2];
    }

    // Cada módulo: su centro es oscuro si isDark y claro si no.
    var wrong = 0;
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        final l = lum(pad + (c + 4.5) * m, pad + (r + 4.5) * m);
        if (qr.isDark(r, c) ? l > 90 : l < 200) wrong++;
      }
    }
    expect(wrong, 0, reason: 'módulos pintados al revés');
    // Zona de silencio: la franja de 4 módulos alrededor del QR (sin el borde de 1 px de la tarjeta) es clara.
    var dirty = 0;
    for (var k = 0; k < 4 * 4; k++) {
      final d = (k + 0.5) / 4 * m * 0.999; // distancia al borde, 4 módulos
      for (var s = 3.0; s < size - 3; s += 3) {
        if (lum(pad + s, pad + d) < 200 || lum(pad + s, pad + size - d) < 200 || lum(pad + d, pad + s) < 200 || lum(pad + size - d, pad + s) < 200) dirty++;
      }
    }
    // Las esquinas redondeadas de la tarjeta están fuera del QR; solo importa la franja alrededor de los módulos.
    expect(dirty, lessThan(12), reason: 'la zona de silencio tiene elementos oscuros');
    expect(m * 4, greaterThanOrEqualTo(24), reason: 'zona de silencio de 4 módulos ≥ 24 px');
  });
}
