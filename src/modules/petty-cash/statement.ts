/**
 * Petty cash statement as a PDF file (Accounts → Petty cash → PDF), for any date range.
 * Cash in (from the admin team) and Cash out (spends, day by day with a day total), totals and the
 * balance of the period. Plain data in, a PDF Blob out – no screen capture.
 */
import { Pdf, type TableRow } from "@/core/pdf";

type Row = Record<string, unknown>;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(/,(?= \d{4})/, "");
const money = (n: number) => `Rs ${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const amt = (r: Row) => Number(r.amount ?? 0);
const photos = (r: Row) => (Array.isArray(r.photos) ? r.photos.length : 0) + (r.receipt ? 1 : 0);

export function pettyCashStatement(opts: { rows: Row[]; from: string; to: string; property: string; staffName: (id: unknown) => string; by: string }): Blob {
  const { from, to, property, staffName, by } = opts;
  const rows = opts.rows.filter((r) => String(r.date) >= from && String(r.date) <= to).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const cashIn = rows.filter((r) => r.kind === "Cash in");
  const cashOut = rows.filter((r) => r.kind === "Cash out");
  const totalIn = cashIn.reduce((s, r) => s + amt(r), 0);
  const totalOut = cashOut.reduce((s, r) => s + amt(r), 0);
  const period = from === to ? day(from) : `${day(from)}  to  ${day(to)}`;

  const pdf = new Pdf((p) => {
    // Header on every page.
    p.rect(36, 28, p.width, 3, [0.84, 0.67, 0.38]);
    p.text("JD STAYS & HOSPITALITY", 36, 48, 8, "B", [0.6, 0.44, 0.16]);
    p.text("Petty cash statement", 36, 66, 16, "B");
    p.textRight(property, 36 + p.width, 48, 9, "B");
    p.textRight(period, 36 + p.width, 64, 9);
    p.line(36, 76, 36 + p.width, 76);
    p.y = 90;
  });

  // Summary boxes.
  const boxes: [string, string, [number, number, number]][] = [
    ["CASH IN - FROM ADMIN TEAM", money(totalIn), [0.02, 0.47, 0.34]],
    ["CASH OUT - SPENT", money(totalOut), [0.75, 0.15, 0.2]],
    ["BALANCE (THIS PERIOD)", money(totalIn - totalOut), [0.09, 0.08, 0.06]],
    ["ENTRIES", `${rows.length}  (${rows.filter((r) => photos(r)).length} with bill photos)`, [0.09, 0.08, 0.06]],
  ];
  const bw = (pdf.width - 18) / 4;
  boxes.forEach(([label, value, color], i) => {
    const x = 36 + i * (bw + 6);
    pdf.rect(x, pdf.y, bw, 44, [0.98, 0.97, 0.94]);
    pdf.text(label, x + 8, pdf.y + 14, 6.5, "B", [0.45, 0.42, 0.38]);
    pdf.text(value, x + 8, pdf.y + 33, i === 3 ? 9 : 12, "B", color);
  });
  pdf.y += 60;

  // Cash in.
  pdf.need(40);
  pdf.text(`Cash in - from admin team  (${cashIn.length})`, 36, pdf.y, 11, "B", [0.02, 0.47, 0.34]);
  pdf.y += 8;
  if (cashIn.length) {
    const inRows: TableRow[] = cashIn.map((r) => ({ cells: [day(String(r.date)), String(r.purpose ?? ""), String(r.payment_mode ?? ""), String(r.paid_to ?? ""), staffName(r.handled_by), money(amt(r))] }));
    inRows.push({ cells: ["", "Total cash in", "", "", "", money(totalIn)], bold: true, fill: [0.93, 0.97, 0.94] });
    pdf.table(
      [
        { label: "Date", width: 82 },
        { label: "Purpose", width: 150 },
        { label: "Received by", width: 66 },
        { label: "From", width: 80 },
        { label: "Handled by", width: midW(pdf.width, [82, 150, 66, 80, 66]) },
        { label: "Amount", width: 66, align: "right" },
      ],
      inRows,
    );
  } else {
    pdf.y += 12;
    pdf.text("No cash received in this period.", 36, pdf.y, 9, "R", [0.45, 0.42, 0.38]);
  }
  pdf.y += 22;

  // Cash out, day by day.
  pdf.need(40);
  pdf.text(`Cash out - spends  (${cashOut.length})`, 36, pdf.y, 11, "B", [0.75, 0.15, 0.2]);
  pdf.y += 8;
  if (cashOut.length) {
    const outRows: TableRow[] = [];
    const dates = [...new Set(cashOut.map((r) => String(r.date)))];
    for (const d of dates) {
      const list = cashOut.filter((r) => String(r.date) === d);
      list.forEach((r, i) => outRows.push({ cells: [i === 0 ? day(d) : "", String(r.purpose ?? ""), String(r.category ?? ""), String(r.payment_mode ?? "Cash"), String(r.paid_to ?? ""), photos(r) ? String(photos(r)) : "-", money(amt(r))] }));
      outRows.push({ cells: ["", `Day total - ${list.length} ${list.length === 1 ? "bill" : "bills"}`, "", "", "", "", money(list.reduce((s, r) => s + amt(r), 0))], bold: true, fill: [0.98, 0.96, 0.93] });
    }
    outRows.push({ cells: ["", "Total cash out", "", "", "", "", money(totalOut)], bold: true, fill: [0.99, 0.93, 0.93] });
    pdf.table(
      [
        { label: "Date", width: 82 },
        { label: "Purpose", width: 140 },
        { label: "Category", width: 86 },
        { label: "Mode", width: 52 },
        { label: "Paid to", width: midW(pdf.width, [82, 140, 86, 52, 28, 66]) },
        { label: "Pics", width: 28 },
        { label: "Amount", width: 66, align: "right" },
      ],
      outRows,
    );
  } else {
    pdf.y += 12;
    pdf.text("No spends in this period.", 36, pdf.y, 9, "R", [0.45, 0.42, 0.38]);
  }

  // Closing line + signatures.
  pdf.y += 24;
  pdf.need(70);
  pdf.line(36, pdf.y, 36 + pdf.width, pdf.y, [0.84, 0.67, 0.38], 1);
  pdf.y += 18;
  pdf.text(`Cash in ${money(totalIn)}   -   Cash out ${money(totalOut)}   =   Balance ${money(totalIn - totalOut)}`, 36, pdf.y, 10, "B");
  pdf.y += 40;
  pdf.line(36, pdf.y, 186, pdf.y, [0.5, 0.5, 0.5]);
  pdf.line(36 + pdf.width - 150, pdf.y, 36 + pdf.width, pdf.y, [0.5, 0.5, 0.5]);
  pdf.text("Accountant", 36, pdf.y + 12, 8, "R", [0.45, 0.42, 0.38]);
  pdf.textRight("Director / Chairman", 36 + pdf.width, pdf.y + 12, 8, "R", [0.45, 0.42, 0.38]);

  const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return pdf.build(`JD One - petty cash statement - made by ${by} on ${now}`);
}

/** The width left for the flexible column. */
function midW(total: number, fixed: number[]) {
  return Math.max(40, total - fixed.reduce((a, b) => a + b, 0));
}
