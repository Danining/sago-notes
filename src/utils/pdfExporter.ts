import type { VectorStroke } from '../types/canvas';

function hexToRgbTuple(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16) / 255;
    const g = parseInt(cleaned[1] + cleaned[1], 16) / 255;
    const b = parseInt(cleaned[2] + cleaned[2], 16) / 255;
    return [r, g, b];
  }
  if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16) / 255;
    const g = parseInt(cleaned.slice(2, 4), 16) / 255;
    const b = parseInt(cleaned.slice(4, 6), 16) / 255;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [0.12, 0.14, 0.17];
}

/**
 * Bake per-page vector strokes (pens, highlighters, auto-shapes) directly onto the original PDF
 * using pdf-lib so students can print or submit a standard annotated .pdf file offline.
 */
export async function buildAnnotatedPdfBlob(
  originalPdfBytes: ArrayBuffer,
  pageStrokes: Record<number, VectorStroke[]>
): Promise<Blob> {
  const { PDFDocument, rgb } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.load(originalPdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();

  for (let i = 0; i < pages.length; i += 1) {
    const pageNumber = i + 1;
    const strokes = pageStrokes[pageNumber];
    if (!strokes || strokes.length === 0) continue;

    const page = pages[i];
    const { height } = page.getSize();

    // Draw highlighters first so ink lines stay crisp on top
    const ordered = [
      ...strokes.filter((s) => s.tool === 'highlighter'),
      ...strokes.filter((s) => s.tool !== 'highlighter'),
    ];

    for (const stroke of ordered) {
      if (!stroke.points || stroke.points.length < 2) continue;
      const [r, g, b] = hexToRgbTuple(stroke.color || '#1E4E8C');
      const color = rgb(r, g, b);
      const opacity = stroke.tool === 'highlighter' ? 0.35 : Math.min(1, Math.max(0.15, stroke.opacity || 1));
      const thickness = Math.max(0.8, stroke.width || 2.4);

      for (let p = 1; p < stroke.points.length; p += 1) {
        const [x0, y0] = stroke.points[p - 1];
        const [x1, y1] = stroke.points[p];
        // PDF coordinate origin is bottom-left; canvas origin is top-left
        page.drawLine({
          start: { x: x0, y: height - y0 },
          end: { x: x1, y: height - y1 },
          thickness,
          color,
          opacity,
        });
      }
    }
  }

  const saved = await pdfDoc.save();
  const outBuf = new ArrayBuffer(saved.byteLength);
  new Uint8Array(outBuf).set(saved);
  return new Blob([outBuf], { type: 'application/pdf' });
}
