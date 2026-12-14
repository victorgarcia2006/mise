import qrcode from 'qrcode-generator';
import { EscPos, PAPER_COLS, PAPER_DOTS, bitmapFrom, centerOnPaper, encodeText, pixel, qrBitmap, toAscii } from '../src/print/escpos';
import { LOGO_HEIGHT, LOGO_WIDTH, logoBitmap } from '../src/print/logo';
import { billTicket, kitchenTicket, testTicket } from '../src/print/tickets';

const O = { page: 'PC858' as const, restaurant: 'Mise Demo' };
const hex = (b: Buffer) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');

/** Recorre los bytes saltando el contenido de las imágenes (GS v 0), que puede contener cualquier valor. */
function walk(buf: Buffer) {
  const cmds: { at: number; seq: number[] }[] = [];
  const images: { w: number; h: number; at: number }[] = [];
  let i = 0;
  while (i < buf.length) {
    if (buf[i] === 0x1d && buf[i + 1] === 0x76 && buf[i + 2] === 0x30) {
      const w = (buf[i + 4] + (buf[i + 5] << 8)) * 8;
      const h = buf[i + 6] + (buf[i + 7] << 8);
      images.push({ w, h, at: i });
      i += 8 + (w / 8) * h;
    } else if (buf[i] === 0x1b || buf[i] === 0x1d) {
      cmds.push({ at: i, seq: [...buf.subarray(i, i + 3)] });
      i += buf[i] === 0x1b && buf[i + 1] === 0x40 ? 2 : 3;
    } else i++;
  }
  return { cmds, images };
}

describe('ESC/POS: texto y acentos', () => {
  it('abre con ESC @ y elige la página de códigos (PC858 = 19, PC850 = 2)', () => {
    expect(hex(new EscPos('PC858').bytes())).toBe('1b 40 1b 74 13');
    expect(hex(new EscPos('PC850').bytes())).toBe('1b 40 1b 74 02');
    expect(hex(new EscPos('ASCII').bytes())).toBe('1b 40');
  });

  it('PC858/PC850 codifica ñ, acentos y signos de apertura con los bytes de CP850', () => {
    expect(hex(encodeText('ñÑ¿¡', 'PC858'))).toBe('a4 a5 a8 ad');
    expect(hex(encodeText('áéíóú', 'PC850'))).toBe('a0 82 a1 a2 a3');
    expect(hex(encodeText('ÁÉÍÓÚ', 'PC850'))).toBe('b5 90 d6 e0 e9');
    expect(hex(encodeText('ü', 'PC858'))).toBe('81');
  });

  it('el euro existe en PC858 pero no en PC850 (ahí se degrada a "EUR")', () => {
    expect(hex(encodeText('€', 'PC858'))).toBe('d5');
    expect(encodeText('€', 'PC850').toString('latin1')).toBe('EUR');
  });

  it('en modo ASCII se quitan los acentos solos y lo que no existe sale como "?", nunca como basura', () => {
    expect(encodeText('Año Nuevo, ¿qué tal? ¡Hola! Pingüino', 'ASCII').toString('latin1')).toBe('Ano Nuevo, ?que tal? !Hola! Pinguino');
    expect(encodeText('日本', 'PC858').toString('latin1')).toBe('??');
    expect(toAscii('Crème brûlée – “ok”…')).toBe('Creme brulee - "ok"...');
    for (const b of encodeText('Ñandú ✓ 😀', 'ASCII')) expect(b).toBeLessThan(0x80);
  });

  it('descompone o compone igual: "n" + tilde combinante da la misma ñ', () => {
    expect(hex(encodeText('ñ', 'PC858'))).toBe('a4');
  });
});

describe('ESC/POS: maquetación a 32 columnas', () => {
  it('wrap no pasa del ancho y parte palabras largas', () => {
    const p = new EscPos('PC858');
    for (const l of p.wrap('Enchiladas mineras con pollo deshebrado y crema fresca ' + 'x'.repeat(40))) expect(l.length).toBeLessThanOrEqual(PAPER_COLS);
    p.size(2);
    for (const l of p.wrap('Tacos al pastor con piña y cebolla')) expect(l.length).toBeLessThanOrEqual(PAPER_COLS / 2);
  });

  it('row deja el precio pegado a la derecha en exactamente 32 columnas', () => {
    const p = new EscPos('PC858');
    p.row('2x Taco al pastor', '$18.00');
    p.row('1x Enchiladas mineras con pollo deshebrado', '$18.00');
    for (const l of p.preview) expect(l.text.length).toBeLessThanOrEqual(PAPER_COLS);
    expect(p.preview[0].text.length).toBe(PAPER_COLS);
    expect(p.preview[0].text.endsWith('$18.00')).toBe(true);
    expect(p.preview.at(-1)!.text.endsWith('$18.00')).toBe(true);
  });
});

describe('ESC/POS: imágenes de 1 bit', () => {
  it('GS v 0 lleva el ancho en bytes y el alto, y los datos completos', () => {
    const b = bitmapFrom(384, 10, (x, y) => x === y);
    const out = new EscPos('ASCII').image(b).bytes();
    const hdr = out.subarray(2, 10);
    expect(hex(hdr)).toBe('1d 76 30 00 30 00 0a 00'); // 384/8 = 48 = 0x30; alto 10
    expect(out.length).toBe(2 + 8 + 48 * 10);
    expect(out[10] & 0x80).toBe(0x80); // (0,0) negro: MSB primero
    expect(out[10 + 48 + 0] & 0x40).toBe(0x40); // (1,1)
  });

  it('una imagen alta se manda en bandas que suman toda la altura', () => {
    const out = new EscPos('ASCII').image(bitmapFrom(384, 250, () => true), 'x', 96).bytes();
    const { images } = walk(out.subarray(2));
    expect(images.map((i) => i.h)).toEqual([96, 96, 58]);
    expect(images.every((i) => i.w === 384)).toBe(true);
  });

  it('centerOnPaper pone la imagen en el centro de 384 puntos y rechaza las que no caben', () => {
    const c = centerOnPaper(bitmapFrom(100, 4, () => true));
    expect(c.width).toBe(PAPER_DOTS);
    expect(pixel(c, 141, 0)).toBe(false);
    expect(pixel(c, 142, 0)).toBe(true);
    expect(pixel(c, 241, 0)).toBe(true);
    expect(pixel(c, 242, 0)).toBe(false);
    expect(() => centerOnPaper(bitmapFrom(400, 1, () => true))).toThrow(/no cabe/);
  });

  it('el QR cabe en 384 puntos, con módulos enteros y zona de silencio, y coincide módulo por módulo', () => {
    const data = 'MISE|000123|' + 'A1B2C3D4E5F6'.repeat(14);
    const { bitmap, modules, scale } = qrBitmap(data);
    expect(bitmap.width).toBe(PAPER_DOTS);
    expect(scale).toBeGreaterThanOrEqual(3); // con menos de 3 puntos por módulo las cámaras no lo leen en papel térmico
    const side = (modules + 8) * scale;
    const left = Math.floor((PAPER_DOTS - side) / 2);
    expect(bitmap.height).toBe(side);
    const ref = qrcode(0, 'L');
    ref.addData(data, 'Byte');
    ref.make();
    for (let r = 0; r < modules; r++)
      for (let c = 0; c < modules; c++) {
        const x = left + (c + 4) * scale + (scale >> 1);
        const y = (r + 4) * scale + (scale >> 1);
        expect(pixel(bitmap, x, y)).toBe(ref.isDark(r, c));
      }
    for (let y = 0; y < 4 * scale; y++) for (let x = 0; x < PAPER_DOTS; x++) expect(pixel(bitmap, x, y)).toBe(false); // silencio arriba
  });

  it('un QR demasiado grande para módulos legibles falla en vez de imprimir algo ilegible', () => {
    expect(() => qrBitmap('x'.repeat(2000))).toThrow();
  });

  it('el logo de 1 bit mide 192 puntos y no está vacío ni lleno', () => {
    const l = logoBitmap();
    expect([l.width, l.height]).toEqual([LOGO_WIDTH, LOGO_HEIGHT]);
    let black = 0;
    for (let y = 0; y < l.height; y++) for (let x = 0; x < l.width; x++) if (pixel(l, x, y)) black++;
    const ratio = black / (l.width * l.height);
    expect(ratio).toBeGreaterThan(0.2);
    expect(ratio).toBeLessThan(0.7);
  });
});

describe('tickets', () => {
  const kitchen = () =>
    kitchenTicket(
      { number: 7, tableNumber: 3, createdAt: '2026-12-14T02:00:00Z', lines: [{ quantity: 2, name: 'Taco al pastor', comment: 'sin cebolla, poco picante, extra limón' }, { quantity: 1, name: 'Enchiladas mineras con pollo' }] },
      O,
    );
  const bill = (extra = {}) =>
    billTicket(
      { number: 12, tableNumber: 3, createdAt: '2026-12-14T02:00:00Z', totalCents: 2300, lines: [{ quantity: 2, name: 'Taco al pastor', unitPriceCents: 900, totalCents: 1800, comment: 'sin cebolla' }, { quantity: 1, name: 'Agua de jamaica', unitPriceCents: 500, totalCents: 500 }] },
      extra,
      O,
    );

  it('ninguno usa corte (GS V, ESC i, ESC m): terminan avanzando papel con ESC d', () => {
    for (const t of [kitchen(), bill(), bill({ qr: { qrString: 'MISE-QR-123' } }), bill({ paid: { paidAt: '2026-12-14T02:10:00Z', transactionId: 'tx1' } }), testTicket('MISE-QR', O)]) {
      const { cmds } = walk(t.bytes);
      expect(cmds.some((c) => (c.seq[0] === 0x1d && c.seq[1] === 0x56) || (c.seq[0] === 0x1b && (c.seq[1] === 0x69 || c.seq[1] === 0x6d)))).toBe(false);
      const last = t.bytes.subarray(-3);
      expect([last[0], last[1]]).toEqual([0x1b, 0x64]);
      expect(last[2]).toBeGreaterThanOrEqual(4);
    }
  });

  it('el QR va como imagen: ninguno usa el comando nativo GS ( k', () => {
    const t = bill({ qr: { qrString: 'MISE-QR-123' } });
    const { cmds, images } = walk(t.bytes);
    expect(cmds.some((c) => c.seq[0] === 0x1d && c.seq[1] === 0x28)).toBe(false);
    expect(images.length).toBeGreaterThanOrEqual(2); // logo + QR
    expect(images.every((i) => i.w === 384)).toBe(true);
  });

  it('la comanda no lleva imágenes y deja el comentario debajo del platillo', () => {
    const t = kitchen();
    expect(walk(t.bytes).images).toHaveLength(0);
    const texts = t.preview.map((l) => l.text);
    const i = texts.findIndex((x) => x.includes('2x Taco al pastor'));
    expect(texts[i + 1]).toMatch(/^\s+>> sin cebolla/);
    expect(texts.join('\n')).toContain('limón');
    for (const l of t.preview) expect(l.text.length).toBeLessThanOrEqual(l.size === 2 ? PAPER_COLS / 2 : PAPER_COLS);
  });

  it('la cuenta suma lo mismo que su total y pone PAGADO solo si ya se pagó', () => {
    const open = bill({ qr: { qrString: 'MISE-QR-123', expiresAt: '2026-12-14T02:10:00Z' } });
    const paid = bill({ paid: { paidAt: '2026-12-14T02:10:00Z', transactionId: 'tx1' } });
    const txt = (b: { preview: { text: string }[] }) => b.preview.map((l) => l.text).join('\n');
    expect(txt(open)).toContain('$23.00');
    expect(txt(open)).toContain('Paga con CoDi');
    expect(txt(open)).not.toContain('PAGADO');
    expect(txt(paid)).toContain('PAGADO');
    expect(txt(paid)).not.toContain('Paga con CoDi');
    const imgs = walk(paid.bytes).images; // solo el logo (en bandas): suman su altura y no hay un segundo QR
    expect(imgs.reduce((n, i) => n + i.h, 0)).toBe(LOGO_HEIGHT);
  });

  it('con página ASCII ningún byte de texto pasa de 0x7F', () => {
    const t = kitchenTicket({ number: 1, tableNumber: 1, createdAt: new Date(), lines: [{ quantity: 1, name: 'Piña colada ñoña', comment: 'sin azúcar' }] }, { ...O, page: 'ASCII' });
    for (const b of t.bytes) expect(b).toBeLessThan(0x80);
  });
});
