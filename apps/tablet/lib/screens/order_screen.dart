import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../models.dart';
import '../state.dart';
import '../widgets/common.dart';
import 'checkout_screen.dart';

class OrderScreen extends StatefulWidget {
  const OrderScreen({super.key, required this.state});
  final AppState state;

  @override
  State<OrderScreen> createState() => _OrderScreenState();
}

class _OrderScreenState extends State<OrderScreen> {
  int _category = 0;
  AppState get s => widget.state;

  void _toast(String text) => showMessage(context, text);

  Future<void> _guard(Future<void> Function() action) async {
    await action();
    final e = s.takeError();
    if (e != null && mounted) _toast(e);
  }

  Future<void> _editComment(OrderLine line) async {
    final text = await showDialog<String>(context: context, builder: (_) => _CommentDialog(line: line));
    if (text != null) await _guard(() => s.setComment(line, text));
  }

  Future<void> _send() => _guard(() async {
        final n = await s.sendToKitchen();
        if (n != null && mounted) _toast('Comanda $n enviada a cocina.');
      });

  Future<void> _bill() => _guard(() async {
        await s.requestBill();
      });

  Future<void> _pay() async {
    final b = s.bill;
    if (b == null) return;
    // Con una subcuenta ya en cobro o pagada la división ya no cambia: directo a cobrar.
    final paid = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(builder: (_) => b.locked ? PartsScreen(state: s) : CheckoutScreen(state: s)),
    );
    if (!mounted) return;
    if (paid == true || s.bill?.status == 'paid') {
      Navigator.of(context).pop(); // cuenta pagada: de vuelta a las mesas
    } else {
      final fresh = await s.refreshBill();
      if (!fresh && mounted) _toast(s.takeError() ?? 'No se pudo actualizar la cuenta.');
    }
  }

  Future<void> _voidBill() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('¿Anular la cuenta?'),
        content: const Text('Podrás agregar platillos y volver a pedirla.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Conservar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Anular cuenta')),
        ],
      ),
    );
    if (ok == true) await _guard(() async => s.voidBill());
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final order = s.order;
        final table = s.currentTable;
        if (order == null || table == null) return const Scaffold(body: SizedBox.shrink());
        final billing = s.bill != null && s.bill!.status != 'void';
        final cats = s.menu;
        final cat = cats.isEmpty ? null : cats[_category.clamp(0, cats.length - 1)];

        return Scaffold(
          // El teclado solo lo usa el diálogo de comentario (que ya lo respeta); la pantalla de fondo no se encoge.
          resizeToAvoidBottomInset: false,
          appBar: AppBar(
            toolbarHeight: 64,
            backgroundColor: MiseSemantic.superficieOscura,
            foregroundColor: MiseSemantic.textoSobreOscuro,
            leading: IconButton(
              tooltip: 'Volver a las mesas',
              icon: const Icon(Icons.arrow_back),
              onPressed: () => Navigator.of(context).pop(),
            ),
            title: Text('Mesa ${table.number}',
                style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
            actions: [
              if (!s.online)
                Padding(
                  padding: const EdgeInsets.only(right: MiseSpace.s5),
                  child: Center(child: Text('Sin conexión', style: MiseType.label.copyWith(color: MiseColors.durazno))),
                ),
              Center(child: StatusPill(status: table.status)),
              const SizedBox(width: MiseSpace.s7),
            ],
          ),
          body: Row(
            children: [
              Expanded(
                flex: 3,
                child: IgnorePointer(
                  ignoring: billing,
                  child: Opacity(
                    opacity: billing ? 0.45 : 1,
                    child: Column(
                      children: [
                        _CategoryBar(categories: cats, selected: _category, onSelect: (i) => setState(() => _category = i)),
                        Expanded(
                          child: cat == null
                              ? const Center(child: Text('Cargando menú…'))
                              : GridView.builder(
                                  padding: const EdgeInsets.all(MiseSpace.s6),
                                  gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                                    maxCrossAxisExtent: 240,
                                    mainAxisExtent: 132,
                                    crossAxisSpacing: MiseSpace.s4,
                                    mainAxisSpacing: MiseSpace.s4,
                                  ),
                                  itemCount: cat.items.length,
                                  itemBuilder: (_, i) => _MenuTile(
                                    item: cat.items[i],
                                    onTap: () => _guard(() => s.addItem(cat.items[i])),
                                  ),
                                ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const VerticalDivider(width: 1, color: MiseSemantic.borde),
              Expanded(
                flex: 2,
                child: ColoredBox(
                  color: MiseSemantic.superficie,
                  child: billing
                      ? _BillPanel(bill: s.bill!, busy: s.busy, blockedReason: null, onPay: _pay, onVoid: _voidBill)
                      : _OrderPanel(
                          order: order,
                          busy: s.busy,
                          onQty: (l, q) => _guard(() => s.setQuantity(l, q)),
                          onComment: _editComment,
                          onSend: _send,
                          onBill: _bill,
                          selectedDiner: s.currentDiner,
                          onSelectDiner: s.selectDiner,
                          onLineDiner: (l, d) => _guard(() => s.setLineDiner(l, d)),
                        ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _CategoryBar extends StatelessWidget {
  const _CategoryBar({required this.categories, required this.selected, required this.onSelect});
  final List<MenuCategory> categories;
  final int selected;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) => SizedBox(
        height: 72,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s6, vertical: MiseSpace.s4),
          itemCount: categories.length,
          separatorBuilder: (_, _) => const SizedBox(width: MiseSpace.s3),
          itemBuilder: (_, i) {
            final on = i == selected;
            return Semantics(
              selected: on,
              button: true,
              child: Material(
                color: on ? MiseSemantic.superficieOscura : Colors.transparent,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(MiseRadius.pill),
                  side: BorderSide(color: on ? MiseSemantic.superficieOscura : MiseSemantic.bordeControl),
                ),
                child: InkWell(
                  borderRadius: BorderRadius.circular(MiseRadius.pill),
                  onTap: () => onSelect(i),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s6),
                    child: Center(
                      child: Text(categories[i].name,
                          style: MiseType.bodyLarge.copyWith(
                              fontWeight: FontWeight.w600, color: on ? MiseSemantic.textoSobreOscuro : MiseSemantic.texto)),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      );
}

class _MenuTile extends StatelessWidget {
  const _MenuTile({required this.item, required this.onTap});
  final MenuItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: 'Agregar ${item.name}, ${money(item.priceCents)}',
        child: Material(
          color: MiseSemantic.superficie,
          shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(MiseRadius.md), side: const BorderSide(color: MiseSemantic.borde)),
          child: InkWell(
            borderRadius: BorderRadius.circular(MiseRadius.md),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(MiseSpace.s5),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(item.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: MiseType.bodyLarge.copyWith(fontWeight: FontWeight.w600)),
                  const Spacer(),
                  Text(money(item.priceCents), style: MiseType.figure),
                ],
              ),
            ),
          ),
        ),
      );
}

class _OrderPanel extends StatelessWidget {
  const _OrderPanel({
    required this.order,
    required this.busy,
    required this.onQty,
    required this.onComment,
    required this.onSend,
    required this.onBill,
    required this.selectedDiner,
    required this.onSelectDiner,
    required this.onLineDiner,
  });
  final Order order;
  final bool busy;
  final void Function(OrderLine, int) onQty;
  final void Function(OrderLine) onComment;
  final VoidCallback onSend;
  final VoidCallback onBill;
  final int? selectedDiner;
  final void Function(int?) onSelectDiner;
  final void Function(OrderLine, int?) onLineDiner;

  /// Cuántos comensales se ofrecen: los de la mesa, o más si ya hay platillos de un comensal mayor.
  int get dinerCount {
    var n = order.guests ?? 2;
    for (final l in order.lines) {
      final d = l.diner;
      if (d != null && d > n) n = d;
    }
    return n.clamp(1, 12);
  }

  @override
  Widget build(BuildContext context) {
    final hasDrafts = order.hasDrafts;
    final empty = order.lines.isEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(MiseSpace.s6, MiseSpace.s6, MiseSpace.s6, MiseSpace.s3),
          child: Text('Pedido', style: Theme.of(context).textTheme.titleLarge),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(MiseSpace.s6, 0, MiseSpace.s6, MiseSpace.s3),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Lo que agregues es para:', style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
              const SizedBox(height: MiseSpace.s2),
              Wrap(
                spacing: MiseSpace.s3,
                runSpacing: MiseSpace.s2,
                children: [
                  ChoiceChip(label: const Text('Compartido'), selected: selectedDiner == null, onSelected: (_) => onSelectDiner(null)),
                  for (var i = 1; i <= dinerCount; i++)
                    ChoiceChip(label: Text('Comensal $i'), selected: selectedDiner == i, onSelected: (_) => onSelectDiner(i)),
                ],
              ),
            ],
          ),
        ),
        Expanded(
          child: empty
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(MiseSpace.s7),
                    child: Text('Toca un platillo para agregarlo al pedido.',
                        textAlign: TextAlign.center, style: MiseType.body.copyWith(color: MiseSemantic.textoSuave)),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s6),
                  itemCount: order.lines.length,
                  separatorBuilder: (_, _) => const Divider(height: 1, color: MiseSemantic.borde),
                  itemBuilder: (_, i) => _LineRow(line: order.lines[i], onQty: onQty, onComment: onComment, dinerCount: dinerCount, onDiner: onLineDiner),
                ),
        ),
        const Divider(height: 1, color: MiseSemantic.borde),
        Padding(
          padding: const EdgeInsets.all(MiseSpace.s6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Subtotal', style: MiseType.bodyLarge),
                  Text(money(order.subtotalCents), style: MiseType.figureLarge),
                ],
              ),
              const SizedBox(height: MiseSpace.s5),
              FilledButton(onPressed: busy || !hasDrafts ? null : onSend, child: const Text('Enviar a cocina')),
              const SizedBox(height: MiseSpace.s3),
              OutlinedButton(
                onPressed: busy || empty || hasDrafts ? null : onBill,
                child: const Text('Pedir la cuenta'),
              ),
              if (hasDrafts && !empty)
                Padding(
                  padding: const EdgeInsets.only(top: MiseSpace.s3),
                  child: Text('Envía a cocina lo nuevo antes de pedir la cuenta.',
                      textAlign: TextAlign.center, style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _LineRow extends StatelessWidget {
  const _LineRow({required this.line, required this.onQty, required this.onComment, required this.dinerCount, required this.onDiner});
  final OrderLine line;
  final void Function(OrderLine, int) onQty;
  final void Function(OrderLine) onComment;
  final int dinerCount;
  final void Function(OrderLine, int?) onDiner;

  @override
  Widget build(BuildContext context) {
    final hasComment = (line.comment ?? '').isNotEmpty;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: MiseSpace.s4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (line.sent) SizedBox(width: 40, child: Text('${line.quantity}×', style: MiseType.figure)),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(line.name, style: MiseType.bodyLarge.copyWith(fontWeight: FontWeight.w600)),
                _DinerTag(line: line, count: dinerCount, onDiner: onDiner),
                if (line.sent) Text('En cocina', style: MiseType.caption.copyWith(color: MiseSemantic.estadoExito)),
                if (hasComment) Text(line.comment!, style: MiseType.body.copyWith(color: MiseSemantic.textoSuave, fontStyle: FontStyle.italic)),
                if (!line.sent) ...[
                  const SizedBox(height: MiseSpace.s3),
                  // − 2 +  en una sola fila
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    _RoundBtn(
                        icon: line.quantity == 1 ? Icons.delete_outline : Icons.remove,
                        label: line.quantity == 1 ? 'Quitar ${line.name}' : 'Una menos de ${line.name}',
                        onTap: () => onQty(line, line.quantity - 1)),
                    SizedBox(width: 48, child: Text('${line.quantity}', textAlign: TextAlign.center, style: MiseType.figure)),
                    _RoundBtn(icon: Icons.add, label: 'Una más de ${line.name}', onTap: () => onQty(line, line.quantity + 1)),
                  ]),
                  TextButton(
                    style: TextButton.styleFrom(padding: EdgeInsets.zero, alignment: Alignment.centerLeft),
                    onPressed: () => onComment(line),
                    child: Text(hasComment ? 'Editar comentario' : 'Agregar comentario'),
                  ),
                ],
              ],
            ),
          ),
          Text(money(line.totalCents), style: MiseType.figure),
        ],
      ),
    );
  }
}

/// A quién pertenece el platillo. Mientras no se envía a cocina se puede cambiar.
class _DinerTag extends StatelessWidget {
  const _DinerTag({required this.line, required this.count, required this.onDiner});
  final OrderLine line;
  final int count;
  final void Function(OrderLine, int?) onDiner;

  @override
  Widget build(BuildContext context) {
    final label = line.diner == null ? 'Compartido' : 'Comensal ${line.diner}';
    final text = Text(label, style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave));
    if (line.sent) return text;
    return PopupMenuButton<int>(
      tooltip: 'Cambiar de comensal',
      onSelected: (v) => onDiner(line, v == 0 ? null : v),
      itemBuilder: (_) => [
        const PopupMenuItem<int>(value: 0, child: Text('Compartido')),
        for (var i = 1; i <= count; i++) PopupMenuItem<int>(value: i, child: Text('Comensal $i')),
      ],
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: MiseSpace.s2),
        child: Row(mainAxisSize: MainAxisSize.min, children: [text, const Icon(Icons.arrow_drop_down, size: 18, color: MiseSemantic.textoSuave)]),
      ),
    );
  }
}

class _RoundBtn extends StatelessWidget {
  const _RoundBtn({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => IconButton.outlined(
        tooltip: label,
        onPressed: onTap,
        icon: Icon(icon),
        style: IconButton.styleFrom(side: const BorderSide(color: MiseSemantic.bordeControl)),
      );
}

class _CommentDialog extends StatefulWidget {
  const _CommentDialog({required this.line});
  final OrderLine line;

  @override
  State<_CommentDialog> createState() => _CommentDialogState();
}

class _CommentDialogState extends State<_CommentDialog> {
  late final TextEditingController _c = TextEditingController(text: widget.line.comment ?? '');
  // Cinco sugerencias que caben en una sola fila: con el teclado abierto no se corta una segunda fila.
  static const _quick = ['sin cebolla', 'sin picante', 'poco picante', 'sin hielo', 'para llevar'];

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _add(String t) {
    final cur = _c.text.trim();
    if (cur.contains(t)) return;
    _c.text = cur.isEmpty ? t : '$cur, $t';
    _c.selection = TextSelection.collapsed(offset: _c.text.length);
    setState(() {});
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
        // Con el teclado abierto en horizontal casi no queda alto: el contenido se desplaza y los botones siguen visibles.
        scrollable: true,
        insetPadding: const EdgeInsets.symmetric(horizontal: MiseSpace.s8, vertical: MiseSpace.s4),
        title: Text('Comentario para ${widget.line.name}'),
        content: SizedBox(
          width: 520,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextField(
                controller: _c,
                autofocus: true,
                maxLength: 140,
                maxLines: 2,
                scrollPadding: const EdgeInsets.only(bottom: MiseSpace.s8),
                decoration: const InputDecoration(hintText: 'Ej. sin cebolla'),
              ),
              const SizedBox(height: MiseSpace.s3),
              Wrap(
                spacing: MiseSpace.s2,
                runSpacing: MiseSpace.s2,
                children: [
                  for (final q in _quick)
                    ActionChip(
                      label: Text(q),
                      visualDensity: VisualDensity.compact,
                      labelPadding: const EdgeInsets.symmetric(horizontal: MiseSpace.s1),
                      onPressed: () => _add(q),
                    ),
                ],
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(context, _c.text.trim()), child: const Text('Guardar')),
        ],
      );
}

class _BillPanel extends StatelessWidget {
  const _BillPanel({required this.bill, required this.busy, required this.blockedReason, required this.onPay, required this.onVoid});
  final Bill bill;
  final bool busy;
  final String? blockedReason;
  final VoidCallback onPay;
  final VoidCallback onVoid;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(MiseSpace.s6, MiseSpace.s6, MiseSpace.s6, MiseSpace.s3),
            child: Text('Cuenta ${bill.number}', style: Theme.of(context).textTheme.titleLarge),
          ),
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s6),
              itemCount: bill.lines.length,
              separatorBuilder: (_, _) => const Divider(height: 1, color: MiseSemantic.borde),
              itemBuilder: (_, i) {
                final l = bill.lines[i];
                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: MiseSpace.s4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(width: 40, child: Text('${l.quantity}×', style: MiseType.figure)),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l.name, style: MiseType.bodyLarge),
                            if ((l.comment ?? '').isNotEmpty)
                              Text(l.comment!, style: MiseType.body.copyWith(color: MiseSemantic.textoSuave, fontStyle: FontStyle.italic)),
                          ],
                        ),
                      ),
                      Text(money(l.totalCents), style: MiseType.figure),
                    ],
                  ),
                );
              },
            ),
          ),
          const Divider(height: 1, color: MiseSemantic.borde),
          Padding(
            padding: const EdgeInsets.all(MiseSpace.s6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (bill.tipCents > 0) ...[
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('Consumo', style: MiseType.body),
                      Text(money(bill.totalCents), style: MiseType.figure),
                    ],
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('Propina', style: MiseType.body),
                      Text(money(bill.tipCents), style: MiseType.figure),
                    ],
                  ),
                  const SizedBox(height: MiseSpace.s3),
                ],
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Total', style: MiseType.bodyLarge),
                    Text(money(bill.grandTotalCents), style: MiseType.figureLarge.copyWith(fontSize: 40, height: 1.1)),
                  ],
                ),
                const SizedBox(height: MiseSpace.s5),
                FilledButton(
                  onPressed: busy ? null : onPay,
                  child: Text(busy ? 'Un momento…' : bill.locked ? 'Continuar el cobro' : 'Cobrar la cuenta'),
                ),
                if (blockedReason != null && bill.status != 'paying')
                  Padding(
                    padding: const EdgeInsets.only(top: MiseSpace.s3),
                    child: Text(blockedReason!,
                        textAlign: TextAlign.center, style: MiseType.body.copyWith(color: MiseSemantic.estadoAviso)),
                  ),
                const SizedBox(height: MiseSpace.s3),
                OutlinedButton(onPressed: busy || bill.locked || bill.status == 'paying' ? null : onVoid, child: const Text('Anular cuenta')),
              ],
            ),
          ),
        ],
      );
}
