/**
 * Client-side view of upload settings. NEXT_PUBLIC_* vars are inlined at build time, so they
 * must be read with the literal `process.env.NAME` form.
 */
export const IS_BLOB_UPLOAD = process.env.NEXT_PUBLIC_UPLOAD_TRANSPORT === 'blob';

/** `NEXT_PUBLIC_PDF_COMPRESSION=off` mirrors the server setting so the UI copy stays truthful. */
export const PDF_COMPRESSION_ENABLED =
  process.env.NEXT_PUBLIC_PDF_COMPRESSION !== 'off';

export const PDF_COMPRESSION_NOTE = PDF_COMPRESSION_ENABLED
  ? 'PDF dikompres otomatis'
  : 'PDF disimpan apa adanya';
