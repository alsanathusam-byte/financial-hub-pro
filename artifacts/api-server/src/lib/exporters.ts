import { createRequire } from "module";
import path from "path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

const require = createRequire(import.meta.url);

export interface ReportTable {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  summary?: [string, string | number][];
}

function arabicFontPath(): string {
  const pkg = require.resolve("@expo-google-fonts/cairo/package.json");
  return path.join(path.dirname(pkg), "400Regular", "Cairo_400Regular.ttf");
}

export async function buildXlsx(tables: ReportTable[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const table of tables) {
    // Excel forbids these chars in sheet names: * ? : \ / [ ]
    const sheetName = table.title.replace(/[*?:\\/\[\]]/g, '-').slice(0, 31);
    const ws = wb.addWorksheet(sheetName, {
      views: [{ rightToLeft: true }],
    });
    ws.addRow([table.title]).font = { bold: true, size: 14 };
    ws.addRow([]);
    const headerRow = ws.addRow(table.headers);
    headerRow.font = { bold: true };
    for (const row of table.rows) ws.addRow(row);
    if (table.summary?.length) {
      ws.addRow([]);
      for (const [label, value] of table.summary) {
        const r = ws.addRow([label, value]);
        r.font = { bold: true };
      }
    }
    ws.columns.forEach((col) => {
      col.width = 22;
    });
  }
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function buildPdf(tables: ReportTable[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Pass the font up front so pdfkit never tries to load its bundled
    // Helvetica .afm files (unavailable in the esbuild bundle).
    const doc = new PDFDocument({ size: "A4", margin: 40, font: arabicFontPath() });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const font = arabicFontPath();
    doc.registerFont("cairo", font);
    doc.font("cairo");

    const pageWidth = doc.page.width - 80;
    for (let t = 0; t < tables.length; t++) {
      const table = tables[t]!;
      if (t > 0) doc.addPage();
      doc.fontSize(16).text(table.title, { align: "right", features: ["rtla"] });
      doc.moveDown(0.5);
      const colWidth = pageWidth / table.headers.length;
      const drawRow = (cells: (string | number)[], bold = false) => {
        const y = doc.y;
        if (y > doc.page.height - 80) doc.addPage();
        const rowY = doc.y;
        doc.fontSize(bold ? 10 : 9);
        // RTL: first column rendered at the right edge
        cells.forEach((cell, i) => {
          const x = 40 + pageWidth - (i + 1) * colWidth;
          doc.text(String(cell), x, rowY, {
            width: colWidth - 4,
            align: "right",
            features: ["rtla"],
          });
        });
        doc.moveDown(0.2);
        doc.x = 40;
      };
      drawRow(table.headers, true);
      doc
        .moveTo(40, doc.y)
        .lineTo(40 + pageWidth, doc.y)
        .stroke();
      doc.moveDown(0.3);
      for (const row of table.rows) drawRow(row);
      if (table.summary?.length) {
        doc.moveDown(0.5);
        for (const [label, value] of table.summary) {
          doc.fontSize(11).text(`${label}: ${value}`, { align: "right", features: ["rtla"] });
        }
      }
    }
    doc.end();
  });
}
