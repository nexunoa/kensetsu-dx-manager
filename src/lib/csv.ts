/** CSV のセル（CSV インジェクション対策として = + - @ で始まる文字列を無害化） */
export function csvCell(value: unknown): string {
  let text: string;
  if (value === null || value === undefined) text = "";
  else if (value instanceof Date) text = value.toISOString();
  else if (value instanceof Uint8Array) text = "";
  else if (typeof value === "object") text = JSON.stringify(value);
  else text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 行の配列を CSV にする（Excel で文字化けしないよう UTF-8 BOM を付ける） */
export function toCsv(rows: readonly (readonly unknown[])[]): string {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
