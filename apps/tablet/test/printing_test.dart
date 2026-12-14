import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:mise_comanda/models.dart';
import 'package:mise_comanda/printing.dart';

class FakeLink implements PrinterLink {
  FakeLink({this.connected = true, this.error});
  bool connected;
  PrintException? error;
  final sent = <Uint8List>[];

  @override
  Future<List<UsbPrinterInfo>> devices() async =>
      connected ? [UsbPrinterInfo({'vendorId': 0x0416, 'productId': 0x5011, 'productName': 'POS-58', 'hasPermission': true})] : [];

  @override
  Future<int> send(Uint8List bytes) async {
    if (error != null) throw error!;
    sent.add(bytes);
    return bytes.length;
  }
}

Json job(String id, {String status = 'queued', String kind = 'kitchen_ticket', List<int> bytes = const [0x1b, 0x40, 0x41]}) =>
    {'id': id, 'kind': kind, 'status': status, 'escposBase64': base64Encode(bytes)};

void main() {
  late FakeLink link;
  late List<(String, String, String?)> acks;
  var transport = 'usb_host';
  var queued = <Json>[];

  PrintCoordinator make() => PrintCoordinator(
        link: link,
        transport: () async => transport,
        ack: (id, status, error) async => acks.add((id, status, error)),
        fetchQueued: () async => queued,
      );

  setUp(() {
    link = FakeLink();
    acks = [];
    transport = 'usb_host';
    queued = [];
  });

  Future<void> settle(PrintCoordinator c) => Future<void>.delayed(const Duration(milliseconds: 20));

  test('con transporte usb_host manda los bytes exactos y confirma "sent"', () async {
    final c = make()..onJob(job('a', bytes: [0x1b, 0x40, 0x1d, 0x76, 0x30, 0xff]));
    await settle(c);
    expect(link.sent.single, [0x1b, 0x40, 0x1d, 0x76, 0x30, 0xff]);
    expect(acks, [('a', 'sent', null)]);
    expect(c.lastFailed, false);
    expect(c.lastMessage, contains('comanda'));
  });

  test('si el servidor no usa usb_host (preview o agent) no imprime ni confirma', () async {
    for (final t in ['preview', 'agent']) {
      transport = t;
      final c = make()..onJob(job('x$t'));
      await settle(c);
    }
    expect(link.sent, isEmpty);
    expect(acks, isEmpty);
  });

  test('sin impresora conectada no confirma nada: otra tableta podría tenerla', () async {
    link.connected = false;
    final c = make()..onJob(job('a'));
    await settle(c);
    expect(link.sent, isEmpty);
    expect(acks, isEmpty);
    // y cuando la conectan, el mismo trabajo sí sale
    link.connected = true;
    c.onJob(job('a'));
    await settle(c);
    expect(acks, [('a', 'sent', null)]);
  });

  test('un fallo de USB se reporta como failed con el motivo y se muestra', () async {
    link.error = PrintException('IO_ERROR', 'La impresora dejó de responder. Revisa papel, tapa y cable.');
    final c = make()..onJob(job('a'));
    await settle(c);
    expect(acks, [('a', 'failed', 'La impresora dejó de responder. Revisa papel, tapa y cable.')]);
    expect(c.lastFailed, true);
  });

  test('un trabajo reenviado no se imprime dos veces; uno que ya no está en cola se ignora', () async {
    final c = make()..onJob(job('a'))..onJob(job('a'))..onJob(job('b', status: 'printed'));
    await settle(c);
    expect(link.sent, hasLength(1));
    expect(acks, hasLength(1));
  });

  test('imprime en orden de llegada, uno a la vez', () async {
    final c = make()..onJob(job('1', bytes: [1]))..onJob(job('2', bytes: [2]))..onJob(job('3', bytes: [3]));
    await settle(c);
    expect(link.sent.map((b) => b.single), [1, 2, 3]);
    expect(acks.map((a) => a.$1), ['1', '2', '3']);
  });

  test('al conectar recoge lo que quedó en cola', () async {
    queued = [job('q1'), job('q2', kind: 'receipt')];
    final c = make();
    await c.catchUp();
    await settle(c);
    expect(acks.map((a) => a.$1), ['q1', 'q2']);
  });

  test('un trabajo sin bytes o sin id se descarta sin romper la cadena', () async {
    final c = make()..onJob({'status': 'queued'})..onJob({'id': 'z', 'status': 'queued'})..onJob(job('ok'));
    await settle(c);
    expect(acks.single.$1, 'ok');
  });
}
