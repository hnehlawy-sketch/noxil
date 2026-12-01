/** Text chunking for RAG indexing: paragraph-aware, size-capped, with overlap. */

export type NoxilChunk = { index: number; text: string; start: number; end: number };

export function chunkText(text: string, opts?: { maxChars?: number; overlapChars?: number }): NoxilChunk[] {
  const maxChars = opts?.maxChars ?? 1200;
  const overlap = Math.min(opts?.overlapChars ?? 150, Math.floor(maxChars / 2));
  const clean = text.replace(/\r\n/g, "\n");
  const paras = clean.split(/\n{2,}/);
  const chunks: NoxilChunk[] = [];
  let buf = "";
  let bufStart = 0;
  let pos = 0;
  const flush = (endPos: number) => {
    const t = buf.trim();
    if (t) chunks.push({ index: chunks.length, text: t, start: bufStart, end: endPos });
    buf = "";
  };
  for (const para of paras) {
    const paraStart = clean.indexOf(para, pos);
    pos = paraStart + para.length;
    if (buf.length + para.length + 2 <= maxChars) {
      if (!buf) bufStart = paraStart;
      buf += (buf ? "\n\n" : "") + para;
      continue;
    }
    if (buf) flush(paraStart);
    if (para.length <= maxChars) {
      buf = para;
      bufStart = paraStart;
      continue;
    }
    // oversized paragraph: hard-split with overlap
    let i = 0;
    while (i < para.length) {
      const slice = para.slice(i, i + maxChars);
      chunks.push({ index: chunks.length, text: slice.trim(), start: paraStart + i, end: paraStart + Math.min(i + maxChars, para.length) });
      i += maxChars - overlap;
    }
    buf = "";
  }
  if (buf) flush(pos);
  return chunks.filter((c) => c.text.length > 0);
}
