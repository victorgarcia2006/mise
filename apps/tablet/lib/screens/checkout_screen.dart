import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../models.dart';
import '../state.dart';
import '../widgets/common.dart';
import '../widgets/qr_to_check.dart';

/// Antes de cobrar: cómo se divide la cuenta, la propina y si se imprime el ticket.
/// A la izquierda, el ticket digital de TODA la mesa; si la cuenta se separa, las separaciones van dentro del mismo ticket.
class CheckoutScreen extends StatefulWidget {
  const CheckoutScreen({super.key, required this.state});
  final AppState state;

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  AppState get s => widget.state;
  late String _mode;
  int _n = 2;
  int _tipPercent = 0;
  int? _tipCents; // propina en monto fijo ("otro monto"); null = se usa el porcentaje
  bool? _print; // respuesta a "¿ticket impreso?"; null = sin responder

  @override
  void initState() {
    super.initState();
    final b = s.bill!;
    _mode = b.lines.any((l) => l.diner != null) ? 'diners' : 'none';
    _tipPercent = b.tipPercent ?? 0;
    if (b.tipPercent == null && b.tipCents > 0) _tipCents = b.tipCents;
    _print = b.printTicket;
    if (b.parts.length > 1 && b.lines.every((l) => l.diner == null)) {
      _mode = 'equal';
      _n = b.parts.length;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _apply());
  }

  int get _dinerCount {
    var n = s.order?.guests ?? 2;
    for (final l in s.bill?.lines ?? const <BillLine>[]) {
      final d = l.diner;
      if (d != null && d > n) n = d;
    }
    return n.clamp(1, 12);
  }

  Future<void> _apply({List<Map<String, dynamic>>? assignments}) async {
    final ok = await s.checkout(
      mode: _mode,
      n: _mode == 'equal' ? _n : null,
      tipPercent: _tipCents == null ? _tipPercent : null,
      tipCents: _tipCents,
      printTicket: _print,
      assignments: assignments,
    );
    if (!ok && mounted) {
      final e = s.takeError();
      if (e != null) showMessage(context, e);
    }
  }

  Future<void> _askTip() async {
    final ctrl = TextEditingController();
    final cents = await showDialog<int>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Propina en pesos'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(prefixText: '\$ '),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(
            onPressed: () {
              final d = double.tryParse(ctrl.text.replaceAll(',', '.'));
              Navigator.pop(ctx, d == null || d < 0 ? null : (d * 100).round());
            },
            child: const Text('Aplicar'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (cents != null) {
      setState(() => _tipCents = cents);
      await _apply();
    }
  }

  Future<void> _next() async {
    final paid = await Navigator.of(context).push<bool>(MaterialPageRoute<bool>(builder: (_) => PartsScreen(state: s)));
    if (!mounted) return;
    if (paid == true) {
      Navigator.of(context).pop(true);
    } else if (s.bill?.locked == true) {
      Navigator.of(context).pop(false); // ya hay cobros en curso: la división ya no se cambia aquí
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final b = s.bill;
        if (b == null) return const Scaffold(body: SizedBox.shrink());
        return Scaffold(
          appBar: AppBar(
            toolbarHeight: 64,
            backgroundColor: MiseSemantic.superficieOscura,
            foregroundColor: MiseSemantic.textoSobreOscuro,
            title: Row(children: [
              const MiseLogo(),
              const SizedBox(width: MiseSpace.s4),
              Text('Cobrar · Mesa ${b.tableNumber}', style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
            ]),
          ),
          body: Row(
            children: [
              Expanded(flex: 3, child: _Ticket(bill: b)),
              const VerticalDivider(width: 1, color: MiseSemantic.borde),
              Expanded(flex: 2, child: ColoredBox(color: MiseSemantic.superficie, child: _options(context, b))),
            ],
          ),
        );
      },
    );
  }

  Widget _options(BuildContext context, Bill b) {
    final t = Theme.of(context).textTheme;
    return ListView(
      padding: const EdgeInsets.all(MiseSpace.s6),
      children: [
        Text('Dividir la cuenta', style: t.titleLarge),
        const SizedBox(height: MiseSpace.s3),
        SegmentedButton<String>(
          showSelectedIcon: false,
          segments: const [
            ButtonSegment<String>(value: 'none', label: Text('Una cuenta')),
            ButtonSegment<String>(value: 'equal', label: Text('Partes iguales')),
            ButtonSegment<String>(value: 'diners', label: Text('Por comensal')),
          ],
          selected: {_mode},
          onSelectionChanged: (v) {
            setState(() => _mode = v.first);
            _apply();
          },
        ),
        if (_mode == 'equal') ...[
          const SizedBox(height: MiseSpace.s4),
          Row(children: [
            IconButton.outlined(
              tooltip: 'Una parte menos',
              onPressed: _n <= 2 ? null : () { setState(() => _n--); _apply(); },
              icon: const Icon(Icons.remove),
            ),
            SizedBox(width: 120, child: Text('$_n partes', textAlign: TextAlign.center, style: MiseType.figure)),
            IconButton.outlined(
              tooltip: 'Una parte más',
              onPressed: _n >= 12 ? null : () { setState(() => _n++); _apply(); },
              icon: const Icon(Icons.add),
            ),
          ]),
        ],
        if (_mode == 'diners') ...[
          const SizedBox(height: MiseSpace.s4),
          Text('¿De quién es cada platillo? Lo compartido se divide entre todos.', style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
          const SizedBox(height: MiseSpace.s3),
          for (var i = 0; i < b.lines.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: MiseSpace.s3),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${b.lines[i].quantity}× ${b.lines[i].name}', style: MiseType.body),
                Wrap(spacing: MiseSpace.s2, runSpacing: MiseSpace.s2, children: [
                  ChoiceChip(
                    label: const Text('Compartido'),
                    selected: b.lines[i].diner == null,
                    onSelected: (_) => _apply(assignments: [{'lineIndex': i, 'diner': null}]),
                  ),
                  for (var d = 1; d <= _dinerCount; d++)
                    ChoiceChip(
                      label: Text('$d'),
                      selected: b.lines[i].diner == d,
                      onSelected: (_) => _apply(assignments: [{'lineIndex': i, 'diner': d}]),
                    ),
                ]),
              ]),
            ),
        ],
        const SizedBox(height: MiseSpace.s6),
        Text('Propina', style: t.titleLarge),
        const SizedBox(height: MiseSpace.s3),
        Wrap(spacing: MiseSpace.s3, runSpacing: MiseSpace.s3, children: [
          for (final p in const [0, 10, 15, 20])
            ChoiceChip(
              label: Text(p == 0 ? 'Sin propina' : '$p%'),
              selected: _tipCents == null && _tipPercent == p,
              onSelected: (_) {
                setState(() {
                  _tipPercent = p;
                  _tipCents = null;
                });
                _apply();
              },
            ),
          ChoiceChip(label: Text(_tipCents == null ? 'Otro monto' : 'Otro: ${money(_tipCents!)}'), selected: _tipCents != null, onSelected: (_) => _askTip()),
        ]),
        const SizedBox(height: MiseSpace.s6),
        Text('¿Imprimir el ticket?', style: t.titleLarge),
        const SizedBox(height: MiseSpace.s3),
        Wrap(spacing: MiseSpace.s3, children: [
          ChoiceChip(label: const Text('Sí, imprimir'), selected: _print == true, onSelected: (_) { setState(() => _print = true); _apply(); }),
          ChoiceChip(label: const Text('No, solo digital'), selected: _print == false, onSelected: (_) { setState(() => _print = false); _apply(); }),
        ]),
        const SizedBox(height: MiseSpace.s2),
        Text('Se imprime una sola vez, cuando se confirma el pago de toda la mesa.', style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
        const SizedBox(height: MiseSpace.s7),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
          onPressed: s.busy || _print == null || b.parts.isEmpty ? null : _next,
          child: Text(b.parts.length > 1 ? 'Continuar: cobrar ${b.parts.length} cuentas' : 'Continuar al cobro'),
        ),
        if (_print == null)
          Padding(
            padding: const EdgeInsets.only(top: MiseSpace.s3),
            child: Text('Elige si se imprime el ticket para continuar.', textAlign: TextAlign.center, style: MiseType.caption.copyWith(color: MiseSemantic.estadoAviso)),
          ),
      ],
    );
  }
}

/// El ticket digital de toda la mesa. Con cuentas separadas, cada subcuenta aparece dentro del mismo ticket.
class _Ticket extends StatelessWidget {
  const _Ticket({required this.bill});
  final Bill bill;

  @override
  Widget build(BuildContext context) {
    final split = bill.parts.length > 1;
    return Padding(
      padding: const EdgeInsets.all(MiseSpace.s6),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: MiseSemantic.superficieMarco,
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          border: Border.all(color: MiseSemantic.borde),
        ),
        child: ListView(
          padding: const EdgeInsets.all(MiseSpace.s7),
          children: [
            Row(children: [
              const MiseLogo(),
              const SizedBox(width: MiseSpace.s4),
              Expanded(child: Text('Cuenta ${bill.number} · Mesa ${bill.tableNumber}', style: Theme.of(context).textTheme.titleLarge)),
            ]),
            const SizedBox(height: MiseSpace.s5),
            for (final l in bill.lines) _Row(left: '${l.quantity}× ${l.name}', right: money(l.totalCents), sub: l.diner == null ? null : 'Comensal ${l.diner}'),
            const Divider(color: MiseSemantic.borde),
            if (bill.tipCents > 0) ...[
              _Row(left: 'Consumo', right: money(bill.totalCents)),
              _Row(left: bill.tipPercent == null ? 'Propina' : 'Propina ${bill.tipPercent}%', right: money(bill.tipCents)),
            ],
            const SizedBox(height: MiseSpace.s2),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Total', style: MiseType.bodyLarge),
                Text(money(bill.grandTotalCents), style: MiseType.figureLarge.copyWith(fontSize: 40, height: 1.1)),
              ],
            ),
            if (split) ...[
              const SizedBox(height: MiseSpace.s6),
              Text('Cuentas separadas (${bill.parts.length})', style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: MiseSpace.s3),
              for (final p in bill.parts)
                Container(
                  margin: const EdgeInsets.only(bottom: MiseSpace.s4),
                  padding: const EdgeInsets.all(MiseSpace.s5),
                  decoration: BoxDecoration(borderRadius: BorderRadius.circular(MiseRadius.md), border: Border.all(color: MiseSemantic.bordeControl)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(p.label, style: MiseType.bodyLarge.copyWith(fontWeight: FontWeight.w600)),
                        Text(money(p.totalCents), style: MiseType.figure),
                      ],
                    ),
                    for (final i in p.items) _Row(left: '${i.quantity > 1 ? '${i.quantity}× ' : ''}${i.name}', right: money(i.totalCents)),
                    if (p.tipCents > 0) _Row(left: 'Propina', right: money(p.tipCents)),
                  ]),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.left, required this.right, this.sub});
  final String left;
  final String right;
  final String? sub;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: MiseSpace.s2),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(left, style: MiseType.body),
                if (sub != null) Text(sub!, style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
              ]),
            ),
            Text(right, style: MiseType.figure),
          ],
        ),
      );
}

/// Cobro por subcuenta: CoDi (un QR por cuenta, todos a la vez), efectivo o tarjeta. CoDi es la opción principal.
class PartsScreen extends StatefulWidget {
  const PartsScreen({super.key, required this.state});
  final AppState state;

  @override
  State<PartsScreen> createState() => _PartsScreenState();
}

class _PartsScreenState extends State<PartsScreen> {
  AppState get s => widget.state;
  Timer? _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _clock?.cancel();
    super.dispose();
  }

  Future<void> _all() async {
    await s.payAllCodi();
    final e = s.takeError();
    if (e != null && mounted) showMessage(context, e);
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final b = s.bill;
        if (b == null) return const Scaffold(body: SizedBox.shrink());
        final paidCount = b.parts.where((p) => p.paid).length;
        final billPaid = b.status == 'paid';
        final freeToQr = b.parts.where((p) => p.open && s.partBlockedReason(p) == null && !(s.partPayments[p.id]?.pending ?? false)).length;
        return Scaffold(
          appBar: AppBar(
            toolbarHeight: 64,
            backgroundColor: MiseSemantic.superficieOscura,
            foregroundColor: MiseSemantic.textoSobreOscuro,
            title: Row(children: [
              const MiseLogo(),
              const SizedBox(width: MiseSpace.s4),
              Text('Cobro con CoDi · Mesa ${b.tableNumber}', style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
            ]),
            actions: [
              if (!s.online)
                Padding(
                  padding: const EdgeInsets.only(right: MiseSpace.s7),
                  child: Center(child: Text('Sin conexión', style: MiseType.label.copyWith(color: MiseColors.durazno))),
                ),
            ],
          ),
          body: Column(
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s7, vertical: MiseSpace.s5),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(money(b.grandTotalCents), style: MiseType.figureLarge.copyWith(fontSize: 44, height: 1.1)),
                      Text(
                        billPaid
                            ? 'Cuenta pagada'
                            : b.parts.length > 1
                                ? '$paidCount de ${b.parts.length} cuentas pagadas${b.tipCents > 0 ? ' · propina ${money(b.tipCents)}' : ''}'
                                : 'Cuenta ${b.number}${b.tipCents > 0 ? ' · propina ${money(b.tipCents)}' : ''}',
                        style: MiseType.bodyLarge.copyWith(color: billPaid ? MiseSemantic.estadoExito : MiseSemantic.textoSuave),
                      ),
                    ]),
                  ),
                  if (billPaid)
                    FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('Volver a las mesas'))
                  else if (b.parts.length > 1 && freeToQr > 1)
                    FilledButton.icon(
                      onPressed: s.busy ? null : _all,
                      icon: const Icon(Icons.qr_code_2),
                      label: Text('Generar los $freeToQr códigos CoDi'),
                    ),
                ]),
              ),
              const Divider(height: 1, color: MiseSemantic.borde),
              Expanded(
                child: LayoutBuilder(builder: (context, c) {
                  final n = b.parts.length;
                  final cols = n <= 1 ? 1 : (n == 2 ? 2 : 3);
                  const gap = MiseSpace.s5;
                  final inner = c.maxWidth - 2 * MiseSpace.s7;
                  final w = n <= 1 ? inner.clamp(300.0, 560.0) : (inner - gap * (cols - 1)) / cols;
                  return SingleChildScrollView(
                    padding: const EdgeInsets.all(MiseSpace.s7),
                    child: Center(
                      child: Wrap(
                        spacing: gap,
                        runSpacing: gap,
                        alignment: WrapAlignment.center,
                        crossAxisAlignment: WrapCrossAlignment.start,
                        children: [for (final p in b.parts) _PartCard(state: s, part: p, width: w)],
                      ),
                    ),
                  );
                }),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _PartCard extends StatelessWidget {
  const _PartCard({required this.state, required this.part, required this.width});
  final AppState state;
  final BillPart part;
  final double width;

  String _countdown(DateTime? at) {
    final left = at?.difference(DateTime.now()).inSeconds ?? 0;
    final t = left < 0 ? 0 : left;
    return '${(t ~/ 60).toString().padLeft(2, '0')}:${(t % 60).toString().padLeft(2, '0')}';
  }

  Future<void> _codi(BuildContext context, {bool retry = false}) async {
    final ok = await state.payPartCodi(part, retry: retry);
    if (!ok && context.mounted) {
      final e = state.takeError();
      if (e != null) showMessage(context, e);
    }
  }

  Future<void> _manual(BuildContext context, String method) async {
    final name = method == 'cash' ? 'efectivo' : 'tarjeta';
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('¿Ya cobraste en $name?'),
        content: Text('${part.label}: ${money(part.totalCents)}. Se marcará como pagada en $name.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Todavía no')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text('Sí, pagado en $name')),
        ],
      ),
    );
    if (yes != true) return;
    final ok = await state.payPartManual(part, method);
    if (!ok && context.mounted) {
      final e = state.takeError();
      if (e != null) showMessage(context, e);
    }
  }

  Future<void> _cancel(BuildContext context) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('¿Cancelar este cobro?'),
        content: const Text('Si el cliente ya escaneó el código, el pago todavía puede llegar. Si llega con la cuenta aún abierta, se aceptará.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Seguir esperando')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Cancelar cobro')),
        ],
      ),
    );
    if (yes != true) return;
    final ok = await state.cancelPartPayment(part);
    if (!ok && context.mounted) {
      final e = state.takeError();
      if (e != null) showMessage(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pay = state.partPayments[part.id];
    final qrSize = (width - 2 * MiseSpace.s5).clamp(180.0, 380.0);
    final reason = state.partBlockedReason(part);
    final t = Theme.of(context).textTheme;

    final List<Widget> body;
    if (pay != null && pay.qrString != null && (pay.pending || pay.paid)) {
      body = [
        Center(child: QrToCheck(key: ValueKey(pay.id), qrString: pay.qrString, paid: pay.paid, size: qrSize)),
        const SizedBox(height: MiseSpace.s4),
        if (pay.pending) ...[
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.schedule, color: MiseSemantic.textoSuave),
            const SizedBox(width: MiseSpace.s3),
            Text('Expira en ${_countdown(pay.expiresAt)}', style: MiseType.figure),
          ]),
          const SizedBox(height: MiseSpace.s3),
          Text('El cliente abre su app de banco, elige CoDi y escanea.', textAlign: TextAlign.center, style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
          if (state.serverInfo.simulated)
            TextButton(onPressed: () => state.api.simulatePay(pay.id), child: const Text('Simular pago (solo desarrollo)')),
          const SizedBox(height: MiseSpace.s3),
          OutlinedButton(onPressed: state.busy ? null : () => _cancel(context), child: const Text('Cancelar cobro')),
        ] else
          Text('Pagado con CoDi', textAlign: TextAlign.center, style: t.titleLarge?.copyWith(color: MiseSemantic.estadoExito)),
      ];
    } else if (part.paid) {
      body = [
        const Icon(Icons.check_circle, size: 72, color: MiseSemantic.estadoExito),
        const SizedBox(height: MiseSpace.s3),
        Text('Pagado con ${part.methodLabel}', textAlign: TextAlign.center, style: t.titleLarge?.copyWith(color: MiseSemantic.estadoExito)),
      ];
    } else {
      final failed = pay?.status == 'failed';
      final msg = switch (pay?.status) {
        'expired' => 'El código expiró. Genera uno nuevo.',
        'cancelled' => 'Cobro cancelado.',
        'failed' => 'No se pudo crear el cobro. Inténtalo de nuevo.',
        _ => null,
      };
      body = [
        if (msg != null) Padding(padding: const EdgeInsets.only(bottom: MiseSpace.s3), child: Text(msg, style: MiseType.body.copyWith(color: MiseSemantic.estadoAviso))),
        FilledButton.icon(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(64)),
          onPressed: state.busy || reason != null ? null : () => _codi(context, retry: failed),
          icon: const Icon(Icons.qr_code_2, size: 28),
          label: Text(failed ? 'Reintentar con CoDi' : 'Cobrar con CoDi', style: const TextStyle(fontSize: 18)),
        ),
        if (reason != null)
          Padding(padding: const EdgeInsets.only(top: MiseSpace.s3), child: Text(reason, style: MiseType.caption.copyWith(color: MiseSemantic.estadoAviso))),
        const SizedBox(height: MiseSpace.s4),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: state.busy ? null : () => _manual(context, 'cash'), child: const Text('Efectivo'))),
          const SizedBox(width: MiseSpace.s3),
          Expanded(child: OutlinedButton(onPressed: state.busy ? null : () => _manual(context, 'card'), child: const Text('Tarjeta'))),
        ]),
      ];
    }

    return SizedBox(
      width: width,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: MiseSemantic.superficie,
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          border: Border.all(color: part.paid ? MiseSemantic.estadoExito : MiseSemantic.borde),
        ),
        child: Padding(
          padding: const EdgeInsets.all(MiseSpace.s5),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: Text(part.label, style: t.titleLarge)),
                  Text(money(part.totalCents), style: MiseType.figureLarge.copyWith(fontSize: 32, height: 1.1)),
                ],
              ),
              if (part.tipCents > 0)
                Text('Consumo ${money(part.subtotalCents)} + propina ${money(part.tipCents)}', style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
              const SizedBox(height: MiseSpace.s4),
              ...body,
            ],
          ),
        ),
      ),
    );
  }
}
