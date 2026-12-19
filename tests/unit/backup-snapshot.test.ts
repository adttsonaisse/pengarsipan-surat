import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { Database } from "@/db";
import {
  auditLogs,
  backupJobs,
  departments,
  dispositionRecipients,
  dispositions,
  fileAssets,
  jobLocks,
  letterCategories,
  letters,
  sessions,
  users,
} from "@/db/schema";

vi.mock("@/lib/audit", () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));
vi.mock("@/lib/notifications/service", () => ({
  notifyAdminsBackupFailed: vi.fn(async () => undefined),
}));

import {
  BackupInProgressError,
  BackupValidationError,
  runBackupJob,
} from "@/lib/backup/engine";
import {
  createSnapshot,
  resolveTableOrder,
  restoreSnapshot,
} from "@/lib/backup/snapshot";
import type { StorageProvider } from "@/lib/storage/types";
import { createTestDb } from "../support/test-db";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const USER2_ID = "22222222-2222-4222-8222-222222222222";
const DEPT_ID = "55555555-5555-4555-8555-555555555555";
const CAT_ID = "66666666-6666-4666-8666-666666666666";
const FILE_ID = "77777777-7777-4777-8777-777777777777";
const LETTER_ID = "88888888-8888-4888-8888-888888888888";
const DISP_ID = "99999999-9999-4999-8999-999999999999";

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let db: Database;

beforeEach(async () => {
  ctx = await createTestDb();
  db = ctx.db;
});
afterEach(async () => {
  await ctx.cleanup();
});

async function seed(): Promise<void> {
  const at = new Date("2026-12-18T02:30:15.123Z");
  await db.insert(departments).values({
    id: DEPT_ID,
    name: "Kepegawaian",
    picName: "Siti",
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(users).values({
    id: ADMIN_ID,
    fullName: "Administrator",
    email: "admin@instansi.go.id",
    passwordHash: "hash",
    jobTitle: "Admin",
    role: "ADMIN",
    departmentId: DEPT_ID,
    isActive: true,
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(letterCategories).values({
    id: CAT_ID,
    name: "Undangan",
    normalizedName: "undangan",
    createdAt: at,
  });
  await db.insert(fileAssets).values({
    id: FILE_ID,
    originalFilename: "a.pdf",
    mimeType: "application/pdf",
    originalSizeBytes: 10,
    storedSizeBytes: 8,
    isCompressed: true,
    storageDriver: "LOCAL",
    storageKey: "k",
    storagePath: "/k",
    status: "ATTACHED",
    uploadedBy: ADMIN_ID,
    uploadedAt: at,
  });
  await db.insert(letters).values({
    id: LETTER_ID,
    letterType: "MASUK",
    letterNumber: "001/X",
    title: 'Surat "uji" \u00e9\u4e2d',
    categoryId: CAT_ID,
    senderOrRecipient: "Dinas",
    letterDate: "2026-12-17",
    recordedAt: at,
    notes: null,
    fileAssetId: FILE_ID,
    createdBy: ADMIN_ID,
    updatedAt: at,
    deletedAt: null,
  });
  await db.insert(dispositions).values({
    id: DISP_ID,
    letterId: LETTER_ID,
    senderUserId: ADMIN_ID,
    instruction: "Tindak lanjuti",
    dueDate: "2026-12-30",
    createdAt: at,
  });
  await db.insert(dispositionRecipients).values({
    dispositionId: DISP_ID,
    departmentId: DEPT_ID,
    status: "DIPROSES",
    followUpNote: null,
    readAt: at,
    completedAt: null,
    updatedBy: ADMIN_ID,
    updatedAt: at,
  });
  await db.insert(auditLogs).values({
    actorUserId: ADMIN_ID,
    action: "X",
    entityType: "letter",
    entityId: LETTER_ID,
    metadata: { nested: { a: [1, 2, { b: null }] }, text: "ok" },
    createdAt: at,
  });
}

async function readTables(buffer: Buffer): Promise<Record<string, unknown[]>> {
  return JSON.parse(gunzipSync(buffer).toString("utf8")).tables;
}

async function dump(database: Database) {
  return {
    users: await database.select().from(users),
    letters: await database.select().from(letters),
    files: await database.select().from(fileAssets),
    recipients: await database.select().from(dispositionRecipients),
    audit: await database.select().from(auditLogs),
  };
}

function snapshotOf(payload: unknown): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(payload)));
}

describe("snapshot format", () => {
  it("writes gzip JSON with format, version, createdAt and every table except job_locks/sessions", async () => {
    await seed();
    await db.insert(sessions).values({
      userId: ADMIN_ID,
      tokenHash: "t",
      expiresAt: new Date(Date.now() + 1000),
    });
    await acquire();
    const parsed = JSON.parse(
      gunzipSync(await createSnapshot(db)).toString("utf8"),
    );
    expect(parsed.format).toBe("earsip-snapshot");
    expect(parsed.version).toBe(1);
    expect(new Date(parsed.createdAt).toISOString()).toBe(parsed.createdAt);
    expect(Object.keys(parsed.tables).sort()).toEqual(
      [
        "audit_logs",
        "backup_jobs",
        "departments",
        "disposition_recipients",
        "dispositions",
        "document_types",
        "file_assets",
        "letter_categories",
        "letters",
        "notifications",
        "other_documents",
        "system_settings",
        "users",
      ].sort(),
    );
    expect(parsed.tables.sessions).toBeUndefined();
    expect(parsed.tables.job_locks).toBeUndefined();
  });

  async function acquire() {
    await db.insert(jobLocks).values({
      name: "backup",
      token: "x",
      acquiredAt: new Date(),
      expiresAt: new Date(Date.now() + 1000),
    });
  }

  it("has an acyclic FK order (parents before children) so restore needs no deferred constraints", () => {
    const names = resolveTableOrder().map((t) => t.name);
    expect(names.indexOf("departments")).toBeLessThan(names.indexOf("users"));
    expect(names.indexOf("users")).toBeLessThan(names.indexOf("file_assets"));
    expect(names.indexOf("letters")).toBeLessThan(
      names.indexOf("dispositions"),
    );
    expect(names.indexOf("dispositions")).toBeLessThan(
      names.indexOf("disposition_recipients"),
    );
  });
});

describe("restoreSnapshot", () => {
  it("round-trips ids, Dates, booleans and JSON after the data was mutated", async () => {
    await seed();
    const before = await dump(db);
    const snapshot = await createSnapshot(db);

    await db.delete(dispositionRecipients);
    await db.delete(dispositions);
    await db.delete(letters);
    await db.insert(users).values({
      id: USER2_ID,
      fullName: "Baru",
      email: "baru@x.id",
      passwordHash: "h",
      jobTitle: "Staf",
      role: "STAF_TU",
    });
    await db
      .update(users)
      .set({ isActive: false })
      .where(eq(users.id, ADMIN_ID));

    await restoreSnapshot(db, snapshot);

    const after = await dump(db);
    expect(after).toEqual(before);
    expect(after.audit[0].metadata).toEqual({
      nested: { a: [1, 2, { b: null }] },
      text: "ok",
    });
    expect(after.users[0].createdAt).toBeInstanceOf(Date);
    expect(after.users[0].createdAt.toISOString()).toBe(
      "2026-12-18T02:30:15.123Z",
    );
    expect(after.files[0].isCompressed).toBe(true);
    expect(await db.select().from(users).where(eq(users.id, USER2_ID))).toEqual(
      [],
    );
  });

  it("keeps sessions (and job locks) of users that still exist after the restore", async () => {
    await seed();
    const snapshot = await createSnapshot(db);
    await db.insert(users).values({
      id: USER2_ID,
      fullName: "Baru",
      email: "baru@x.id",
      passwordHash: "h",
      jobTitle: "Staf",
      role: "STAF_TU",
    });
    await db.insert(sessions).values([
      {
        userId: ADMIN_ID,
        tokenHash: "a",
        expiresAt: new Date(Date.now() + 5000),
      },
      {
        userId: USER2_ID,
        tokenHash: "b",
        expiresAt: new Date(Date.now() + 5000),
      },
    ]);

    await restoreSnapshot(db, snapshot);

    const rows = await db.select().from(sessions);
    expect(rows.map((r) => r.tokenHash)).toEqual(["a"]);
  });

  it("does not depend on the users -> sessions FK cascade (foreign_keys = OFF)", async () => {
    await seed();
    const snapshot = await createSnapshot(db);
    await db.insert(sessions).values({
      userId: ADMIN_ID,
      tokenHash: "a",
      expiresAt: new Date(Date.now() + 5000),
    });

    // The primary connection is the one the next transaction borrows.
    await db.$client.execute("PRAGMA foreign_keys = OFF");
    const probe = await db.$client.transaction("write");
    const fk = await probe.execute("PRAGMA foreign_keys");
    await probe.rollback();
    probe.close();
    expect(Number(fk.rows[0].foreign_keys)).toBe(0);
    await db.$client.execute("PRAGMA foreign_keys = OFF");

    await restoreSnapshot(db, snapshot);

    const rows = await db.select().from(sessions);
    expect(rows.map((r) => r.tokenHash)).toEqual(["a"]);
  });

  it("creates the same snapshot through the remote read-transaction path", async () => {
    await seed();
    const real = db.$client;
    const remoteLike = {
      $client: { protocol: "https", transaction: (m: "read") => real.transaction(m) },
    } as unknown as Database;
    const viaRead = JSON.parse(gunzipSync(await createSnapshot(remoteLike)).toString());
    const viaTx = JSON.parse(gunzipSync(await createSnapshot(db)).toString());
    expect(viaRead.tables).toEqual(viaTx.tables);
  });

  it("rejects when a later table has a NOT NULL violation and leaves the database untouched (Review Focus #2)", async () => {
    await seed();
    const original = await createSnapshot(db);
    const tables = await readTables(original);
    const bad = JSON.parse(gunzipSync(original).toString("utf8"));
    bad.tables.letters[0].title = null;
    expect(Object.keys(tables).indexOf("letters")).toBeGreaterThan(0);

    await db.insert(users).values({
      id: USER2_ID,
      fullName: "Baru",
      email: "baru@x.id",
      passwordHash: "h",
      jobTitle: "Staf",
      role: "STAF_TU",
    });
    const before = await readTables(await createSnapshot(db));

    await expect(restoreSnapshot(db, snapshotOf(bad))).rejects.toBeInstanceOf(
      BackupValidationError,
    );
    expect(await readTables(await createSnapshot(db))).toEqual(before);
  });

  it("rolls back the whole transaction on a mid-way database error (dangling FK) and leaves the database untouched", async () => {
    await seed();
    const parsed = JSON.parse(
      gunzipSync(await createSnapshot(db)).toString("utf8"),
    );
    await db.insert(users).values({
      id: USER2_ID,
      fullName: "Baru",
      email: "baru@x.id",
      passwordHash: "h",
      jobTitle: "Staf",
      role: "STAF_TU",
    });
    const before = await readTables(await createSnapshot(db));

    // Well-formed row, but it references a letter that does not exist: only SQLite can catch it.
    parsed.tables.dispositions[0].letter_id =
      "deadbeef-dead-4bee-8fed-deadbeefdead";
    await expect(restoreSnapshot(db, snapshotOf(parsed))).rejects.toThrow();

    expect(await readTables(await createSnapshot(db))).toEqual(before);
  });

  it("rejects enum values and wrong column shapes that the database no longer enforces", async () => {
    await seed();
    const original = JSON.parse(
      gunzipSync(await createSnapshot(db)).toString("utf8"),
    );
    const before = await readTables(await createSnapshot(db));

    const badRole = structuredClone(original);
    badRole.tables.users[0].role = "SUPERADMIN";
    const badStatus = structuredClone(original);
    badStatus.tables.disposition_recipients[0].status = "LAIN";
    const badBool = structuredClone(original);
    badBool.tables.users[0].is_active = 2;
    const badDate = structuredClone(original);
    badDate.tables.users[0].created_at = "kemarin";
    const badJson = structuredClone(original);
    badJson.tables.audit_logs[0].metadata = "{not json";
    const missingTable = structuredClone(original);
    delete missingTable.tables.letters;
    const unknownTable = structuredClone(original);
    unknownTable.tables.sessions = [];
    const unknownColumn = structuredClone(original);
    unknownColumn.tables.users[0].extra = 1;

    for (const bad of [
      badRole,
      badStatus,
      badBool,
      badDate,
      badJson,
      missingTable,
      unknownTable,
      unknownColumn,
    ]) {
      await expect(restoreSnapshot(db, snapshotOf(bad))).rejects.toBeInstanceOf(
        BackupValidationError,
      );
    }
    expect(await readTables(await createSnapshot(db))).toEqual(before);
  });

  it("inserts more rows than fit in one statement", async () => {
    await seed();
    const parsed = JSON.parse(
      gunzipSync(await createSnapshot(db)).toString("utf8"),
    );
    const template = parsed.tables.audit_logs[0];
    parsed.tables.audit_logs = Array.from({ length: 450 }, (_, i) => ({
      ...template,
      id: crypto.randomUUID(),
      entity_id: `e-${i}`,
    }));
    await restoreSnapshot(db, snapshotOf(parsed));
    expect(await db.select().from(auditLogs)).toHaveLength(450);
  });

  it.each([
    ["gzip of {}", gzipSync(Buffer.from("{}"))],
    [
      "wrong version",
      snapshotOf({ format: "earsip-snapshot", version: 2, tables: {} }),
    ],
    ["wrong format", snapshotOf({ format: "other", version: 1, tables: {} })],
    ["not gzip", Buffer.from("plain text")],
    ["gzip of non-JSON", gzipSync(Buffer.from("nope"))],
  ])(
    "rejects bad input (%s) with BackupValidationError",
    async (_name, buffer) => {
      await seed();
      await expect(restoreSnapshot(db, buffer)).rejects.toThrow(
        new BackupValidationError("Format file backup tidak valid"),
      );
      expect((await db.select().from(users)).length).toBe(1);
    },
  );
});

describe("backup lock (Review Focus #1)", () => {
  function slowStorage(): StorageProvider {
    return {
      driver: "LOCAL",
      upload: vi.fn(async ({ filename }) => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return {
          storageKey: `backups/${filename}`,
          storagePath: `/${filename}`,
        };
      }),
      download: vi.fn(),
      delete: vi.fn(),
      getQuota: vi.fn(),
    } as unknown as StorageProvider;
  }

  it("lets exactly one of two concurrent runBackupJob calls win and releases the lock afterwards", async () => {
    const storage = slowStorage();
    const results = await Promise.allSettled([
      runBackupJob({
        triggerType: "MANUAL",
        actorUserId: null,
        deps: { db, storage },
      }),
      runBackupJob({
        triggerType: "MANUAL",
        actorUserId: null,
        deps: { db, storage },
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(BackupInProgressError);
    expect(await db.select().from(jobLocks)).toEqual([]);
    expect(await db.select().from(backupJobs)).toHaveLength(1);
  });

  it("releases the lock when the backup itself fails", async () => {
    const storage = slowStorage();
    (storage.upload as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("boom"),
    );
    const job = await runBackupJob({
      triggerType: "MANUAL",
      deps: { db, storage },
    });
    expect(job.status).toBe("GAGAL");
    expect(await db.select().from(jobLocks)).toEqual([]);
  });
});
