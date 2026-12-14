import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../models.dart';
import '../state.dart';
import '../widgets/common.dart';
import '../widgets/qr_view.dart';

/// Cobro con CoDi: QR, cuenta regresiva y estados (pendiente, pagado, expirado, cancelado, fallido).
class PayScreen extends StatefulWidget {
  const PayScreen({super.key, required this.state});
  final AppState state;

  @override
  State<PayScreen> createState() => _PayScreenState();
}

class _PayScreenState extends State<PayScreen> {
  AppState get s => widget.state;
  Timer? _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _clock?.cancel();
    super.dispose();
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('¿Cancelar el cobro?'),
        content: const Text('Si el cliente ya escaneó el código, el pago todavía puede llegar. '
            'Si llega con la cuenta aún abierta, se aceptará.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Seguir esperando')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Cancelar cobro')),
        ],
      ),
    );
    if (ok == true) {
      final done = await s.cancelPayment();
      if (!done && mounted) showMessage(context, s.takeError() ?? 'No se pudo cancelar.');
      if (done && mounted) Navigator.of(context).pop();
    }
  }

  Future<void> _newQr() async {
    s.clearPayment();
    final ok = await s.startPayment();
    if (!ok && mounted) {
      showMessage(context, s.takeError() ?? 'No se pudo generar el código.');
      Navigator.of(context).pop();
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final p = s.payment;
        final bill = s.bill;
        return Scaffold(
          appBar: AppBar(
            toolbarHeight: 64,
            backgroundColor: MiseSemantic.superficieOscura,
            foregroundColor: MiseSemantic.textoSobreOscuro,
            automaticallyImplyLeading: false,
            title: Text('Cobro con CoDi · Mesa ${bill?.tableNumber ?? ''}',
                style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
            actions: [
              if (!s.online)
                Padding(
                  padding: const EdgeInsets.only(right: MiseSpace.s7),
                  child: Center(child: Text('Sin conexión', style: MiseType.label.copyWith(color: MiseColors.durazno))),
                ),
            ],
          ),
          body: p == null
              ? const Center(child: Text('Preparando el cobro…'))
              : Padding(
                  padding: const EdgeInsets.all(MiseSpace.s8),
                  child: Row(
                    children: [
                      Expanded(child: Center(child: _Left(p: p))),
                      const SizedBox(width: MiseSpace.s8),
                      Expanded(child: _Right(state: s, p: p, onCancel: _cancel, onNewQr: _newQr)),
                    ],
                  ),
                ),
        );
      },
    );
  }
}

class _Left extends StatelessWidget {
  const _Left({required this.p});
  final PaymentInfo p;

  @override
  Widget build(BuildContext context) {
    if (p.paid) {
      return Column(mainAxisSize: MainAxisSize.min, children: [
        const MiseLogo(size: 220),
        const SizedBox(height: MiseSpace.s6),
        Icon(Icons.check_circle, size: 72, color: MiseSemantic.estadoExito, semanticLabel: 'Pago recibido'),
      ]);
    }
    if (p.pending && p.qrString != null) return QrView(data: p.qrString!, size: 440);
    return SizedBox(
      width: 440,
      height: 440,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: MiseSemantic.superficieMarco,
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          border: Border.all(color: MiseSemantic.borde),
        ),
        child: Center(child: Icon(p.status == 'failed' ? Icons.error_outline : Icons.timer_off_outlined, size: 72, color: MiseSemantic.textoSuave)),
      ),
    );
  }
}

class _Right extends StatelessWidget {
  const _Right({required this.state, required this.p, required this.onCancel, required this.onNewQr});
  final AppState state;
  final PaymentInfo p;
  final VoidCallback onCancel;
  final VoidCallback onNewQr;

  String _countdown() {
    final left = p.expiresAt?.difference(DateTime.now()).inSeconds ?? 0;
    final t = left < 0 ? 0 : left;
    return '${(t ~/ 60).toString().padLeft(2, '0')}:${(t % 60).toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final (String title, String body) = switch (p.status) {
      'paid' => ('Pago recibido', p.paidLate ? 'El pago llegó después de que el código expirara, y se aplicó a la cuenta.' : 'La cuenta quedó pagada y la mesa libre.'),
      'expired' => ('El código expiró', 'Nadie lo pagó a tiempo. Genera uno nuevo para cobrar.'),
      'cancelled' => ('Cobro cancelado', 'La cuenta sigue abierta.'),
      'failed' => ('No se pudo crear el cobro', 'pey no respondió. Inténtalo de nuevo.'),
      _ => ('Esperando el pago', 'Pide al cliente que abra la app de su banco, elija CoDi y escanee el código.'),
    };
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(money(p.amountCents), style: MiseType.figureLarge.copyWith(fontSize: 64, height: 1.1)),
        const SizedBox(height: MiseSpace.s3),
        Text(state.bill == null ? '' : 'Cuenta ${state.bill!.number}', style: MiseType.bodyLarge.copyWith(color: MiseSemantic.textoSuave)),
        const SizedBox(height: MiseSpace.s8),
        Text(title, style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: MiseSpace.s3),
        Text(body, style: MiseType.bodyLarge.copyWith(color: MiseSemantic.textoSuave)),
        if (p.pending) ...[
          const SizedBox(height: MiseSpace.s6),
          Row(children: [
            const Icon(Icons.schedule, color: MiseSemantic.textoSuave),
            const SizedBox(width: MiseSpace.s3),
            Text('Expira en ${_countdown()}', style: MiseType.figure),
          ]),
        ],
        const SizedBox(height: MiseSpace.s8),
        if (p.pending) ...[
          if (state.serverInfo.simulated) ...[
            _SimBanner(onTap: state.simulatePay),
            const SizedBox(height: MiseSpace.s4),
          ],
          OutlinedButton(onPressed: state.busy ? null : onCancel, child: const Text('Cancelar cobro')),
        ],
        if (p.status == 'expired' || p.status == 'cancelled')
          FilledButton(onPressed: state.busy ? null : onNewQr, child: const Text('Generar nuevo código')),
        if (p.status == 'failed')
          FilledButton(
            onPressed: state.busy ? null : () async {
              final ok = await state.startPayment(retry: true);
              if (!ok && context.mounted) showMessage(context, state.takeError() ?? 'No se pudo crear el cobro.');
            },
            child: const Text('Reintentar'),
          ),
        if (p.status != 'paid' && !p.pending) ...[
          const SizedBox(height: MiseSpace.s4),
          OutlinedButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Volver a la cuenta')),
        ],
        if (p.paid) FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Volver a las mesas')),
      ],
    );
  }
}

/// Aviso inequívoco: este cobro NO es real. Solo aparece si el servidor corre con PEY_SIMULATE=true.
class _SimBanner extends StatelessWidget {
  const _SimBanner({required this.onTap});
  final Future<void> Function() onTap;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(MiseSpace.s4),
        decoration: BoxDecoration(
          color: MiseSemantic.estadoAvisoFondo,
          borderRadius: BorderRadius.circular(MiseRadius.md),
          border: Border.all(color: MiseSemantic.estadoAviso),
        ),
        child: Row(children: [
          Expanded(
            child: Text('Cobro SIMULADO (desarrollo): este QR no es válido en ningún banco.',
                style: MiseType.label.copyWith(color: MiseSemantic.estadoAviso)),
          ),
          const SizedBox(width: MiseSpace.s4),
          TextButton(onPressed: onTap, child: const Text('Simular pago')),
        ]),
      );
}
