import 'package:flutter/material.dart';

import 'screens/login_screen.dart';
import 'screens/tables_screen.dart';
import 'state.dart';
import 'theme.dart';

void main() => runApp(const MiseApp());

class MiseApp extends StatefulWidget {
  const MiseApp({super.key, this.state});
  final AppState? state;

  @override
  State<MiseApp> createState() => _MiseAppState();
}

class _MiseAppState extends State<MiseApp> {
  late final AppState state = widget.state ?? AppState();

  @override
  void dispose() {
    state.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Mise Comanda',
        debugShowCheckedModeBanner: false,
        theme: miseTheme(),
        home: ListenableBuilder(
          listenable: state,
          builder: (_, _) => state.loggedIn ? TablesScreen(state: state) : LoginScreen(state: state),
        ),
      );
}
