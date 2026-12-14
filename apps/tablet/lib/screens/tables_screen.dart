import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../models.dart';
import '../state.dart';
import '../printing.dart';
import '../widgets/common.dart';
import '../widgets/printer_dialog.dart';
import 'order_screen.dart';

class TablesScreen extends StatelessWidget {
  const TablesScreen({super.key, required this.state});
  final AppState state;

  Future<void> _open(BuildContext context, TableInfo t) async {
    int? guests;
    if (t.status == 'free') {
      guests = await showDialog<int>(context: context, builder: (_) => _GuestsDialog(table: t));
      if (guests == null) return; // canceló
    }
    final ok = await state.enterTable(t, guests: guests);
    if (!context.mounted) return;
    if (!ok) {
      showMessage(context, state.takeError() ?? 'No se pudo abrir la mesa.');
      return;
    }
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => OrderScreen(state: state)));
    state.leaveTable();
    state.refreshTables();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          backgroundColor: MiseSemantic.superficieOscura,
          foregroundColor: MiseSemantic.textoSobreOscuro,
          toolbarHeight: 64,
          titleSpacing: MiseSpace.s7,
          title: Row(children: [
            const MiseLogo(),
            const SizedBox(width: MiseSpace.s4),
            Text('Mesas', style: Theme.of(context).textTheme.titleLarge?.copyWith(color: MiseSemantic.textoSobreOscuro)),
          ]),
          actions: [
            if (!state.online)
              Padding(
                padding: const EdgeInsets.only(right: MiseSpace.s5),
                child: Center(
                  child: Text('Sin conexión', style: MiseType.label.copyWith(color: MiseColors.durazno)),
                ),
              ),
            if (UsbHostLink.available)
              IconButton(
                tooltip: 'Impresora',
                onPressed: () => showPrinterDialog(context, state),
                icon: Icon(state.printer.lastFailed ? Icons.print_disabled_outlined : Icons.print_outlined),
              ),
            Center(child: Text(state.userName ?? '', style: MiseType.body.copyWith(color: MiseSemantic.textoSobreOscuro))),
            const SizedBox(width: MiseSpace.s3),
            TextButton(
              onPressed: state.logout,
              style: TextButton.styleFrom(foregroundColor: MiseColors.durazno),
              child: const Text('Salir'),
            ),
            const SizedBox(width: MiseSpace.s5),
          ],
        ),
        body: RefreshIndicator(
          onRefresh: state.refreshTables,
          child: state.tables.isEmpty
              ? ListView(children: [
                  const SizedBox(height: 120),
                  Center(child: Text(state.busy ? 'Cargando mesas…' : 'No hay mesas. Desliza hacia abajo para reintentar.')),
                ])
              : Column(
                  children: [
                    _Summary(tables: state.tables),
                    Expanded(
                      child: GridView.builder(
                        padding: const EdgeInsets.fromLTRB(MiseSpace.s7, MiseSpace.s6, MiseSpace.s7, MiseSpace.s7),
                        gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                          maxCrossAxisExtent: 320,
                          mainAxisExtent: 224,
                          crossAxisSpacing: MiseSpace.s5,
                          mainAxisSpacing: MiseSpace.s5,
                        ),
                        itemCount: state.tables.length,
                        itemBuilder: (_, i) => _TableCard(table: state.tables[i], onTap: () => _open(context, state.tables[i])),
                      ),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

/// Resumen del salón: cuántas mesas hay en cada estado.
class _Summary extends StatelessWidget {
  const _Summary({required this.tables});
  final List<TableInfo> tables;

  @override
  Widget build(BuildContext context) {
    int n(String st) => tables.where((t) => t.status == st).length;
    final items = [('Libres', n('free'), 'free'), ('Ocupadas', n('occupied'), 'occupied'), ('Cuenta pedida', n('billing'), 'billing'), ('Cobrando', n('paying'), 'paying')];
    return Padding(
      padding: const EdgeInsets.fromLTRB(MiseSpace.s7, MiseSpace.s6, MiseSpace.s7, 0),
      child: Row(children: [
        for (final (label, count, status) in items) ...[
          Text('$count', style: MiseType.figure),
          const SizedBox(width: MiseSpace.s3),
          StatusPill(status: status, label: label),
          const SizedBox(width: MiseSpace.s6),
        ],
      ]),
    );
  }
}

class _TableCard extends StatelessWidget {
  const _TableCard({required this.table, required this.onTap});
  final TableInfo table;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final free = table.status == 'free';
    return Semantics(
      button: true,
      label: 'Mesa ${table.number}, ${table.seats} lugares',
      child: Material(
        color: free ? MiseSemantic.superficie : MiseColors.cremaLogo,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          side: BorderSide(color: free ? MiseSemantic.borde : MiseSemantic.bordeControl),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(MiseRadius.lg),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(MiseSpace.s6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Mesa', style: MiseType.label.copyWith(color: MiseSemantic.textoSuave)),
                Text('${table.number}', style: MiseType.figureLarge.copyWith(fontSize: 64, height: 1.05)),
                const Spacer(),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    StatusPill(status: table.status),
                    Text('${table.seats} lugares', style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _GuestsDialog extends StatelessWidget {
  const _GuestsDialog({required this.table});
  final TableInfo table;

  @override
  Widget build(BuildContext context) => AlertDialog(
        title: Text('Mesa ${table.number}: ¿cuántas personas?'),
        content: Wrap(
          spacing: MiseSpace.s4,
          runSpacing: MiseSpace.s4,
          children: [
            for (var n = 1; n <= 8; n++)
              SizedBox(
                width: 64,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(padding: EdgeInsets.zero),
                  onPressed: () => Navigator.pop(context, n),
                  child: Text('$n', style: MiseType.figure),
                ),
              ),
          ],
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar'))],
      );
}
