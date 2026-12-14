import 'dart:math' as math;
import 'dart:ui' show lerpDouble;


import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';
import 'package:qr/qr.dart';

import 'logo_geometry.dart';

/// El QR de cobro y su transformación al confirmarse el pago, en una sola geometría:
///
///  1. 0.0–1.0 s  QR → logo. Cada módulo oscuro viaja por una curva hasta un hueco de los 8 mosaicos,
///                se agranda hasta fundirse con sus vecinos y cambia de café a naranja. La tarjeta
///                del QR se vuelve el marco del logo (el contorno se engrosa y cambia el radio).
///  2. 1.0–1.4 s  Asentamiento: el logo se reconoce (un leve latido de escala).
///  3. 1.4–2.5 s  Logo → palomita. La V del logo (el hueco entre dos mosaicos) pasa a verde, sus tres
///                puntos se interpolan a los de la palomita y se dibuja con PathMetric; los demás
///                mosaicos se encogen hacia el centro con retraso escalonado; rebote corto.
///  2.5–2.7 s  Reposo.
///
/// Una sola [AnimationController]; sin imágenes, GIF ni Lottie. Solo arranca cuando [paid] pasa a true.
class QrToCheck extends StatefulWidget {
  const QrToCheck({super.key, required this.qrString, required this.paid, this.size = 520});

  /// QR a dibujar. Después del pago puede ser nulo: se conserva el último conocido.
  final String? qrString;
  final bool paid;
  final double size;

  @override
  State<QrToCheck> createState() => _QrToCheckState();
}

class _QrToCheckState extends State<QrToCheck> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: MiseMotion.pagoTotal);
  String? _qr;
  QrCelebrationPlan? _plan;
  bool _reduced = false;

  @override
  void initState() {
    super.initState();
    _qr = widget.qrString;
    if (widget.paid) _c.value = 1; // abierto con el pago ya confirmado: estado final, sin animación
  }

  @override
  void didUpdateWidget(QrToCheck old) {
    super.didUpdateWidget(old);
    if (widget.qrString != null && widget.qrString != _qr) {
      _qr = widget.qrString;
      _plan = null;
    }
    if (old.size != widget.size) _plan = null;
    if (widget.paid && !old.paid) {
      _c.duration = _reduced ? MiseMotion.reducido * 2 : MiseMotion.pagoTotal;
      _c.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    _reduced = MediaQuery.disableAnimationsOf(context);
    final qr = _qr;
    final label = widget.paid ? 'Pago recibido' : 'Código QR de CoDi para pagar';
    if (qr == null && !widget.paid) return SizedBox.square(dimension: widget.size);
    _plan ??= QrCelebrationPlan(qr ?? 'MISE', widget.size);
    return Semantics(
      label: label,
      image: true,
      child: RepaintBoundary(
        child: CustomPaint(
          size: Size.square(widget.size),
          painter: QrToCheckPainter(plan: _plan!, controller: _c, reduced: _reduced),
        ),
      ),
    );
  }
}

/// Tiempos de la secuencia, en segundos.
abstract final class QrSeq {
  static const double qrToLogoEnd = 1.0;
  static const double settleEnd = 1.4;
  static const double total = 2.7;

  /// Duración del encogimiento de cada mosaico; con el retraso máximo (0.1 s) terminan en 1.85 s, antes del trazo.
  static const double tileShrink = 0.35;
}

class QrCell {
  QrCell(this.from, this.ctrl, this.to, this.delay, this.tile);
  final Offset from, ctrl, to;
  final double delay;
  final int tile;
}

/// Datos precalculados (una vez por QR y tamaño): a dónde va cada módulo.
class QrCelebrationPlan {
  QrCelebrationPlan(String data, this.size) {
    final qr = QrImage(QrCode(payload: QrPayload.fromString(data), errorCorrectLevel: QrErrorCorrectLevel.medium));
    n = qr.moduleCount;
    m = size / (n + 2 * quietModules); // la tarjeta contiene el QR y su zona de silencio de 4 módulos
    dark = [
      for (var r = 0; r < n; r++)
        for (var c = 0; c < n; c++)
          if (qr.isDark(r, c)) (r, c)
    ];
    final mtx = LogoGeometry.matrix(size);
    tilePaths = [for (final t in LogoGeometry.tiles) t.path().transform(mtx)];
    _assign();
  }

  static const int quietModules = 4;

  final double size;
  late final int n;
  late final double m;
  late final List<(int, int)> dark;
  late final List<Path> tilePaths;
  late final double pitch;
  late final List<QrCell> cells;
  late final List<double> tileDelay; // retraso del encogimiento de cada mosaico

  Rect moduleRect(int r, int c) => Rect.fromLTWH((c + quietModules) * m, (r + quietModules) * m, m, m);

  void _assign() {
    final d = dark.length;
    var p = math.sqrt(tilePaths.fold<double>(0, (a, t) => a + t.getBounds().width * t.getBounds().height) * 0.9 / d);
    List<(Offset, int)> targets = [];
    for (var attempt = 0; attempt < 8; attempt++) {
      targets = _grid(p);
      if (targets.isEmpty) {
        p *= 0.7;
        continue;
      }
      final ratio = targets.length / d;
      if (ratio > 0.92 && ratio < 1.3) break;
      p *= math.sqrt(ratio).clamp(0.6, 1.5);
    }
    pitch = p;
    // Orden de lectura en ambos lados: las filas de arriba del QR van a las de arriba del logo.
    targets.sort((a, b) {
      final dy = (a.$1.dy / pitch).round().compareTo((b.$1.dy / pitch).round());
      return dy != 0 ? dy : a.$1.dx.compareTo(b.$1.dx);
    });
    final rnd = math.Random(7);
    cells = [];
    for (var i = 0; i < d; i++) {
      final (r, c) = dark[i];
      final from = moduleRect(r, c).center;
      final (to, tile) = targets[math.min(targets.length - 1, (i * targets.length / d).floor())];
      final mid = Offset.lerp(from, to, 0.5)!;
      final dir = to - from;
      final len = dir.distance;
      final normal = len == 0 ? Offset.zero : Offset(-dir.dy, dir.dx) / len;
      final ctrl = mid + normal * (len * 0.28 * (rnd.nextDouble() * 2 - 1));
      final delay = 0.24 * (i / d) + 0.18 * rnd.nextDouble();
      cells.add(QrCell(from, ctrl, to, delay, tile));
    }
    final center = Offset(size / 2, size / 2);
    final order = List.generate(tilePaths.length, (i) => i)
      ..sort((a, b) => (tilePaths[b].getBounds().center - center).distance.compareTo((tilePaths[a].getBounds().center - center).distance));
    tileDelay = List.filled(tilePaths.length, 0);
    for (var k = 0; k < order.length; k++) {
      tileDelay[order[k]] = 0.1 * k / (order.length - 1);
    }
  }

  /// Centros de celdas de lado [p] que caben enteras dentro de algún mosaico.
  List<(Offset, int)> _grid(double p) {
    final out = <(Offset, int)>[];
    final h = p / 2;
    for (var k = 0; k < tilePaths.length; k++) {
      final b = tilePaths[k].getBounds();
      for (var y = b.top + h; y <= b.bottom - h + 0.01; y += p) {
        for (var x = b.left + h; x <= b.right - h + 0.01; x += p) {
          final inside = tilePaths[k].contains(Offset(x - h, y - h)) &&
              tilePaths[k].contains(Offset(x + h, y - h)) &&
              tilePaths[k].contains(Offset(x - h, y + h)) &&
              tilePaths[k].contains(Offset(x + h, y + h));
          if (inside) out.add((Offset(x, y), k));
        }
      }
    }
    return out;
  }
}

class QrToCheckPainter extends CustomPainter {
  QrToCheckPainter({required this.plan, required this.controller, required this.reduced}) : super(repaint: controller);

  final QrCelebrationPlan plan;
  final AnimationController controller;
  final bool reduced;

  static const _cellCurve = Cubic(0.45, 0, 0.15, 1);

  @override
  void paint(Canvas canvas, Size size) {
    final v = controller.value;
    if (reduced) {
      // "Reducir movimiento": fundido simple del QR al estado final, sin desplazamientos.
      final r = Curves.easeInOut.transform(v);
      final bounds = Offset.zero & size;
      if (r < 1) {
        canvas.saveLayer(bounds, Paint()..color = Color.fromRGBO(0, 0, 0, 1 - r));
        paintAt(canvas, 0);
        canvas.restore();
      }
      if (r > 0) {
        canvas.saveLayer(bounds, Paint()..color = Color.fromRGBO(0, 0, 0, r));
        paintAt(canvas, QrSeq.total);
        canvas.restore();
      }
      return;
    }
    paintAt(canvas, v * QrSeq.total);
  }

  static double _seg(double t, double a, double b) => ((t - a) / (b - a)).clamp(0.0, 1.0);

  /// Dibuja el fotograma del instante [t] (segundos desde la confirmación). Público para las pruebas.
  void paintAt(Canvas canvas, double t) {
    final s = plan.size;
    final u = s / LogoGeometry.side;
    final center = Offset(s / 2, s / 2);

    // Asentamiento: el logo late una vez al reconocerse.
    var settle = 1.0;
    if (t > QrSeq.qrToLogoEnd && t < QrSeq.settleEnd) {
      final x = _seg(t, QrSeq.qrToLogoEnd, QrSeq.settleEnd);
      final pulse = x < 0.4 ? Curves.easeOut.transform(x / 0.4) : 1 - Curves.easeInOut.transform((x - 0.4) / 0.6);
      settle = 1 + 0.028 * pulse;
    }
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.scale(settle);
    canvas.translate(-center.dx, -center.dy);

    // 1) Tarjeta → marco del logo.
    final f = Curves.easeInOutCubic.transform(_seg(t, 0, QrSeq.qrToLogoEnd));
    final outerR = lerpDouble(MiseRadius.lg, LogoGeometry.frameRadius * u, f)!;
    final stroke = lerpDouble(1.2, LogoGeometry.frameStroke * u, f)!;
    final outer = RRect.fromRectAndRadius(Offset.zero & Size.square(s), Radius.circular(outerR));
    if (f < 1) {
      canvas.drawShadow(Path()..addRRect(outer), const Color(0x552C1A12), 6 * (1 - f), false);
    }
    canvas.drawRRect(outer, Paint()..color = Color.lerp(MiseSemantic.superficie, MiseColors.cremaLogo, f)!);
    canvas.drawRRect(
      outer.deflate(stroke / 2),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..color = Color.lerp(MiseSemantic.borde, MiseColors.cafeOscuro, f)!,
    );

    // 2) Módulos → mosaicos.
    if (t < QrSeq.qrToLogoEnd + 0.001) {
      final paint = Paint();
      for (final c in plan.cells) {
        final e = _cellCurve.transform(_seg(t, c.delay, c.delay + 0.55));
        final a = Offset.lerp(c.from, c.ctrl, e)!;
        final b = Offset.lerp(c.ctrl, c.to, e)!;
        final pos = Offset.lerp(a, b, e)!;
        final side = lerpDouble(plan.m + 0.4, plan.pitch * 1.06, e)!;
        paint.color = Color.lerp(MiseColors.cafeOscuro, LogoGeometry.tiles[c.tile].color, Curves.easeIn.transform(e))!;
        canvas.drawRect(Rect.fromCenter(center: pos, width: side, height: side), paint);
      }
    }

    // Puntos de la V que se vuelve palomita (se usan también como destino de los mosaicos).
    final morph = Curves.easeInOutCubic.transform(_seg(t, QrSeq.settleEnd + 0.05, QrSeq.settleEnd + 0.45));
    final pts = [
      for (var i = 0; i < 3; i++)
        Offset.lerp(LogoGeometry.toCanvas(LogoGeometry.vStroke[i], s), LogoGeometry.toCanvas(LogoGeometry.checkStroke[i], s), morph)!
    ];
    final vertex = pts[1];

    // 3) Los mosaicos exactos del logo aparecen al fundirse las celdas y se encogen hacia el vértice de la V
    //    (que se mueve hacia la palomita). Terminan antes de que empiece el trazo: no quedan restos.
    final reveal = Curves.easeInOut.transform(_seg(t, 0.74, 0.98));
    if (reveal > 0) {
      for (var k = 0; k < plan.tilePaths.length; k++) {
        final t0 = QrSeq.settleEnd + plan.tileDelay[k];
        final shrink = Curves.easeInCubic.transform(_seg(t, t0, t0 + QrSeq.tileShrink));
        final scale = 1 - shrink;
        if (scale <= 0.002) continue;
        final fade = 1 - Curves.easeIn.transform(_seg(shrink, 0.5, 1.0));
        canvas.save();
        canvas.translate(vertex.dx, vertex.dy);
        canvas.scale(scale);
        canvas.translate(-vertex.dx, -vertex.dy);
        canvas.drawPath(plan.tilePaths[k], Paint()..color = LogoGeometry.tiles[k].color.withValues(alpha: reveal * fade));
        canvas.restore();
      }
    }

    // 4) La V del logo → palomita.
    final vIn = _seg(t, QrSeq.settleEnd, QrSeq.settleEnd + 0.15);
    if (vIn > 0) {
      final full = Path()
        ..moveTo(pts[0].dx, pts[0].dy)
        ..lineTo(pts[1].dx, pts[1].dy)
        ..lineTo(pts[2].dx, pts[2].dy);
      // La V se recoge al deformarse y luego la palomita se dibuja hasta el final con PathMetric.
      final draw = Curves.easeOutCubic.transform(_seg(t, 1.9, 2.3));
      final visible = morph < 1 ? lerpDouble(1.0, 0.45, morph)! : lerpDouble(0.45, 1.0, draw)!;
      final width = lerpDouble(LogoGeometry.vStrokeWidth, LogoGeometry.checkStrokeWidth, morph)! * u;
      final metric = full.computeMetrics().first;
      final shown = metric.extractPath(0, metric.length * visible);

      // Rebote corto al terminar de dibujarse.
      final bx = _seg(t, 2.25, 2.62);
      final bump = bx <= 0 || bx >= 1 ? 0.0 : math.sin(math.pi * bx) * (1 - 0.5 * bx) * 0.09;
      final pivot = LogoGeometry.toCanvas(const Offset(600, 590), s);
      canvas.save();
      canvas.translate(pivot.dx, pivot.dy);
      canvas.scale(1 + bump);
      canvas.translate(-pivot.dx, -pivot.dy);
      canvas.drawPath(
        shown,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round
          ..strokeWidth = width
          ..color = MiseSemantic.estadoExito.withValues(alpha: Curves.easeOut.transform(vIn)),
      );
      canvas.restore();
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(QrToCheckPainter old) => old.plan != plan || old.reduced != reduced;
}
