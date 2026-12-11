/**
 * Generates the synthetic demo manual for the fictional "DW-450" dishwasher
 * (no real brand). Output is committed: prisma/demo/dw-450-manual.pdf.
 * Run with `npm run demo:manual -w services/energy-prices`.
 */
import { writeFileSync } from 'node:fs';
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  StandardFonts,
} from 'pdf-lib';

const OUT = new URL('../prisma/demo/dw-450-manual.pdf', import.meta.url);

const SAFETY = [
  'Sicherheitshinweise / Safety instructions',
  '',
  'Lesen Sie diese Anleitung vollständig, bevor Sie das Gerät benutzen. Read these instructions in full before using the appliance.',
  'Das Gerät ist nur für den Gebrauch im Haushalt bestimmt. The appliance is intended for household use only.',
  'Kinder unter 8 Jahren dürfen das Gerät nicht bedienen. Children under 8 years must not operate the appliance.',
  'Verwenden Sie nur Reinigungsmittel für Geschirrspüler. Use only detergents made for dishwashers.',
  'Öffnen Sie die Tür während des Betriebs nur vorsichtig, heißer Dampf kann austreten. Open the door carefully during operation; hot steam may escape.',
  'Messer und spitze Gegenstände mit der Spitze nach unten einordnen. Load knives and sharp items with the points facing down.',
  'Trennen Sie das Gerät vor Wartungsarbeiten vom Stromnetz. Disconnect the appliance from the mains before maintenance.',
  'Der Wasserzulauf muss den örtlichen Vorschriften entsprechen. The water supply connection must comply with local regulations.',
  'Beschädigte Netzkabel dürfen nur vom Kundendienst ersetzt werden. A damaged power cord must only be replaced by customer service.',
  'Stellen Sie das Gerät auf einen stabilen, ebenen Untergrund. Place the appliance on a stable, level surface.',
];

function lines(
  page: PDFPage,
  font: PDFFont,
  text: string[],
  y0: number,
  size = 10,
) {
  let y = y0;
  for (const raw of text) {
    // naive wrap at ~95 chars so long sentences stay on the page
    const words = raw.split(' ');
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > 95) {
        page.drawText(line.trim(), { x: 50, y, size, font });
        y -= size + 4;
        line = '';
      }
      line += ' ' + w;
    }
    page.drawText(line.trim(), { x: 50, y, size, font });
    y -= size + 6;
  }
}

const doc = await PDFDocument.create();
doc.setTitle('DW-450 User manual');
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);

const p1 = doc.addPage([595, 842]);
p1.drawText(
  'DW-450 Geschirrspüler / Dishwasher — Bedienungsanleitung / User manual',
  {
    x: 50,
    y: 760,
    size: 13,
    font: bold,
  },
);
lines(p1, font, ['Fiktives Demogerät. Fictional demo appliance.'], 730);

const p2 = doc.addPage([595, 842]);
lines(p2, font, SAFETY, 780);

const p3 = doc.addPage([595, 842]);
p3.drawText('Programmübersicht / Program overview', {
  x: 50,
  y: 780,
  size: 13,
  font: bold,
});
const cols = [50, 250, 400];
const rows = [
  ['Programm / Program', 'Energie / Energy (kWh)', 'Dauer / Duration (h:min)'],
  ['Eco 50°', '0,85', '3:40'],
  ['Auto 45–65°', '1,10', '2:30'],
  ['Quick 45°', '0,80', '0:45'],
  ['Intensiv / Intensive 70°', '—', '2:50'],
];
rows.forEach((row, r) => {
  row.forEach((cell, c) => {
    p3.drawText(cell, {
      x: cols[c],
      y: 740 - r * 22,
      size: 10,
      font: r === 0 ? bold : font,
    });
  });
});
lines(
  p3,
  font,
  [
    'Werte gemäß EU-Energielabel-Prüfbedingungen. Values per EU energy label test conditions.',
  ],
  600,
);

const p4 = doc.addPage([595, 842]);
p4.drawText('Technische Daten / Technical data', {
  x: 50,
  y: 780,
  size: 13,
  font: bold,
});
lines(
  p4,
  font,
  [
    'Leistungsaufnahme im Bereitschaftszustand / Standby power: 0,5 W',
    'Anschlusswert / Rated power: 2,0 kW',
  ],
  750,
);

writeFileSync(OUT, await doc.save());
console.log(`wrote ${OUT.pathname}`);
