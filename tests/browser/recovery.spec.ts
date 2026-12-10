import { expect, test, type Browser, type Page, type Request } from '@playwright/test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = 'demo-foundly';
const authOrigin = 'http://127.0.0.1:9099';
const databaseOrigin = 'http://127.0.0.1:8080';
const ownerEmail = 'browser-owner@example.test';
const finderEmail = 'browser-finder@example.test';
const password = 'Local Firebase browser fixture 123';
const landmarkId = 'browser-landmark';
const secret = 'A teal comet sewn inside the front pocket';

async function seedFixtures() {
  const app = initializeApp({ projectId }, 'browser-recovery-fixtures');
  try {
    await Promise.all([
      getAuth(app).createUser({ uid: 'browser-owner', email: ownerEmail, password, emailVerified: true }),
      getAuth(app).createUser({ uid: 'browser-finder', email: finderEmail, password, emailVerified: true }),
      getFirestore(app).doc('collectionPoints/' + landmarkId).set({
        name: 'Synthetic library desk', type: 'security_desk', address: 'Synthetic library',
        hours: '09:00–17:00', contact: 'fixture@example.test', lat: 37.85, lng: -122.25,
      }),
    ]);
  } finally {
    await deleteApp(app);
  }
}

async function openIsolatedContext(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block', timezoneId: 'UTC' });
  const allowed = new Set([baseURL, authOrigin, databaseOrigin]);
  await context.route('**/*', (route) => allowed.has(new URL(route.request().url()).origin)
    ? route.continue()
    : route.abort());
  return context;
}

async function signIn(page: Page, kind: 'lost' | 'found', email: string) {
  await page.goto('/report/' + kind);
  await expect(page.getByRole('heading', { name: 'Sign in to file a report' })).toBeVisible();
  await page.evaluate(async ({ email, password }) => {
    // The fixture is served only by Vite in the emulator suite. It uses the application's Firebase Auth instance.
    const fixtureURL = '/tests/browser/localSignIn.ts';
    const { signInFixture } = await import(fixtureURL);
    await signInFixture(email, password);
  }, { email, password });
  await expect(page.getByRole('textbox', { name: /item title/i })).toBeVisible();
}

async function submitReport(page: Page, kind: 'lost' | 'found', timestamp: string) {
  const description = 'Browser private draft for ' + kind;
  const draftRequests: string[] = [];
  function recordDraftRequest(request: Request) {
    const payload = request.postData() ?? '';
    if (payload.includes(description) || payload.includes(secret) || new URL(request.url()).pathname === '/api/agent/preview') {
      draftRequests.push(new URL(request.url()).pathname);
    }
  }

  page.on('request', recordDraftRequest);
  try {
    if (kind === 'found') {
      const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 4, height: 4 } });
      await page.locator('input[type=file]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: photo });
      await expect(page.getByRole('img', { name: 'Upload 1', exact: true })).toBeVisible();
    }
    await page.getByRole('textbox', { name: /item title/i }).fill('Blue canvas bag');
    await page.getByRole('textbox', { name: /description/i }).fill(description);
    await page.getByRole('textbox', { name: /^colors/i }).fill('Blue');
    await page.getByRole('textbox', { name: /^material/i }).fill('Canvas');
    await page.getByRole('button', { name: 'Next: Location & Time' }).click();
    await page.getByRole('combobox', { name: 'Nearby landmark' }).selectOption(landmarkId);
    await page.locator('input[type=datetime-local]').fill(timestamp);
    await page.getByRole('button', { name: 'Next: Review & Private Clues' }).click();
    if (kind === 'found') await page.getByRole('textbox', { name: /private verification clues/i }).fill(secret);
    await expect(page.getByRole('button', { name: 'Submit report' })).toBeEnabled();
  } finally {
    page.off('request', recordDraftRequest);
  }
  expect(draftRequests, 'private draft data should stay in the form until submission').toEqual([]);

  await page.getByRole('button', { name: 'Submit report' }).click();
  await expect(page).toHaveURL(/\/cases\/[a-zA-Z0-9_-]+$/);
  return new URL(page.url()).pathname;
}

test('two authenticated browser sessions complete a private recovery that survives reload', async ({ browser, baseURL }) => {
  await seedFixtures();
  const [ownerContext, finderContext] = await Promise.all([
    openIsolatedContext(browser, baseURL!), openIsolatedContext(browser, baseURL!),
  ]);
  try {
    const [owner, finder] = await Promise.all([ownerContext.newPage(), finderContext.newPage()]);
    await test.step('Sign in as two verified fixture accounts against the Auth emulator', async () => {
      await signIn(owner, 'lost', ownerEmail);
      await signIn(finder, 'found', finderEmail);
    });

    const now = Date.now();
    const [lostTime, foundTime] = [60, 30].map((minutes) => new Date(now - minutes * 60_000).toISOString().slice(0, 16));
    const lostPath = await submitReport(owner, 'lost', lostTime);
    const foundPath = await submitReport(finder, 'found', foundTime);

    await test.step('Show the recovered report photo only to its reporter', async () => {
      await finder.getByRole('button', { name: 'View my original report' }).click();
      await finder.getByRole('button', { name: 'Photo 1', exact: true }).click();
      await expect(finder.getByRole('img', { name: 'Your private uploaded photo 1' })).toBeVisible();
      await owner.goto(foundPath);
      await expect(owner.getByRole('heading', { name: /Found bag/i })).toBeVisible();
      await expect(owner.getByRole('button', { name: 'View my original report' })).toHaveCount(0);
      await expect(owner.getByText('Browser private draft for found', { exact: true })).toHaveCount(0);
    });

    await test.step('Verify the suggested match and share the owner-only PIN at pickup', async () => {
      await owner.goto(lostPath);
      await owner.getByRole('button', { name: 'Verify ownership' }).click();
      await owner.getByRole('textbox', { name: /identifying detail/i }).fill(secret);
      await owner.getByRole('button', { name: 'Check my answer' }).click();
      await expect(owner.getByRole('heading', { name: 'Safe handoff' })).toBeVisible();
      const pickup = owner.getByText(/^Pickup PIN \d{6}$/);
      await expect(pickup).toBeVisible();
      const pin = (await pickup.textContent())?.match(/\d{6}$/)?.[0];
      expect(pin).toBeTruthy();

      await finder.reload();
      await finder.getByRole('button', { name: /open (safe )?handoff/i }).first().click();
      await expect(finder.getByRole('heading', { name: 'Safe handoff' })).toBeVisible();
      await expect(finder.getByText(/^Pickup PIN \d{6}$/)).toHaveCount(0);
      await owner.getByRole('button', { name: 'Confirm receipt' }).click();
      await expect(owner.getByText('Owner confirmed receipt')).toBeVisible();
      await finder.getByRole('textbox', { name: 'Pickup PIN or scanned QR code' }).fill(pin!);
      await finder.getByRole('button', { name: 'Confirm delivery' }).click();
    });

    await test.step('Reload both sessions and verify the handoff and reports stay closed', async () => {
      await Promise.all([owner.reload(), finder.reload()]);
      for (const page of [owner, finder]) {
        await expect(page.getByText('Handoff completed. Both reports are closed.')).toBeVisible();
      }
      await Promise.all([owner.goto(lostPath), finder.goto(foundPath)]);
      await expect(owner.getByText('Status: closed', { exact: true })).toBeVisible();
      await expect(finder.getByText('Status: closed', { exact: true })).toBeVisible();
    });
  } finally {
    await Promise.all([ownerContext.close(), finderContext.close()]);
  }
});
