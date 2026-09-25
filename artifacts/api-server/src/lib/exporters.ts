import { createRequire } from "module";
import path from "path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

const require = createRequire(import.meta.url);

export interface ReportTable {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  numericColumns?: number[];
  numericFormat?: string;
  sections?: ReportTableSection[];
  summary?: [string, string | number][];
}

export interface ReportTableSection {
  title: string;
  rows: (string | number)[][];
  summary?: [string, string | number][];
}

function arabicFontPath(): string {
  const pkg = require.resolve("@expo-google-fonts/cairo/package.json");
  return path.join(path.dirname(pkg), "400Regular", "Cairo_400Regular.ttf");
}

const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function toExcelValue(value: string | number, numeric: boolean): string | number {
  if (!numeric || value === "") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : "";
  if (!NUMERIC_TEXT.test(value.trim())) return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : value;
}

export async function buildXlsx(tables: ReportTable[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const table of tables) {
    const numericColumns = new Set(table.numericColumns ?? []);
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
    const dataRows: ExcelJS.Row[] = [];
    const addDataRow = (values: (string | number)[]) => {
      const row = ws.addRow(values.map((value, index) => toExcelValue(value, numericColumns.has(index))));
      dataRows.push(row);
      return row;
    };
    const addSection = (section: ReportTableSection) => {
      const sectionRow = ws.addRow([section.title]);
      ws.mergeCells(sectionRow.number, 1, sectionRow.number, table.headers.length);
      sectionRow.font = { bold: true, color: { argb: "FF1E3A8A" } };
      sectionRow.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
      sectionRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
      sectionRow.height = 22;
      for (const row of section.rows) addDataRow(row);
      if (section.summary?.length) {
        ws.addRow([]);
        for (const [label, value] of section.summary) {
          const summaryRow = ws.addRow([label, toExcelValue(value, true)]);
          summaryRow.font = { bold: true };
          summaryRow.alignment = { horizontal: "right", vertical: "middle" };
          summaryRow.getCell(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFE0E7FF" },
          };
          summaryRow.getCell(2).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF5F7FF" },
          };
        }
      }
    };
    for (const section of table.sections ?? []) addSection(section);
    for (const row of table.rows) addDataRow(row);
    for (const row of dataRows) {
      row.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
      row.height = 21;
      if (table.numericFormat) {
        for (const columnIndex of numericColumns) {
          row.getCell(columnIndex + 1).numFmt = table.numericFormat;
        }
      }
      row.eachCell((cell) => {
        cell.border = {
          top: { style: "hair", color: { argb: "FFE2E8F0" } },
          bottom: { style: "hair", color: { argb: "FFE2E8F0" } },
          left: { style: "hair", color: { argb: "FFE2E8F0" } },
          right: { style: "hair", color: { argb: "FFE2E8F0" } },
        };
      });
      if (row.number % 2 === 0) {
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
          const r = ws.addRow([label, toExcelValue(value, true)]);
        r.font = { bold: true };
        r.alignment = { horizontal: "right", vertical: "middle" };
        if (table.numericFormat) r.getCell(2).numFmt = table.numericFormat;
        r.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
        r.getCell(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };
      }
    }
    ws.columns.forEach((col, index) => {
      const values = [
        table.headers[index] ?? "",
        ...table.rows.map((row) => String(row[index] ?? "")),
        ...(table.sections ?? []).flatMap((section) => [
          section.title,
          ...section.rows.map((row) => String(row[index] ?? "")),
          ...(section.summary ?? []).map(([label, value]) => `${label}: ${value}`),
        ]),
      ];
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
      const drawSection = (section: ReportTableSection) => {
        drawRow([section.title, ...Array.from({ length: table.headers.length - 1 }, () => "")], true, "#DBEAFE");
        section.rows.forEach((row, index) => {
          drawRow(row, false, index % 2 === 0 ? "#FFFFFF" : "#F8FAFC");
        });
        if (section.summary?.length) {
          doc.moveDown(0.25);
          for (const [label, value] of section.summary) {
            doc.fontSize(10).fillColor("#1E3A8A").text(`${label}: ${value}`, {
              align: "right",
              features: ["rtla"],
            });
          }
        }
        doc.moveDown(0.25);
      };
      (table.sections ?? []).forEach(drawSection);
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
