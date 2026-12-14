import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';
import 'package:qr/qr.dart';

/// Dibuja el QR módulo por módulo (no usa imagen): así la animación QR → logo puede mover cada módulo.
class QrView extends StatelessWidget {
  const QrView({super.key, required this.data, this.size = 420});
  final String data;
  final double size;

  @override
  Widget build(BuildContext context) {
    final qr = QrImage(QrCode(payload: QrPayload.fromString(data), errorCorrectLevel: QrErrorCorrectLevel.medium));
    return Semantics(
      label: 'Código QR de CoDi para pagar',
      image: true,
      child: Container(
        width: size,
        height: size,
        padding: EdgeInsets.all(size * 0.06),
        decoration: BoxDecoration(
          color: MiseSemantic.superficie,
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          border: Border.all(color: MiseSemantic.borde),
          boxShadow: MiseElevation.md,
        ),
        child: CustomPaint(painter: _QrPainter(qr)),
      ),
    );
  }
}

class _QrPainter extends CustomPainter {
  _QrPainter(this.qr);
  final QrImage qr;

  @override
  void paint(Canvas canvas, Size size) {
    final n = qr.moduleCount;
    final cell = size.width / n;
    final paint = Paint()..color = MiseSemantic.texto;
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (qr.isDark(y, x)) {
          // +0.5 evita costuras finas entre módulos al escalar.
          canvas.drawRect(Rect.fromLTWH(x * cell, y * cell, cell + 0.5, cell + 0.5), paint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(_QrPainter old) => old.qr != qr;
}
