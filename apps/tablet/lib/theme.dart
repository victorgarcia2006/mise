import 'package:flutter/material.dart';
import 'package:mise_brand/mise_tokens.dart';

ThemeData miseTheme() {
  const scheme = ColorScheme.light(
    primary: MiseSemantic.accion,
    onPrimary: MiseSemantic.textoSobreAccion,
    secondary: MiseColors.cafeOscuro,
    onSecondary: MiseColors.crema,
    surface: MiseSemantic.superficie,
    onSurface: MiseSemantic.texto,
    error: MiseSemantic.estadoError,
    onError: MiseColors.crema,
    outline: MiseSemantic.bordeControl,
    outlineVariant: MiseSemantic.borde,
  );

  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(MiseRadius.md));
  const minSize = Size(MiseSize.touchMin, MiseSize.controlAlto);

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: MiseSemantic.fondoApp,
    fontFamily: MiseFonts.text,
    textTheme: const TextTheme(
      bodySmall: MiseType.caption,
      labelLarge: MiseType.label,
      bodyMedium: MiseType.body,
      bodyLarge: MiseType.bodyLarge,
      titleLarge: MiseType.title,
      headlineMedium: MiseType.headline,
      displaySmall: MiseType.display,
    ).apply(bodyColor: MiseSemantic.texto, displayColor: MiseSemantic.texto),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: minSize,
        shape: shape,
        textStyle: MiseType.bodyLarge.copyWith(fontWeight: FontWeight.w600),
        padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s7),
      ).copyWith(
        backgroundColor: WidgetStateProperty.resolveWith((s) {
          if (s.contains(WidgetState.disabled)) return MiseSemantic.borde;
          if (s.contains(WidgetState.pressed)) return MiseSemantic.accionPresionada;
          return MiseSemantic.accion;
        }),
        foregroundColor: WidgetStateProperty.resolveWith(
            (s) => s.contains(WidgetState.disabled) ? MiseSemantic.textoSuave : MiseSemantic.textoSobreAccion),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: minSize,
        shape: shape,
        foregroundColor: MiseSemantic.texto,
        side: const BorderSide(color: MiseSemantic.bordeControl),
        textStyle: MiseType.bodyLarge.copyWith(fontWeight: FontWeight.w600),
        padding: const EdgeInsets.symmetric(horizontal: MiseSpace.s7),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        minimumSize: const Size(MiseSize.touchMin, MiseSize.touchMin),
        foregroundColor: MiseSemantic.enlace,
        textStyle: MiseType.label.copyWith(fontSize: 16),
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(minimumSize: const Size(MiseSize.touchMin, MiseSize.touchMin)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: MiseSemantic.superficie,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(MiseRadius.sm),
        borderSide: const BorderSide(color: MiseSemantic.bordeControl),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(MiseRadius.sm),
        borderSide: const BorderSide(color: MiseSemantic.foco, width: 2),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: MiseSemantic.superficie,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MiseRadius.lg)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: MiseSemantic.superficieOscura,
      contentTextStyle: MiseType.body.copyWith(color: MiseSemantic.textoSobreOscuro),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(MiseRadius.md)),
    ),
    focusColor: MiseSemantic.foco,
  );
}
