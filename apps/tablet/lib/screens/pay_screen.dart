import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../models.dart';
import '../state.dart';
import '../widgets/common.dart';
import '../widgets/qr_to_check.dart';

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
            // Volver a la cuenta NO cancela el cobro: el QR sigue vivo y la cuenta queda en "Ver cobro en curso".
            leading: p == null || p.paid
                ? null
                : IconButton(
                    tooltip: 'Volver a la cuenta (el cobro sigue activo)',
                    icon: const Icon(Icons.arrow_back),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
            titleSpacing: p == null || p.paid ? MiseSpace.s7 : 0,
            title: Row(children: [
              const MiseLogo(),
              const SizedBox(width: MiseSpace.s4),
              Text('Cobro con CoDi · Mesa ${bill?.tableNumber ?? ''}',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
            ]),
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
                  padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s8, vertical: MiseSpace.s6),
                  child: Row(
                    children: [
                      // El QR ocupa y centra toda su mitad, lo más grande que quepa.
                      Expanded(child: LayoutBuilder(builder: (context, c) {
                        final side = (c.maxWidth < c.maxHeight ? c.maxWidth : c.maxHeight).clamp(240.0, 640.0);
                        return Center(child: _Left(p: p, size: side));
                      })),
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
  const _Left({required this.p, required this.size});
  final PaymentInfo p;
  final double size;

  @override
  Widget build(BuildContext context) {
    // Pendiente o pagado: el mismo lienzo. Al pasar a pagado el QR se transforma en logo y luego en palomita.
    if (p.paid || (p.pending && p.qrString != null)) {
      return QrToCheck(qrString: p.qrString, paid: p.paid, size: size);
    }
    return SizedBox(
      width: size,
      height: size,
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
        // "Pago recibido" aparece cuando el logo ya se reconoce (1.0 s), no mientras el QR todavía se deshace.
        _AfterDelay(
          key: ValueKey(p.status),
          delay: p.paid && !state.paidAtOpen ? const Duration(milliseconds: 1000) : Duration.zero,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(title, style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: MiseSpace.s3),
            Text(body, style: MiseType.bodyLarge.copyWith(color: MiseSemantic.textoSuave)),
          ]),
        ),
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

/// Muestra [child] con un fundido después de [delay]. Con "reducir movimiento" aparece de inmediato.
class _AfterDelay extends StatefulWidget {
  const _AfterDelay({super.key, required this.delay, required this.child});
  final Duration delay;
  final Widget child;

  @override
  State<_AfterDelay> createState() => _AfterDelayState();
}

class _AfterDelayState extends State<_AfterDelay> {
  Timer? _t;
  late bool _shown = widget.delay == Duration.zero;

  @override
  void initState() {
    super.initState();
    if (!_shown) _t = Timer(widget.delay, () => mounted ? setState(() => _shown = true) : null);
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.disableAnimationsOf(context);
    return AnimatedOpacity(
      opacity: _shown || reduced ? 1 : 0,
      duration: reduced ? Duration.zero : MiseMotion.base,
      curve: MiseMotion.entrada,
      // El espacio ya está reservado: el texto no empuja nada al aparecer.
      child: widget.child,
    );
  }
}
