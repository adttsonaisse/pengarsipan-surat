export type UploadItemStatus =
  | 'selected'
  | 'compressing'
  | 'uploading'
  | 'success'
  | 'error';

export type UploadQueueItem = {
  status: UploadItemStatus;
};

export type UploadedFileAsset = {
  id: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
  storagePath: string;
};

/**
 * Formats the aggregate batch summary string shown in the Upload Modal footer (PRD AC-003.5).
 */
export function summarizeUploadBatch(
  items: ReadonlyArray<UploadQueueItem>
): string {
  let successCount = 0;
  let inProgressCount = 0;
  let errorCount = 0;

  for (const item of items) {
    if (item.status === 'success') {
      successCount += 1;
    } else if (item.status === 'error') {
      errorCount += 1;
    } else {
      inProgressCount += 1;
    }
  }

  const parts: string[] = [];
  if (successCount > 0) {
    parts.push(`${successCount} berhasil`);
  }
  if (inProgressCount > 0) {
    parts.push(`${inProgressCount} diproses`);
  }
  if (errorCount > 0) {
    parts.push(`${errorCount} gagal`);
  }

  return parts.join(' · ');
}
