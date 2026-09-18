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
    ws.mergeCells(1, 1, 1, table.headers.length);
    const titleRow = ws.getRow(1);
    titleRow.getCell(1).value = table.title;
    titleRow.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
    titleRow.alignment = { horizontal: "right", vertical: "middle" };
    titleRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
    titleRow.height = 24;
    ws.addRow([]);
    const headerRow = ws.addRow(table.headers);
    headerRow.font = { bold: true, color: { argb: "FF1E293B" } };
    headerRow.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
    headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FF94A3B8" } },
        bottom: { style: "thin", color: { argb: "FF94A3B8" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });
    for (const row of table.rows) ws.addRow(row);
    for (let rowIndex = 4; rowIndex <= 3 + table.rows.length; rowIndex += 1) {
      const row = ws.getRow(rowIndex);
      row.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
      row.height = 21;
      row.eachCell((cell) => {
        cell.border = {
          top: { style: "hair", color: { argb: "FFE2E8F0" } },
          bottom: { style: "hair", color: { argb: "FFE2E8F0" } },
          left: { style: "hair", color: { argb: "FFE2E8F0" } },
          right: { style: "hair", color: { argb: "FFE2E8F0" } },
        };
      });
      if (rowIndex % 2 === 0) {
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      }
    }
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: table.headers.length },
    };
    if (table.summary?.length) {
      ws.addRow([]);
      for (const [label, value] of table.summary) {
        const r = ws.addRow([label, value]);
        r.font = { bold: true };
        r.alignment = { horizontal: "right", vertical: "middle" };
        r.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
        r.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };
      }
    }
    ws.columns.forEach((col, index) => {
      const values = [table.headers[index] ?? "", ...table.rows.map((row) => String(row[index] ?? ""))];
      const width = Math.min(42, Math.max(14, ...values.map((value) => value.length + 3)));
      col.width = width;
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
      const drawRow = (cells: (string | number)[], bold = false, fill = "#FFFFFF") => {
        doc.fontSize(bold ? 10 : 9);
        const padding = 5;
        const rowHeight = Math.max(
          24,
          ...cells.map((cell) =>
            doc.heightOfString(String(cell), {
              width: colWidth - padding * 2,
              align: "right",
              features: ["rtla"],
            }) + padding * 2,
          ),
        );
        if (doc.y + rowHeight > doc.page.height - 50) {
          doc.addPage();
          doc.font("cairo");
        }
        const rowY = doc.y;
        cells.forEach((cell, i) => {
          const x = 40 + pageWidth - (i + 1) * colWidth;
          doc
            .save()
            .rect(x, rowY, colWidth, rowHeight)
            .fillAndStroke(fill, "#CBD5E1")
            .restore();
          doc.fillColor("#0F172A").text(String(cell), x + padding, rowY + padding, {
            width: colWidth - padding * 2,
            align: "right",
            features: ["rtla"],
          });
        });
        doc.y = rowY + rowHeight;
      };
      drawRow(table.headers, true, "#E2E8F0");
      table.rows.forEach((row, index) => {
        drawRow(row, false, index % 2 === 0 ? "#FFFFFF" : "#F8FAFC");
      });
      if (table.summary?.length) {
        doc.moveDown(0.5);
        for (const [label, value] of table.summary) {
          doc.fontSize(11).fillColor("#1D4ED8").text(`${label}: ${value}`, { align: "right", features: ["rtla"] });
        }
      }
    }
    doc.end();
  });
}
