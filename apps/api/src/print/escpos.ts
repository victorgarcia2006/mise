import qrcode from 'qrcode-generator';

/**
 * Generador ESC/POS para impresoras térmicas de 58 mm (384 puntos, 32 caracteres por línea).
 * Solo usa comandos que casi todas las genéricas entienden: ESC @, ESC t, ESC a, ESC E, GS !, ESC d y GS v 0.
 * Sin corte (la WW-POS58U probablemente no lo tiene): se avanza papel para poder arrancar el ticket.
 * Sin comando de QR nativo: el QR va como imagen.
 */

export const PAPER_DOTS = 384;
export const PAPER_COLS = 32;
/** Puntos por módulo mínimos para que un QR impreso en papel térmico se lea con un teléfono. */
export const MIN_QR_SCALE = 3;

export type CodePage = 'PC858' | 'PC850' | 'ASCII';
export type Align = 'left' | 'center' | 'right';

/** Número de ESC t n en el estándar Epson. */
export const CODE_PAGE_NUMBER: Record<Exclude<CodePage, 'ASCII'>, number> = { PC850: 2, PC858: 19 };

// Mitad alta de CP850/CP858 para lo que necesita el español (y unos símbolos comunes).
const HIGH: Record<string, number> = {
  'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d,
  'Ä': 0x8e, 'É': 0x90, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'Ö': 0x99, 'Ü': 0x9a, '£': 0x9c,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, '°': 0xf8, '·': 0xfa, '±': 0xf1, '×': 0x9e,
};
// En CP858 el byte 0xD5 es el euro; en CP850 es la i sin punto.
const EURO_858 = 0xd5;

/** Quita acentos (NFD) y convierte lo que no tiene equivalente: "Ñ" → "N", "¿" → "?", etc. */
export function toAscii(s: string): string {
  return s
    .replace(/¿/g, '?')
    .replace(/¡/g, '!')
    .replace(/[«»“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/·/g, '-')
    .replace(/€/g, 'EUR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '?');
}

/** Texto → bytes de la página de códigos. Lo que no existe en ella se degrada a ASCII, nunca sale basura. */
export function encodeText(s: string, page: CodePage): Buffer {
  const out: number[] = [];
  for (const ch of s.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x20 && code <= 0x7e) out.push(code);
    else if (page !== 'ASCII' && ch === '€' && page === 'PC858') out.push(EURO_858);
    else if (page !== 'ASCII' && HIGH[ch] !== undefined) out.push(HIGH[ch]);
    else for (const c of toAscii(ch)) out.push(c.charCodeAt(0));
  }
  return Buffer.from(out);
}

// ---------------------------------------------------------------------------------------- imágenes de 1 bit

/** Imagen de 1 bit, empaquetada MSB primero, cada fila redondeada a bytes. 1 = punto negro. */
export interface Bitmap {
  width: number;
  height: number;
  data: Uint8Array;
}

export const rowBytes = (width: number) => Math.ceil(width / 8);

export function bitmapFrom(width: number, height: number, black: (x: number, y: number) => boolean): Bitmap {
  const rb = rowBytes(width);
  const data = new Uint8Array(rb * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (black(x, y)) data[y * rb + (x >> 3)] |= 0x80 >> (x & 7);
  return { width, height, data };
}

export const pixel = (b: Bitmap, x: number, y: number): boolean => (b.data[y * rowBytes(b.width) + (x >> 3)] & (0x80 >> (x & 7))) !== 0;

/** Centra la imagen en un lienzo blanco del ancho del papel: no dependemos de que la impresora centre rásters. */
export function centerOnPaper(b: Bitmap, width = PAPER_DOTS): Bitmap {
  if (b.width > width) throw new Error(`La imagen (${b.width} px) no cabe en ${width} puntos.`);
  const left = Math.floor((width - b.width) / 2);
  return bitmapFrom(width, b.height, (x, y) => x >= left && x < left + b.width && pixel(b, x - left, y));
}

/** El QR del cobro como imagen: módulos cuadrados enteros, zona de silencio de 4, centrado en 384 puntos. */
export function qrBitmap(data: string, opts: { ecc?: 'L' | 'M' | 'Q' | 'H'; quiet?: number; maxWidth?: number } = {}): { bitmap: Bitmap; modules: number; scale: number } {
  const qr = qrcode(0, opts.ecc ?? 'L');
  qr.addData(data, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const maxWidth = opts.maxWidth ?? PAPER_DOTS;
  // Con menos de 3 puntos por módulo las cámaras no leen el papel térmico. Si no cabe con la zona de silencio completa
  // (4 módulos), se prueba con 2; si aun así no cabe, es mejor fallar que imprimir un QR ilegible.
  let quiet = opts.quiet ?? 4;
  let scale = Math.floor(maxWidth / (n + 2 * quiet));
  if (scale < MIN_QR_SCALE && quiet > 2) {
    quiet = 2;
    scale = Math.floor(maxWidth / (n + 2 * quiet));
  }
  if (scale < MIN_QR_SCALE) throw new Error(`El QR tiene ${n} módulos y no cabe en ${maxWidth} puntos con módulos legibles (mínimo ${MIN_QR_SCALE} puntos).`);
  const side = (n + 2 * quiet) * scale;
  const img = bitmapFrom(side, side, (x, y) => {
    const c = Math.floor(x / scale) - quiet;
    const r = Math.floor(y / scale) - quiet;
    return c >= 0 && r >= 0 && c < n && r < n && qr.isDark(r, c);
  });
  return { bitmap: centerOnPaper(img), modules: n, scale };
}

// ---------------------------------------------------------------------------------------- comandos

export interface PreviewLine {
  text: string;
  align: Align;
  bold?: boolean;
  size?: 1 | 2;
}

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export class EscPos {
  private chunks: Buffer[] = [];
  private _align: Align = 'left';
  private _bold = false;
  private _size: 1 | 2 = 1;
  readonly preview: PreviewLine[] = [];
  readonly cols: number;

  constructor(readonly page: CodePage = 'PC858', cols = PAPER_COLS) {
    this.cols = cols;
    this.raw(ESC, 0x40); // ESC @: reinicia
    if (page !== 'ASCII') this.raw(ESC, 0x74, CODE_PAGE_NUMBER[page]); // ESC t n: página de códigos
  }

  raw(...bytes: number[]) {
    this.chunks.push(Buffer.from(bytes));
    return this;
  }

  align(a: Align) {
    this._align = a;
    return this.raw(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2);
  }

  bold(on: boolean) {
    this._bold = on;
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  /** 1 = normal, 2 = doble ancho y alto (16 columnas). `tall` solo duplica el alto (32 columnas). */
  size(s: 1 | 2, tall = false) {
    this._size = tall ? 1 : s;
    // GS ! n: bits 4–6 = ancho-1, bits 0–2 = alto-1
    return this.raw(GS, 0x21, tall ? 0x01 : s === 2 ? 0x11 : 0x00);
  }

  /** Una línea de texto (ya ajustada al ancho) y salto. */
  line(s = '') {
    this.chunks.push(encodeText(s, this.page), Buffer.from([LF]));
    this.preview.push({ text: s, align: this._align, ...(this._bold && { bold: true }), ...(this._size === 2 && { size: 2 as const }) });
    return this;
  }

  /** Ajusta al ancho de la línea (en columnas reales: el doble ancho usa la mitad). */
  wrap(s: string, width = this.cols / (this._size === 2 ? 2 : 1)): string[] {
    const out: string[] = [];
    for (const para of s.split('\n')) {
      let cur = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        let w = word;
        while (w.length > width) {
          if (cur) { out.push(cur); cur = ''; }
          out.push(w.slice(0, width));
          w = w.slice(width);
        }
        if (!cur) cur = w;
        else if (cur.length + 1 + w.length <= width) cur += ` ${w}`;
        else { out.push(cur); cur = w; }
      }
      out.push(cur);
    }
    return out;
  }

  text(s: string) {
    for (const l of this.wrap(s)) this.line(l);
    return this;
  }

  /** "izquierda ......... derecha": la izquierda se ajusta y la derecha queda en la última línea. */
  row(left: string, right: string, indent = '') {
    const width = this.cols / (this._size === 2 ? 2 : 1);
    const lines = this.wrap(`${left}`, Math.max(8, width - right.length - 1 - indent.length));
    lines.forEach((l, i) => {
      const last = i === lines.length - 1;
      const pad = last ? width - indent.length - l.length - right.length : 0;
      this.line(`${indent}${l}${last ? ' '.repeat(Math.max(1, pad)) + right : ''}`);
    });
    return this;
  }

  rule(ch = '-') {
    return this.line(ch.repeat(this.cols / (this._size === 2 ? 2 : 1)));
  }

  /** Avanza papel (ESC d n). Sustituye al corte. */
  feed(lines: number) {
    return this.raw(ESC, 0x64, Math.min(255, Math.max(0, lines)));
  }

  /** Imagen de 1 bit con GS v 0, en bandas para no ahogar el búfer de impresoras baratas. */
  image(b: Bitmap, label = '[imagen]', band = 96) {
    const rb = rowBytes(b.width);
    for (let y0 = 0; y0 < b.height; y0 += band) {
      const h = Math.min(band, b.height - y0);
      this.chunks.push(Buffer.from([GS, 0x76, 0x30, 0x00, rb & 0xff, rb >> 8, h & 0xff, h >> 8]), Buffer.from(b.data.subarray(y0 * rb, (y0 + h) * rb)));
    }
    this.preview.push({ text: label, align: this._align });
    return this;
  }

  bytes(): Buffer {
    return Buffer.concat(this.chunks);
  }
}
