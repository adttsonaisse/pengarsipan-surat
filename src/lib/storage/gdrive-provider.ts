import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { google, type drive_v3 } from 'googleapis';
import { db } from '@/db';
import { systemSettings } from '@/db/schema';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import {
  parseRootFolderSegments,
  parseSafeSubfolder,
  sanitizeStorageFilename,
} from './path-utils';
import {
  StorageDisconnectedError,
  type StorageDownloadResult,
  type StorageDownloadStreamResult,
  type StorageProvider,
  type StorageQuota,
  type StorageUploadInput,
  type StorageUploadResult,
} from './types';

const DEFAULT_SETTINGS_ID = 'default';
const DEFAULT_ROOT_FOLDER = '/e-Arsip';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const TOKEN_REFRESH_BUFFER_MS = 60_000;

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function parseNonNegativeNumber(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) {
    return 0;
  }
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function isDisconnectedOAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as {
    message?: string;
    code?: number | string;
    status?: number;
    response?: { status?: number; data?: { error?: string } };
  };
  const status =
    err.status ??
    err.response?.status ??
    (typeof err.code === 'number' ? err.code : undefined);
  const oauthError = err.response?.data?.error;
  return (
    oauthError === 'invalid_grant' ||
    status === 401 ||
    (typeof err.message === 'string' && err.message.includes('invalid_grant'))
  );
}

async function streamToBuffer(data: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (data instanceof Uint8Array) {
    return Buffer.from(data);
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data);
  }
  if (data && typeof data === 'object' && Symbol.asyncIterator in data) {
    const chunks: Buffer[] = [];
    for await (const chunk of data as AsyncIterable<Uint8Array | string>) {
      chunks.push(
        typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk)
      );
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Respons file Google Drive tidak valid');
}

type SettingsRow = typeof systemSettings.$inferSelect;

type DriveSession = {
  drive: drive_v3.Drive;
  settings: SettingsRow;
  flushTokenSaves: () => Promise<void>;
};

/**
 * Google Drive API v3 StorageProvider backed by encrypted OAuth tokens in `system_settings`.
 */
export class GDriveStorageProvider implements StorageProvider {
  readonly driver = 'GDRIVE' as const;

  private async getAuthorizedDrive(): Promise<DriveSession> {
    const [settings] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
      .limit(1);

    if (
      !settings ||
      !settings.gdriveConnected ||
      !settings.gdriveRefreshTokenEnc?.trim()
    ) {
      throw new StorageDisconnectedError('Koneksi Google Drive terputus');
    }

    let refreshToken: string;
    try {
      refreshToken = decryptSecret(settings.gdriveRefreshTokenEnc);
    } catch {
      throw new StorageDisconnectedError('Koneksi Google Drive terputus');
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
    const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || undefined;
    if (!clientId || !clientSecret) {
      throw new Error('Konfigurasi Google Drive OAuth belum lengkap');
    }

    let accessToken: string | undefined;
    if (settings.gdriveAccessTokenEnc?.trim()) {
      try {
        accessToken = decryptSecret(settings.gdriveAccessTokenEnc);
      } catch {
        accessToken = undefined;
      }
    }

    const oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      redirectUri
    );

    const pendingSaves: Promise<void>[] = [];
    if (typeof oauth2Client.on === 'function') {
      oauth2Client.on('tokens', (tokens) => {
        const updates: Partial<typeof systemSettings.$inferInsert> = {
          updatedAt: new Date(),
        };

        if (tokens.access_token) {
          updates.gdriveAccessTokenEnc = encryptSecret(tokens.access_token);
        }
        if (typeof tokens.expiry_date === 'number') {
          updates.gdriveTokenExpiresAt = new Date(tokens.expiry_date);
        }
        if (tokens.refresh_token) {
          updates.gdriveRefreshTokenEnc = encryptSecret(tokens.refresh_token);
        }

        if (
          updates.gdriveAccessTokenEnc ||
          updates.gdriveTokenExpiresAt ||
          updates.gdriveRefreshTokenEnc
        ) {
          const savePromise = db
            .update(systemSettings)
            .set(updates)
            .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
            .then(() => undefined)
            .catch(() => undefined);
          pendingSaves.push(savePromise);
        }
      });
    }

    const expiryDateMs = settings.gdriveTokenExpiresAt?.getTime();
    oauth2Client.setCredentials({
      refresh_token: refreshToken,
      ...(accessToken ? { access_token: accessToken } : {}),
      ...(typeof expiryDateMs === 'number' ? { expiry_date: expiryDateMs } : {}),
    });

    const needsRefresh =
      !accessToken ||
      typeof expiryDateMs !== 'number' ||
      expiryDateMs <= Date.now() + TOKEN_REFRESH_BUFFER_MS;

    if (needsRefresh && typeof oauth2Client.getAccessToken === 'function') {
      try {
        await oauth2Client.getAccessToken();
      } catch (error) {
        if (isDisconnectedOAuthError(error)) {
          throw new StorageDisconnectedError('Koneksi Google Drive terputus');
        }
        throw error;
      }
    }

    const drive = google.drive({ version: 'v3', auth: oauth2Client });
    return {
      drive,
      settings,
      flushTokenSaves: async () => {
        if (pendingSaves.length > 0) {
          await Promise.all(pendingSaves);
        }
      },
    };
  }

  private async ensureFolderHierarchy(
    drive: drive_v3.Drive,
    segments: string[]
  ): Promise<string> {
    let parentId = 'root';

    for (const segment of segments) {
      const escapedName = escapeDriveQueryValue(segment);
      const listRes = await drive.files.list({
        q: `name = '${escapedName}' and mimeType = '${DRIVE_FOLDER_MIME}' and '${parentId}' in parents and trashed = false`,
        fields: 'files(id, name)',
        pageSize: 1,
        spaces: 'drive',
      });

      const existingId = listRes.data.files?.[0]?.id;
      if (existingId) {
        parentId = existingId;
        continue;
      }

      const createdFolder = await drive.files.create({
        requestBody: {
          name: segment,
          mimeType: DRIVE_FOLDER_MIME,
          parents: [parentId],
        },
        fields: 'id',
      });

      const createdId = createdFolder.data.id;
      if (!createdId) {
        throw new Error(`Gagal membuat folder Google Drive: ${segment}`);
      }
      parentId = createdId;
    }

    return parentId;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const subfolderSegments = parseSafeSubfolder(input.subfolder);
    const sanitizedName = sanitizeStorageFilename(input.filename);
    const { drive, settings, flushTokenSaves } = await this.getAuthorizedDrive();

    try {
      const rootSegments = parseRootFolderSegments(settings.gdriveRootFolder);
      const folderSegments = [...rootSegments, ...subfolderSegments];
      const targetFolderId = await this.ensureFolderHierarchy(
        drive,
        folderSegments
      );

      const created = await drive.files.create({
        requestBody: {
          name: sanitizedName,
          parents: [targetFolderId],
        },
        media: {
          mimeType: input.mimeType,
          body: Readable.from(input.buffer),
        },
        fields: 'id, name',
      });

      const fileId = created.data.id;
      if (!fileId) {
        throw new Error('Gagal mengunggah file ke Google Drive');
      }

      return {
        storageKey: fileId,
        storagePath: `/${folderSegments.join('/')}/${sanitizedName}`,
      };
    } catch (error) {
      if (error instanceof StorageDisconnectedError) {
        throw error;
      }
      if (isDisconnectedOAuthError(error)) {
        throw new StorageDisconnectedError('Koneksi Google Drive terputus');
      }
      throw error;
    } finally {
      await flushTokenSaves();
    }
  }

  async download(storageKey: string): Promise<StorageDownloadResult> {
    const fileId = storageKey.trim();
    if (!fileId) {
      throw new Error('Kunci file Google Drive tidak valid');
    }

    const { drive, flushTokenSaves } = await this.getAuthorizedDrive();
    try {
      const metaRes = await drive.files.get({
        fileId,
        fields: 'id, mimeType',
      });
      const mediaRes = await drive.files.get(
        { fileId, alt: 'media' },
        { responseType: 'stream' }
      );
      const buffer = await streamToBuffer(mediaRes.data);
      const mimeType = metaRes.data.mimeType ?? undefined;
      return mimeType ? { buffer, mimeType } : { buffer };
    } catch (error) {
      if (error instanceof StorageDisconnectedError) {
        throw error;
      }
      if (isDisconnectedOAuthError(error)) {
        throw new StorageDisconnectedError('Koneksi Google Drive terputus');
      }
      throw error;
    } finally {
      await flushTokenSaves();
    }
  }

  async downloadStream(
    storageKey: string
  ): Promise<StorageDownloadStreamResult> {
    const fileId = storageKey.trim();
    if (!fileId) {
      throw new Error('Kunci file Google Drive tidak valid');
    }

    const { drive, flushTokenSaves } = await this.getAuthorizedDrive();
    try {
      const metaRes = await drive.files.get({
        fileId,
        fields: 'id, mimeType, size',
      });
      const mediaRes = await drive.files.get(
        { fileId, alt: 'media' },
        { responseType: 'stream' }
      );
      const stream = Readable.toWeb(
        mediaRes.data as unknown as Readable
      ) as unknown as ReadableStream<Uint8Array>;
      const mimeType = metaRes.data.mimeType ?? undefined;
      const size = parseNonNegativeNumber(metaRes.data.size);
      return {
        stream,
        ...(size > 0 ? { size } : {}),
        ...(mimeType ? { mimeType } : {}),
      };
    } catch (error) {
      if (error instanceof StorageDisconnectedError) {
        throw error;
      }
      if (isDisconnectedOAuthError(error)) {
        throw new StorageDisconnectedError('Koneksi Google Drive terputus');
      }
      throw error;
    } finally {
      await flushTokenSaves();
    }
  }

  async delete(storageKey: string): Promise<void> {
    const fileId = storageKey.trim();
    if (!fileId) {
      throw new Error('Kunci file Google Drive tidak valid');
    }

    const { drive, flushTokenSaves } = await this.getAuthorizedDrive();
    try {
      await drive.files.delete({ fileId });
    } catch (error) {
      if (error instanceof StorageDisconnectedError) {
        throw error;
      }
      if (isDisconnectedOAuthError(error)) {
        throw new StorageDisconnectedError('Koneksi Google Drive terputus');
      }
      throw error;
    } finally {
      await flushTokenSaves();
    }
  }

  async getQuota(): Promise<StorageQuota> {
    const { drive, settings, flushTokenSaves } = await this.getAuthorizedDrive();

    try {
      const aboutRes = await drive.about.get({ fields: 'storageQuota,user' });
      const usedBytes = parseNonNegativeNumber(
        aboutRes.data.storageQuota?.usage
      );
      const totalBytes = parseNonNegativeNumber(
        aboutRes.data.storageQuota?.limit
      );
      const accountEmail =
        aboutRes.data.user?.emailAddress ?? settings.gdriveAccountEmail ?? null;
      const percent =
        totalBytes > 0
          ? Math.min(100, Math.round((usedBytes / totalBytes) * 10000) / 100)
          : 0;

      const syncedAt = new Date();
      await db
        .update(systemSettings)
        .set({
          gdriveQuotaUsedBytes: usedBytes,
          gdriveQuotaTotalBytes: totalBytes,
          gdriveLastSyncedAt: syncedAt,
          ...(accountEmail ? { gdriveAccountEmail: accountEmail } : {}),
          updatedAt: syncedAt,
        })
        .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID));

      return {
        connected: true,
        accountEmail,
        rootFolder: settings.gdriveRootFolder || DEFAULT_ROOT_FOLDER,
        usedBytes,
        totalBytes,
        percent,
        lastSyncedAt: syncedAt.toISOString(),
      };
    } catch (error) {
      if (error instanceof StorageDisconnectedError) {
        throw error;
      }
      if (isDisconnectedOAuthError(error)) {
        throw new StorageDisconnectedError('Koneksi Google Drive terputus');
      }
      throw error;
    } finally {
      await flushTokenSaves();
    }
  }
}
