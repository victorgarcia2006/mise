import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

import '../api.dart';
import '../state.dart';
import '../widgets/common.dart';

class LoginScreen extends StatelessWidget {
  const LoginScreen({super.key, required this.state});
  final AppState state;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Padding(
            padding: const EdgeInsets.all(MiseSpace.s8),
            child: ListenableBuilder(
              listenable: state,
              builder: (context, _) => Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Center(child: MiseLogo(size: 120)),
                  const SizedBox(height: MiseSpace.s7),
                  Text('Mise Comanda', textAlign: TextAlign.center, style: Theme.of(context).textTheme.displaySmall),
                  const SizedBox(height: MiseSpace.s3),
                  Text('Toma de pedidos y cobro con CoDi',
                      textAlign: TextAlign.center,
                      style: MiseType.bodyLarge.copyWith(color: MiseSemantic.textoSuave)),
                  const SizedBox(height: MiseSpace.s9),
                  FilledButton(
                    onPressed: state.busy
                        ? null
                        : () async {
                            final ok = await state.loginDemo();
                            if (!ok && context.mounted) showMessage(context, state.takeError() ?? 'No se pudo entrar.');
                          },
                    child: Text(state.busy ? 'Entrando…' : 'Entrar como mesero demo'),
                  ),
                  const SizedBox(height: MiseSpace.s5),
                  Text('Servidor: $apiUrl',
                      textAlign: TextAlign.center, style: MiseType.caption.copyWith(color: MiseSemantic.textoSuave)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
