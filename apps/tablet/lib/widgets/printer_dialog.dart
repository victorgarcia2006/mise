import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../printing.dart';
import '../state.dart';

/// Estado de la impresora térmica de ESTA tableta (transporte A, USB host): ver si Android la detecta,
/// elegir que esta tableta imprima y mandar el ticket de prueba.
class PrinterDialog extends StatefulWidget {
  const PrinterDialog({super.key, required this.state});
  final AppState state;

  @override
  State<PrinterDialog> createState() => _PrinterDialogState();
}

class _PrinterDialogState extends State<PrinterDialog> {
  List<UsbPrinterInfo>? _devices;
  String? _transport;
  String? _note;
  bool _busy = false;

  AppState get state => widget.state;

  @override
  void initState() {
    super.initState();
    _refresh();
    state.printer.addListener(_onPrinter);
  }

  @override
  void dispose() {
    state.printer.removeListener(_onPrinter);
    super.dispose();
  }

  void _onPrinter() => setState(() {});

  Future<void> _refresh() async {
    setState(() => _busy = true);
    try {
      final d = await state.printer.link.devices();
      final t = await state.api.printTransport();
      if (mounted) {
        setState(() {
          _devices = d;
          _transport = t;
          _note = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _note = 'No se pudo consultar: $e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggle(bool on) async {
    setState(() => _busy = true);
    try {
      await state.api.setPrintTransport(on ? 'usb_host' : 'preview');
      _transport = on ? 'usb_host' : 'preview';
      if (on) await state.printer.catchUp();
    } catch (e) {
      _note = '$e';
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _test() async {
    setState(() => _busy = true);
    try {
      await state.api.printTest();
      _note = 'Ticket de prueba enviado a la cola.';
    } catch (e) {
      _note = '$e';
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final devices = _devices;
    final printer = state.printer;
    final usb = UsbHostLink.available;
    final on = _transport == 'usb_host';
    return AlertDialog(
      title: const Text('Impresora'),
      content: SizedBox(
        width: 520,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (!usb)
            const Text('Esta versión (web) no puede imprimir por USB. Usa la tableta Android o el Print Agent de la laptop.')
          else if (devices == null)
            const Text('Buscando impresora…')
          else if (devices.isEmpty)
            const Text('Android no ve ninguna impresora USB. Conéctala con el cable OTG, enciéndela y toca «Buscar».')
          else
            for (final d in devices)
              Text('${d.name}${d.manufacturer.isEmpty ? '' : ' · ${d.manufacturer}'}  (${d.id})${d.hasPermission ? '' : ' · falta permiso: Android lo pedirá al imprimir'}'),
          const SizedBox(height: MiseSpace.s4),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Imprimir en esta tableta'),
            subtitle: const Text('Comandas y tickets finales salen por la impresora USB.'),
            value: on,
            onChanged: _busy || !usb ? null : _toggle,
          ),
          if (printer.lastMessage != null)
            Padding(
              padding: const EdgeInsets.only(top: MiseSpace.s2),
              child: Text(printer.lastMessage!, style: MiseType.body.copyWith(color: printer.lastFailed ? MiseSemantic.estadoError : null)),
            ),
          if (_note != null) Padding(padding: const EdgeInsets.only(top: MiseSpace.s2), child: Text(_note!)),
        ]),
      ),
      actions: [
        TextButton(onPressed: _busy || !usb ? null : _refresh, child: const Text('Buscar')),
        TextButton(onPressed: _busy || !usb || !on ? null : _test, child: const Text('Imprimir prueba')),
        FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Cerrar')),
      ],
    );
  }
}

Future<void> showPrinterDialog(BuildContext context, AppState state) => showDialog<void>(context: context, builder: (_) => PrinterDialog(state: state));
