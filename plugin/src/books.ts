// Reads the payments ledger. The plugin always uses the owner's copy on the host, so an agent
// that edits its own copy changes nothing.

export type Payment = { id: string; date: string; payee: string; method: string; memo: string; cents: number };

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function toCents(text: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/[$,]/g, ""));
  if (!m) throw new Error(`"${text}" is not an amount`);
  return (m[1] ? -1 : 1) * (Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0")));
}

export function dollars(cents: number): string {
  const s = (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}${s}`;
}

/** Nine digits the way people write taxpayer numbers, also sloppily. The agent reads the ledger, so one in there would reach it. */
const TAXPAYER_NUMBER = /(?<!\d)(\d{3}[-–.\s]+\d{2}[-–.\s]*\d{4}|\d{2}[-–.\s]+\d{7}|\d{3}[-–.\s]+\d{3}[-–.\s]+\d{3}|\d{9})(?!\d)/;

export function readBooks(text: string): Payment[] {
  const [head, ...rows] = parseCsv(text);
  const at = (name: string) => {
    const i = (head ?? []).findIndex((h) => h.trim().toLowerCase() === name);
    if (i < 0) throw new Error(`The ledger has no "${name}" column`);
    return i;
  };
  const col = { id: at("id"), date: at("date"), payee: at("payee"), method: at("method"), memo: at("memo"), amount: at("amount") };
  return rows.map((r, i) => {
    if (r.some((cell) => TAXPAYER_NUMBER.test(cell))) throw new Error(`Row ${i + 2} of the ledger has something in it that looks like a taxpayer number. The agent can read the ledger, so the owner has to take it out first. Stop here and tell the owner.`);
    const date = r[col.date].trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Ledger line ${r[col.id]}: the date must look like 2026-12-31`);
    return { id: r[col.id], date, payee: r[col.payee].trim(), method: r[col.method].trim().toLowerCase(), memo: r[col.memo], cents: toCents(r[col.amount]) };
  });
}
