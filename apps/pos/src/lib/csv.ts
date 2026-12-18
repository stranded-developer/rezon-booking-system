/** A spreadsheet runs a cell that starts like a formula, and some of these cells were typed by the public. */
const cell = (v: string | number | null | undefined) => {
  const text = v == null ? "" : String(v);
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const toCsv = (head: string[], rows: (string | number | null)[][]) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

export function downloadCsv(filename: string, head: string[], rows: (string | number | null)[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(head, rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
