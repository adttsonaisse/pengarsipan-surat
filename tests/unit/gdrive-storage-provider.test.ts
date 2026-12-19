import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockDbSelect = vi.fn();
const mockDbUpdate = vi.fn();
const mockFilesList = vi.fn();
const mockFilesCreate = vi.fn();
const mockFilesGet = vi.fn();
const mockFilesDelete = vi.fn();
const mockAboutGet = vi.fn();
const mockGetAccessToken = vi.fn();
const mockSetCredentials = vi.fn();

class MockOAuth2Client extends EventEmitter {
  setCredentials = mockSetCredentials;
  getAccessToken = mockGetAccessToken;
}

let lastOAuth2Client: MockOAuth2Client | null = null;

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    update: (...args: unknown[]) => mockDbUpdate(...args),
  },
}));

vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: vi.fn(function () {
        lastOAuth2Client = new MockOAuth2Client();
        return lastOAuth2Client;
      }),
    },
    drive: vi.fn(() => ({
      files: {
        list: (...args: unknown[]) => mockFilesList(...args),
        create: (...args: unknown[]) => mockFilesCreate(...args),
        get: (...args: unknown[]) => mockFilesGet(...args),
        delete: (...args: unknown[]) => mockFilesDelete(...args),
      },
      about: {
        get: (...args: unknown[]) => mockAboutGet(...args),
      },
    })),
  },
}));

import { decryptSecret, encryptSecret } from '@/lib/crypto';
import {
  GDriveStorageProvider,
  LocalStorageProvider,
  StorageDisconnectedError,
  getStorageProvider,
} from '@/lib/storage';

const TEST_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function mockSettingsRow(row: Record<string, unknown> | null) {
  const limit = vi.fn().mockResolvedValue(row ? [row] : []);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValue({ from });
}

describe('GDriveStorageProvider & getStorageProvider', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    process.env.GOOGLE_CLIENT_ID = 'test-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    process.env.GOOGLE_REDIRECT_URI =
      'http://localhost:3000/api/integrations/gdrive/callback';
    delete process.env.STORAGE_DRIVER;

    mockDbSelect.mockReset();
    mockDbUpdate.mockReset();
    mockFilesList.mockReset();
    mockFilesCreate.mockReset();
    mockFilesGet.mockReset();
    mockFilesDelete.mockReset();
    mockAboutGet.mockReset();
    mockGetAccessToken.mockReset();
    mockSetCredentials.mockReset();
    lastOAuth2Client = null;

    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    mockDbUpdate.mockReturnValue({ set: updateSet });
  });

  it('throws StorageDisconnectedError when gdriveConnected is false or refresh token is missing', async () => {
    const provider = new GDriveStorageProvider();

    mockSettingsRow({
      id: 'default',
      gdriveConnected: false,
      gdriveRefreshTokenEnc: encryptSecret('refresh-token'),
      gdriveRootFolder: '/e-Arsip',
    });

    await expect(
      provider.upload({
        buffer: Buffer.from('%PDF-1.4'),
        filename: 'surat.pdf',
        mimeType: 'application/pdf',
        subfolder: '2026/12',
      })
    ).rejects.toThrow(StorageDisconnectedError);

    await expect(provider.getQuota()).rejects.toThrow(
      'Koneksi Google Drive terputus'
    );

    mockSettingsRow({
      id: 'default',
      gdriveConnected: true,
      gdriveRefreshTokenEnc: null,
      gdriveRootFolder: '/e-Arsip',
    });

    await expect(provider.download('file-id-1')).rejects.toThrow(
      StorageDisconnectedError
    );
    await expect(provider.delete('file-id-1')).rejects.toThrow(
      StorageDisconnectedError
    );
    expect(mockFilesList).not.toHaveBeenCalled();
  });

  it('ensures /e-Arsip subfolder hierarchy exists, uploads file, and persists refreshed access tokens', async () => {
    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    mockDbUpdate.mockReturnValue({ set: updateSet });

    mockSettingsRow({
      id: 'default',
      gdriveConnected: true,
      gdriveAccountEmail: 'arsip@instansi.go.id',
      gdriveRootFolder: '/e-Arsip',
      gdriveRefreshTokenEnc: encryptSecret('refresh-secret'),
      gdriveAccessTokenEnc: null,
      gdriveTokenExpiresAt: null,
    });

    mockGetAccessToken.mockImplementation(async () => {
      lastOAuth2Client?.emit('tokens', {
        access_token: 'fresh-access-token',
        expiry_date: Date.now() + 3600_000,
      });
      return { token: 'fresh-access-token' };
    });

    // Existing /e-Arsip root folder, missing 2026, missing 12
    mockFilesList
      .mockResolvedValueOnce({ data: { files: [{ id: 'root-folder-id', name: 'e-Arsip' }] } })
      .mockResolvedValueOnce({ data: { files: [] } })
      .mockResolvedValueOnce({ data: { files: [] } });

    mockFilesCreate
      .mockResolvedValueOnce({ data: { id: 'folder-2026' } })
      .mockResolvedValueOnce({ data: { id: 'folder-12' } })
      .mockResolvedValueOnce({ data: { id: 'uploaded-file-id', name: 'surat.pdf' } });

    const provider = new GDriveStorageProvider();
    const result = await provider.upload({
      buffer: Buffer.from('%PDF-1.4 payload'),
      filename: 'surat.pdf',
      mimeType: 'application/pdf',
      subfolder: '2026/12',
    });

    expect(result).toEqual({
      storageKey: 'uploaded-file-id',
      storagePath: '/e-Arsip/2026/12/surat.pdf',
    });

    expect(mockSetCredentials).toHaveBeenCalledWith(
      expect.objectContaining({ refresh_token: 'refresh-secret' })
    );
    expect(mockFilesCreate).toHaveBeenCalledTimes(3);
    expect(mockDbUpdate).toHaveBeenCalled();

    const firstUpdatePayload = updateSet.mock.calls[0][0] as {
      gdriveAccessTokenEnc?: string;
    };
    expect(firstUpdatePayload.gdriveAccessTokenEnc).toBeDefined();
    expect(decryptSecret(firstUpdatePayload.gdriveAccessTokenEnc!)).toBe(
      'fresh-access-token'
    );
  });

  it('downloads and deletes files via Drive v3 API', async () => {
    mockSettingsRow({
      id: 'default',
      gdriveConnected: true,
      gdriveAccountEmail: 'arsip@instansi.go.id',
      gdriveRootFolder: '/e-Arsip',
      gdriveRefreshTokenEnc: encryptSecret('refresh-secret'),
      gdriveAccessTokenEnc: encryptSecret('valid-access'),
      gdriveTokenExpiresAt: new Date(Date.now() + 3600_000),
    });

    mockFilesGet
      .mockResolvedValueOnce({ data: { id: 'file-123', mimeType: 'application/pdf' } })
      .mockResolvedValueOnce({ data: Readable.from([Buffer.from('%PDF-1.4 data')]) });
    mockFilesDelete.mockResolvedValueOnce({});

    const provider = new GDriveStorageProvider();
    const downloaded = await provider.download('file-123');
    expect(downloaded.mimeType).toBe('application/pdf');
    expect(downloaded.buffer.toString()).toBe('%PDF-1.4 data');

    await provider.delete('file-123');
    expect(mockFilesDelete).toHaveBeenCalledWith({ fileId: 'file-123' });
  });

  it('streams a Drive file (alt=media, stream response) without buffering and reports size/mime', async () => {
    mockSettingsRow({
      id: 'default',
      gdriveConnected: true,
      gdriveAccountEmail: 'arsip@instansi.go.id',
      gdriveRootFolder: '/e-Arsip',
      gdriveRefreshTokenEnc: encryptSecret('refresh-secret'),
      gdriveAccessTokenEnc: encryptSecret('valid-access'),
      gdriveTokenExpiresAt: new Date(Date.now() + 3600_000),
    });
    mockFilesGet
      .mockResolvedValueOnce({
        data: { id: 'file-123', mimeType: 'application/pdf', size: '13' },
      })
      .mockResolvedValueOnce({ data: Readable.from([Buffer.from('%PDF-1.4 data')]) });

    const provider = new GDriveStorageProvider();
    const result = await provider.downloadStream('file-123');
    expect(mockFilesGet).toHaveBeenLastCalledWith(
      { fileId: 'file-123', alt: 'media' },
      { responseType: 'stream' }
    );
    expect(result.mimeType).toBe('application/pdf');
    expect(result.size).toBe(13);
    expect(result.stream).toBeInstanceOf(ReadableStream);
    expect(await new Response(result.stream).text()).toBe('%PDF-1.4 data');
  });

  it('caches quota metrics into systemSettings on getQuota()', async () => {
    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    mockDbUpdate.mockReturnValue({ set: updateSet });

    mockSettingsRow({
      id: 'default',
      gdriveConnected: true,
      gdriveAccountEmail: 'arsip@instansi.go.id',
      gdriveRootFolder: '/e-Arsip',
      gdriveRefreshTokenEnc: encryptSecret('refresh-secret'),
      gdriveAccessTokenEnc: encryptSecret('valid-access'),
      gdriveTokenExpiresAt: new Date(Date.now() + 3600_000),
    });

    mockAboutGet.mockResolvedValueOnce({
      data: {
        storageQuota: {
          usage: '1073741824',
          limit: '16106127360',
        },
        user: {
          emailAddress: 'arsip@instansi.go.id',
        },
      },
    });

    const provider = new GDriveStorageProvider();
    const quota = await provider.getQuota();

    expect(quota.connected).toBe(true);
    expect(quota.accountEmail).toBe('arsip@instansi.go.id');
    expect(quota.rootFolder).toBe('/e-Arsip');
    expect(quota.usedBytes).toBe(1073741824);
    expect(quota.totalBytes).toBe(16106127360);
    expect(quota.percent).toBeCloseTo(6.67, 2);
    expect(quota.lastSyncedAt).toBeTruthy();

    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        gdriveQuotaUsedBytes: 1073741824,
        gdriveQuotaTotalBytes: 16106127360,
        gdriveAccountEmail: 'arsip@instansi.go.id',
      })
    );
  });

  it('switches storage provider via STORAGE_DRIVER env var', () => {
    delete process.env.STORAGE_DRIVER;
    expect(getStorageProvider()).toBeInstanceOf(LocalStorageProvider);

    process.env.STORAGE_DRIVER = 'local';
    expect(getStorageProvider()).toBeInstanceOf(LocalStorageProvider);

    process.env.STORAGE_DRIVER = 'gdrive';
    expect(getStorageProvider()).toBeInstanceOf(GDriveStorageProvider);

    process.env.STORAGE_DRIVER = 'invalid';
    expect(() => getStorageProvider()).toThrow();
  });
});
