// GENERADO por packages/brand/scripts/build-tokens.mjs desde tokens.json. No editar a mano.
// ignore_for_file: constant_identifier_names
import 'dart:ui' show FontFeature;
import 'package:flutter/painting.dart';
import 'package:flutter/animation.dart' show Cubic, Curve;
import 'package:flutter/physics.dart' show SpringDescription;

/// Paleta de marca y derivados. Usa MiseSemantic en las pantallas; esto es la base.
abstract final class MiseColors {
  static const Color naranja = Color(0xFFE8580A);
  static const Color naranjaRayas = Color(0xFFDC5008);
  static const Color naranjaLogo = Color(0xFFE55203);
  static const Color naranjaMosaico = Color(0xFFF2722C);
  static const Color durazno = Color(0xFFFE9C60);
  static const Color duraznoClaro = Color(0xFFFEAA6E);
  static const Color crema = Color(0xFFFEF4E6);
  static const Color cremaLogo = Color(0xFFFEEEDC);
  static const Color cafeOscuro = Color(0xFF2C1A12);
  static const Color naranjaTexto = Color(0xFFBF4607);
  static const Color superficieAlta = Color(0xFFFFFAF2);
  static const Color cafeElevado = Color(0xFF3D2A20);
  static const Color cafeSuave = Color(0xFF6B4F40);
  static const Color bordeSuave = Color(0xFFE9D5BC);
  static const Color bordeFuerte = Color(0xFF9A7B5C);
  static const Color exito = Color(0xFF256B42);
  static const Color exitoFondo = Color(0xFFE4F2E9);
  static const Color aviso = Color(0xFF8A5A00);
  static const Color avisoFondo = Color(0xFFFBEBC8);
  static const Color error = Color(0xFFA8201A);
  static const Color errorFondo = Color(0xFFFBE1DE);
  static const Color info = Color(0xFF235E80);
  static const Color infoFondo = Color(0xFFDFEEF6);
}

/// Colores por significado.
abstract final class MiseSemantic {
  static const Color fondoApp = MiseColors.crema;
  static const Color superficie = MiseColors.superficieAlta;
  static const Color superficieMarco = MiseColors.cremaLogo;
  static const Color superficieOscura = MiseColors.cafeOscuro;
  static const Color superficieOscuraAlta = MiseColors.cafeElevado;
  static const Color texto = MiseColors.cafeOscuro;
  static const Color textoSuave = MiseColors.cafeSuave;
  static const Color textoSobreOscuro = MiseColors.crema;
  static const Color accion = MiseColors.naranja;
  static const Color accionPresionada = MiseColors.naranjaMosaico;
  static const Color textoSobreAccion = MiseColors.cafeOscuro;
  static const Color textoSobreAccionGrande = MiseColors.crema;
  static const Color enlace = MiseColors.naranjaTexto;
  static const Color acentoSuave = MiseColors.durazno;
  static const Color resaltado = MiseColors.duraznoClaro;
  static const Color mosaicoDecorativo = MiseColors.naranjaMosaico;
  static const Color borde = MiseColors.bordeSuave;
  static const Color bordeControl = MiseColors.bordeFuerte;
  static const Color foco = MiseColors.cafeOscuro;
  static const Color estadoExito = MiseColors.exito;
  static const Color estadoExitoFondo = MiseColors.exitoFondo;
  static const Color estadoAviso = MiseColors.aviso;
  static const Color estadoAvisoFondo = MiseColors.avisoFondo;
  static const Color estadoError = MiseColors.error;
  static const Color estadoErrorFondo = MiseColors.errorFondo;
  static const Color estadoInfo = MiseColors.info;
  static const Color estadoInfoFondo = MiseColors.infoFondo;
}

abstract final class MiseSpace {
  static const double s0 = 0;
  static const double s1 = 2;
  static const double s2 = 4;
  static const double s3 = 8;
  static const double s4 = 12;
  static const double s5 = 16;
  static const double s6 = 20;
  static const double s7 = 24;
  static const double s8 = 32;
  static const double s9 = 40;
  static const double s10 = 48;
  static const double s11 = 64;
  static const double s12 = 80;
}

abstract final class MiseRadius {
  static const double sm = 8;
  static const double md = 14;
  static const double lg = 22;
  static const double xl = 32;
  static const double pill = 999;
  /// Proporción radio/lado del mosaico del logo.
  static const double mosaicoRatio = 0.124;
  static const double marcoRatio = 0.115;
}

abstract final class MiseSize {
  static const double touchMin = 48;
  static const double controlAlto = 56;
  static const double icono = 24;
  static const double logoBarra = 40;
}

abstract final class MiseElevation {
  static const List<BoxShadow> sm = [
    BoxShadow(color: Color(0x1A2C1A12), offset: Offset(0, 1), blurRadius: 3, spreadRadius: 0),
  ];
  static const List<BoxShadow> md = [
    BoxShadow(color: Color(0x1F2C1A12), offset: Offset(0, 4), blurRadius: 12, spreadRadius: 0),
  ];
  static const List<BoxShadow> lg = [
    BoxShadow(color: Color(0x292C1A12), offset: Offset(0, 12), blurRadius: 32, spreadRadius: -4),
  ];
}

abstract final class MiseMotion {
  static const Duration instant = Duration(milliseconds: 100);
  static const Duration fast = Duration(milliseconds: 150);
  static const Duration base = Duration(milliseconds: 220);
  static const Duration slow = Duration(milliseconds: 350);
  static const Duration qrFormacion = Duration(milliseconds: 800);
  static const Duration qrConvergencia = Duration(milliseconds: 600);
  static const Duration marcoDibujo = Duration(milliseconds: 300);
  static const Duration palomita = Duration(milliseconds: 400);
  static const Duration pagoSostenido = Duration(milliseconds: 1800);
  static const Duration reducido = Duration(milliseconds: 120);
  static const Curve estandar = Cubic(0.16, 1, 0.3, 1);
  static const Curve entrada = Cubic(0, 0, 0.2, 1);
  static const Curve salida = Cubic(0.4, 0, 1, 1);
  static const SpringDescription spring = SpringDescription(mass: 1, stiffness: 180, damping: 18);
  static const Duration stagger = Duration(milliseconds: 12);
}

/// Familias tipográficas. null = aún sin definir (pendiente de Impeccable); Flutter usa la fuente por defecto.
abstract final class MiseFonts {
  static const String? display = 'Marcellus';
  static const String? text = 'Source Sans 3';
}

abstract final class MiseType {
  static const TextStyle caption = TextStyle(fontFamily: MiseFonts.text, fontSize: 12, height: 1.3333, fontWeight: FontWeight.w400);
  static const TextStyle label = TextStyle(fontFamily: MiseFonts.text, fontSize: 14, height: 1.4286, fontWeight: FontWeight.w500);
  static const TextStyle body = TextStyle(fontFamily: MiseFonts.text, fontSize: 16, height: 1.5, fontWeight: FontWeight.w400);
  static const TextStyle bodyLarge = TextStyle(fontFamily: MiseFonts.text, fontSize: 18, height: 1.4444, fontWeight: FontWeight.w400);
  static const TextStyle title = TextStyle(fontFamily: MiseFonts.display, fontSize: 22, height: 1.2727, fontWeight: FontWeight.w400);
  static const TextStyle headline = TextStyle(fontFamily: MiseFonts.display, fontSize: 28, height: 1.2143, fontWeight: FontWeight.w400);
  static const TextStyle display = TextStyle(fontFamily: MiseFonts.display, fontSize: 40, height: 1.15, fontWeight: FontWeight.w400);
  static const TextStyle figure = TextStyle(fontFamily: MiseFonts.text, fontSize: 18, height: 1.3333, fontWeight: FontWeight.w500, fontFeatures: [FontFeature.tabularFigures()]);
  static const TextStyle figureLarge = TextStyle(fontFamily: MiseFonts.text, fontSize: 32, height: 1.1875, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()]);
}
