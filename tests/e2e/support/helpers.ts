import path from 'node:path';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { E2E_PASSWORD } from './env';

export const FIXTURE_PDF = path.resolve(__dirname, '../fixtures/sample.pdf');
export const FIXTURE_JPG = path.resolve(__dirname, '../fixtures/sample.jpg');

export const ACCOUNTS = {
  admin: 'admin@instansi.go.id',
  staf: 'rina.tu@instansi.go.id',
  pimpinan: 'pimpinan@instansi.go.id',
  bagian: 'kepegawaian@instansi.go.id',
} as const;

/** Signs in through the real login form. */
export async function login(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata Sandi', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole('navigation', { name: 'Menu Utama' })).toBeVisible();
}

/** Opens a fresh, isolated browser context (own cookies) signed in as `email`. */
export async function openSession(
  browser: Browser,
  email: string
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, email);
  return { context, page };
}
