import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  ACCOUNTS,
  FIXTURE_JPG,
  FIXTURE_PDF,
  login,
  openSession,
} from './support/helpers';

const LETTER = {
  number: '001/E2E/XII/2026',
  title: 'Undangan Rapat Koordinasi E2E',
  sender: 'Sekretariat Daerah E2E',
  category: 'Memo Pimpinan',
};

// TC-005 creates the Surat Masuk that TC-006 (disposisi) and the TC-008 export
// operate on, so these three journeys form one ordered chain (serial: a failure
// skips the dependants instead of producing misleading cascades).
test.describe.serial('Surat Masuk journey (TC-005, TC-006, TC-008 export)', () => {
  test('TC-005 upload -> create letter -> inline category -> Arsip Surat & Dashboard', async ({
    page,
  }) => {
    await login(page, ACCOUNTS.staf);

    // Header Upload -> modal
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Upload Dokumen' });
    await expect(modal).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles(FIXTURE_PDF);
    await expect(modal.getByText(/Berhasil diunggah/)).toBeVisible();

    await modal.getByRole('button', { name: 'Arsip Surat', exact: true }).click();
    await modal.getByRole('button', { name: 'Lanjut isi detail' }).click();

    await expect(page).toHaveURL(/\/arsip-surat/);
    const drawer = page.getByRole('dialog', { name: 'Tambah Arsip Surat' });
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: 'Surat Masuk', exact: true }).click();
    await drawer.getByLabel('Nomor Surat').fill(LETTER.number);
    await drawer.getByLabel('Judul / Perihal').fill(LETTER.title);
    await drawer.getByLabel('Pengirim').fill(LETTER.sender);

    // Add a category inline: the half-filled form must survive.
    await drawer.getByRole('button', { name: 'Kategori', exact: true }).click();
    const categoryModal = page.getByRole('dialog', { name: 'Tambah Kategori' });
    await categoryModal.getByLabel('Nama Kategori').fill(LETTER.category);
    await categoryModal.getByRole('button', { name: 'Simpan Kategori' }).click();
    await expect(categoryModal).toBeHidden();

    await expect(drawer.getByLabel('Nomor Surat')).toHaveValue(LETTER.number);
    await expect(drawer.getByLabel('Judul / Perihal')).toHaveValue(LETTER.title);
    await expect(drawer.getByLabel('Pengirim')).toHaveValue(LETTER.sender);
    await expect(
      drawer.getByRole('option', { name: LETTER.category })
    ).toHaveCount(1);
    await drawer
      .getByLabel('Kategori', { exact: false })
      .and(page.locator('select'))
      .selectOption({ label: LETTER.category });

    await drawer.getByRole('button', { name: 'Simpan Arsip' }).click();
    await expect(drawer).toBeHidden();

    // Arsip Surat (Surat Masuk tab) lists the new letter with its category
    await page.goto('/arsip-surat');
    const row = page.getByRole('row').filter({ hasText: LETTER.number });
    await expect(row).toBeVisible();
    await expect(row).toContainText(LETTER.title);
    await expect(row).toContainText(LETTER.category);

    // Dashboard "Surat Terakhir Disimpan" shows it as the latest Surat Masuk
    await page.goto('/');
    const latest = page.locator('section[aria-labelledby="latest-letters-heading"]');
    await expect(
      latest.getByRole('heading', { name: 'Surat Terakhir Disimpan' })
    ).toBeVisible();
    await expect(latest.getByText('Surat Masuk', { exact: true })).toBeVisible();
    await expect(latest.getByText(LETTER.title)).toBeVisible();
  });

  test('TC-006 detail -> multi-recipient disposisi -> status & follow-up update', async ({
    browser,
  }) => {
    // --- Pimpinan sends a disposisi to Bagian Kepegawaian ---
    const pimpinan = await openSession(browser, ACCOUNTS.pimpinan);
    try {
      const p = pimpinan.page;
      await p.goto('/arsip-surat');
      await p.getByRole('button', { name: `Lihat ${LETTER.title}` }).click();
      const detail = p.getByRole('dialog', { name: LETTER.title });
      await expect(detail).toBeVisible();
      await detail.getByRole('button', { name: 'Disposisi', exact: true }).click();

      const modal = p.getByRole('dialog', { name: /Disposisi/ }).last();
      await modal.getByRole('combobox').click();
      await modal
        .getByRole('option', { name: /Bagian Kepegawaian/ })
        .click();
      // close the still-open recipient listbox (it overlays the instruction chips)
      await modal.getByRole('heading', { name: 'Kirim Disposisi Surat' }).click();
      await expect(modal.getByRole('listbox')).toBeHidden();
      await modal.getByRole('button', { name: '+ Tindak lanjuti' }).click();
      await modal.getByRole('button', { name: 'Kirim Disposisi' }).click();
      await expect(
        p.getByText('Disposisi berhasil dikirim', { exact: false })
      ).toBeVisible();
    } finally {
      await pimpinan.context.close();
    }

    // --- Bagian Kepegawaian receives it ---
    const bagian = await openSession(browser, ACCOUNTS.bagian);
    try {
      const b = bagian.page;
      await b.goto('/');

      const sidebarLink = b
        .getByRole('navigation', { name: 'Menu Utama' })
        .getByRole('link', { name: /Disposisi/ });
      await expect(sidebarLink).toContainText('1');

      const bell = b.getByRole('button', { name: 'Notifikasi' });
      await expect(bell.getByLabel('1 notifikasi belum dibaca')).toBeVisible();
      await bell.click();
      const panel = b.getByRole('dialog', { name: 'Panel notifikasi' });
      await expect(panel.getByText(`Disposisi baru: ${LETTER.number}`)).toBeVisible();
      await bell.click();

      await sidebarLink.click();
      await expect(b).toHaveURL(/\/disposisi/);
      const row = b.getByRole('row').filter({ hasText: LETTER.number });
      await expect(row).toBeVisible();
      await expect(row).toHaveCSS('background-color', 'rgb(255, 252, 252)');

      await row.getByRole('button', { name: /Buka disposisi/ }).click();
      const drawer = b.getByRole('dialog', {
        name: /./,
      }).filter({ hasText: 'Status Tindak Lanjut' });
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: 'Selesai', exact: true }).click();
      await drawer
        .getByLabel('Catatan Tindak Lanjut')
        .fill('Sudah ditindaklanjuti oleh Bagian Kepegawaian (E2E).');
      await drawer.getByRole('button', { name: 'Simpan Tindak Lanjut' }).click();
      await expect(
        b.getByText('Tindak lanjut disposisi berhasil disimpan')
      ).toBeVisible();

      // Status is reflected on /disposisi ...
      await b.goto('/disposisi');
      await expect(
        b.getByRole('row').filter({ hasText: LETTER.number })
      ).toContainText('Selesai');

      // ... and on Arsip Surat (aggregated disposition column)
      await b.goto('/arsip-surat');
      await expect(
        b.getByRole('row').filter({ hasText: LETTER.number })
      ).toContainText('Selesai');
    } finally {
      await bagian.context.close();
    }
  });

  test('TC-008 Excel export from /arsip-surat', async ({ page }, testInfo) => {
    await login(page, ACCOUNTS.staf);
    await page.goto('/arsip-surat');
    await expect(
      page.getByRole('row').filter({ hasText: LETTER.number })
    ).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Ekspor Excel' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.xlsx$/i);
    const saved = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(saved);
    const bytes = await readFile(saved);
    expect(bytes.length).toBeGreaterThan(0);
    // .xlsx is a zip container
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  });
});

test('TC-007 Dokumen Lain creatable combobox & filter chips', async ({ page }) => {
  const docTitle = 'Kajian Teknis Jaringan E2E';
  await login(page, ACCOUNTS.staf);
  await page.goto('/dokumen-lain');

  await page.getByRole('button', { name: 'Tambah Dokumen', exact: true }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Tambah Dokumen Lain' });
  await expect(drawer).toBeVisible();

  await drawer.getByLabel('Judul Dokumen').fill(docTitle);

  const combobox = drawer.getByRole('combobox');
  await combobox.fill('Kajian Teknis');
  await page
    .getByRole('option', { name: '+ Tambah jenis “Kajian Teknis”' })
    .click();
  await expect(combobox).toHaveValue('Kajian Teknis');

  await drawer.locator('input[type="file"]').setInputFiles(FIXTURE_JPG);
  await expect(drawer.getByLabel('File siap dilampirkan')).toBeVisible();

  await drawer.getByRole('button', { name: 'Simpan Dokumen' }).click();
  await expect(drawer).toBeHidden();

  // The new type becomes a filter chip with count 1
  const chip = page.getByRole('button', { name: /^Kajian Teknis\s*1$/ });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');

  const rows = page.getByRole('row').filter({ hasText: docTitle });
  await expect(rows).toHaveCount(1);

  // Preview in the detail drawer
  await page.getByRole('button', { name: `Lihat ${docTitle}` }).click();
  const detail = page.getByRole('dialog', { name: docTitle });
  await expect(detail).toBeVisible();
  await expect(detail.getByAltText('Pratinjau sample.jpg')).toBeVisible();
});

test('TC-008 & AC-014.1 dynamic upload limit + manual backup', async ({ page }) => {
  await login(page, ACCOUNTS.admin);
  await page.goto('/pengaturan');

  const limit = page.locator('#max-upload-size-input');
  await limit.fill('15');
  await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(page.getByText(/berhasil disimpan/i).first()).toBeVisible();

  // The limit is persisted and applied by the upload modal (AC-014.1)
  await page.reload();
  await expect(page.locator('#max-upload-size-input')).toHaveValue('15');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Upload Dokumen' });
  await expect(modal.getByText('15 MB')).toBeVisible();
  await modal.getByRole('button', { name: 'Tutup modal upload' }).click();

  // Manual backup
  await page.getByRole('button', { name: 'Backup sekarang' }).click();
  await expect(page.getByRole('heading', { name: 'Riwayat backup' })).toBeVisible();
  const manualRow = page
    .getByRole('listitem')
    .filter({ hasText: 'Manual' })
    .filter({ has: page.getByRole('button', { name: 'Restore' }) })
    .first();
  await expect(manualRow).toBeVisible({ timeout: 60_000 });
  await expect(manualRow.getByRole('img', { name: 'Berhasil' })).toBeVisible({
    timeout: 60_000,
  });
});
