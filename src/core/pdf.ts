/**
 * A small PDF writer for reports (no library): A4 pages, Helvetica, text, lines, filled boxes and
 * tables with automatic page breaks. Text is Latin-1 (₹ is written "Rs", other symbols are simplified).
 * Used for statements people download or share (e.g. Petty cash statement).
 */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
export const MARGIN = 36;

type Font = "R" | "B";
type RGB = [number, number, number];

/** Rough Helvetica widths (per 1pt font size) – good enough to fit and cut text. */
function charWidth(c: string, bold: boolean): number {
  let w: number;
  if (c === " ") w = 0.278;
  else if ("ijlI|!.,:;'".includes(c)) w = 0.24;
  else if ("ftr()[]-/".includes(c)) w = 0.33;
  else if ("mwMW@".includes(c)) w = 0.86;
  else if (/[0-9]/.test(c)) w = 0.556;
  else if (/[A-Z]/.test(c)) w = 0.68;
  else w = 0.53;
  return bold ? w * 1.06 : w;
}
export function textWidth(s: string, size: number, font: Font = "R"): number {
  let w = 0;
  for (const c of s) w += charWidth(c, font === "B");
  return w * size;
}

/** Latin-1 only: ₹ → Rs, dashes and dots simplified, anything else outside Latin-1 → ?. */
export function latin(s: unknown): string {
  return String(s ?? "")
    .replace(/₹\s?/g, "Rs ")
    .replace(/[–—]/g, "-")
    .replace(/[·•]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export function fit(s: string, width: number, size: number, font: Font = "R"): string {
  const t = latin(s);
  if (textWidth(t, size, font) <= width) return t;
  let out = t;
  while (out.length > 1 && textWidth(`${out}...`, size, font) > width) out = out.slice(0, -1);
  return `${out.trimEnd()}...`;
}

export type Column = { label: string; width: number; align?: "left" | "right" };
export type TableRow = { cells: string[]; bold?: boolean; fill?: RGB; color?: RGB };

export class Pdf {
  private pages: string[] = [];
  private ops: string[] = [];
  y = 0;
  readonly width = PAGE_W - MARGIN * 2;
  private header?: (pdf: Pdf) => void;

  constructor(header?: (pdf: Pdf) => void) {
    this.header = header;
    this.newPage();
  }

  newPage() {
    if (this.ops.length) this.pages.push(this.ops.join("\n"));
    this.ops = [];
    this.y = MARGIN;
    this.header?.(this);
  }
  /** Make room for `h` points, starting a new page if needed. */
  need(h: number) {
    if (this.y + h > PAGE_H - MARGIN - 18) this.newPage();
  }
  text(s: string, x: number, y: number, size = 10, font: Font = "R", color: RGB = [0.09, 0.08, 0.06]) {
    this.ops.push(`BT /${font === "B" ? "F2" : "F1"} ${size} Tf ${color.join(" ")} rg ${x.toFixed(2)} ${(PAGE_H - y).toFixed(2)} Td (${esc(latin(s))}) Tj ET`);
  }
  textRight(s: string, right: number, y: number, size = 10, font: Font = "R", color?: RGB) {
    this.text(s, right - textWidth(latin(s), size, font), y, size, font, color);
  }
  rect(x: number, y: number, w: number, h: number, fill: RGB) {
    this.ops.push(`${fill.join(" ")} rg ${x.toFixed(2)} ${(PAGE_H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: RGB = [0.88, 0.85, 0.8], width = 0.6) {
    this.ops.push(`${color.join(" ")} RG ${width} w ${x1.toFixed(2)} ${(PAGE_H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_H - y2).toFixed(2)} l S`);
  }

  /** A table; the header row repeats on every new page. */
  table(cols: Column[], rows: TableRow[], opts: { size?: number; rowH?: number } = {}) {
    const size = opts.size ?? 8.5;
    const rowH = opts.rowH ?? 16;
    const x0 = MARGIN;
    const head = () => {
      this.rect(x0, this.y, this.width, rowH, [0.96, 0.94, 0.9]);
      let x = x0;
      for (const c of cols) {
        const label = fit(c.label.toUpperCase(), c.width - 8, size - 1, "B");
        if (c.align === "right") this.textRight(label, x + c.width - 4, this.y + rowH - 5, size - 1, "B", [0.4, 0.37, 0.33]);
        else this.text(label, x + 4, this.y + rowH - 5, size - 1, "B", [0.4, 0.37, 0.33]);
        x += c.width;
      }
      this.y += rowH;
    };
    this.need(rowH * 2);
    head();
    for (const r of rows) {
      if (this.y + rowH > PAGE_H - MARGIN - 18) {
        this.newPage();
        head();
      }
      if (r.fill) this.rect(x0, this.y, this.width, rowH, r.fill);
      let x = x0;
      r.cells.forEach((cell, i) => {
        const c = cols[i];
        const font: Font = r.bold ? "B" : "R";
        const t = fit(cell, c.width - 8, size, font);
        if (c.align === "right") this.textRight(t, x + c.width - 4, this.y + rowH - 5, size, font, r.color);
        else this.text(t, x + 4, this.y + rowH - 5, size, font, r.color);
        x += c.width;
      });
      this.line(x0, this.y + rowH, x0 + this.width, this.y + rowH);
      this.y += rowH;
    }
  }

  /** The finished file. Every page gets "Page n of m" at the bottom. */
  build(footer = ""): Blob {
    if (this.ops.length || !this.pages.length) this.pages.push(this.ops.join("\n"));
    const total = this.pages.length;
    const contents = this.pages.map((p, i) => {
      const foot = `BT /F1 7.5 Tf 0.45 0.43 0.4 rg ${MARGIN} 20 Td (${esc(latin(footer))}) Tj ET\nBT /F1 7.5 Tf 0.45 0.43 0.4 rg ${(PAGE_W - MARGIN - textWidth(`Page ${i + 1} of ${total}`, 7.5)).toFixed(2)} 20 Td (Page ${i + 1} of ${total}) Tj ET`;
      return `${p}\n${foot}`;
    });
    // Objects: 1 catalog, 2 pages, 3 F1, 4 F2, then page/content pairs.
    const objs: string[] = [];
    objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    const kids = contents.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
    objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${total} >>`;
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    contents.forEach((c, i) => {
      const pageNo = 5 + i * 2;
      objs[pageNo] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageNo + 1} 0 R >>`;
      objs[pageNo + 1] = `<< /Length ${latin1Length(c)} >>\nstream\n${c}\nendstream`;
    });
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    for (let i = 1; i < objs.length; i++) {
      offsets[i] = latin1Length(out);
      out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
    }
    const xref = latin1Length(out);
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return new Blob([bytes], { type: "application/pdf" });
  }
}

const latin1Length = (s: string) => s.length;

/** Share the file (phone share sheet → WhatsApp, mail…) or download it where sharing is not possible. */
export async function shareOrDownload(blob: Blob, filename: string, title: string, share: boolean): Promise<"shared" | "downloaded"> {
  const file = new File([blob], filename, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (share && nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "shared";
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return "downloaded";
}
