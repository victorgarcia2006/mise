import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:mise_brand/mise_tokens.dart';

class MiseLogo extends StatelessWidget {
  const MiseLogo({super.key, this.size = MiseSize.logoBarra});
  final double size;

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Mise',
        child: SvgPicture.asset('logo_mise.svg', package: 'mise_brand', width: size, height: size),
      );
}

/// Estado de una mesa: color + texto (el color nunca va solo).
class StatusPill extends StatelessWidget {
  const StatusPill({super.key, required this.status, this.label});
  final String status;
  final String? label;

  static const _labels = {'free': 'Libre', 'occupied': 'Ocupada', 'billing': 'Cuenta pedida', 'paying': 'Cobrando'};

  @override
  Widget build(BuildContext context) {
    final (Color bg, Color fg) = switch (status) {
      'occupied' => (MiseSemantic.estadoInfoFondo, MiseSemantic.estadoInfo),
      'billing' => (MiseSemantic.estadoAvisoFondo, MiseSemantic.estadoAviso),
      'paying' => (MiseSemantic.estadoExitoFondo, MiseSemantic.estadoExito),
      _ => (MiseColors.crema, MiseSemantic.textoSuave),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s4, vertical: MiseSpace.s2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(MiseRadius.pill),
        border: Border.all(color: status == 'free' ? MiseSemantic.borde : Colors.transparent),
      ),
      child: Text(label ?? _labels[status] ?? status, style: MiseType.label.copyWith(color: fg)),
    );
  }
}

void showMessage(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Text(text),
      // Se queda a la izquierda para no tapar los botones de acción del panel derecho.
      margin: EdgeInsets.fromLTRB(MiseSpace.s5, 0, MediaQuery.sizeOf(context).width * 0.4 + MiseSpace.s5, MiseSpace.s5),
    ));
}
