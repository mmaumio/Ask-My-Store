import Papa from "papaparse";

export const MAX_FILE_MB = 20;

/** Read a CSV or Excel file, in the browser, into rows of text. */
export async function readTable(file: File): Promise<string[][]> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`This file is larger than ${MAX_FILE_MB} MB.`);
  const buffer = await file.arrayBuffer();
  const start = new Uint8Array(buffer.slice(0, 4));

  if (start[0] === 0x50 && start[1] === 0x4b) {
    // An .xlsx file is a zip archive, which starts with "PK".
    const { readSheet } = await import("read-excel-file/browser");
    const rows = await readSheet(file).catch(() => {
      throw new Error("We couldn't open this Excel file. Save it as CSV and try again.");
    });
    return rows.map((r) => r.map((c) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
  }
  if (start[0] === 0xd0 && start[1] === 0xcf) {
    throw new Error("This is an older Excel file (.xls). Save it as .xlsx or CSV and try again.");
  }

  let text: string;
  try {
    text = new TextDecoder(start[0] === 0xff && start[1] === 0xfe ? "utf-16le" : "utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer); // Excel's older CSV encoding
  }
  if (text.includes("\0")) throw new Error("This doesn't look like a spreadsheet. Choose a CSV or Excel file.");
  return Papa.parse<string[]>(text, { skipEmptyLines: "greedy" }).data;
}
