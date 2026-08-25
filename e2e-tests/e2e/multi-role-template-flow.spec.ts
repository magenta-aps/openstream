import { test, expect, Page } from '@playwright/test';

// Set viewport size for the entire test suite
test.use({
  viewport: {
    width: 1920,
    height: 1080,
  },
});

test.describe.serial('Multi-Role Template & Content Pipeline', () => {
  let page: Page;

  // Shared unique identifiers across all stacked steps
  const uniqueId = Date.now().toString().slice(-5);
  const orgTemplateName = `Org Template ${uniqueId}`;
  const suborgTemplateName = `Suborg Template ${uniqueId}`;
  const slideshowName = `Test Slideshow ${uniqueId}`;
  const employeeEditedText = `suborg template edited by employee ${uniqueId}`;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  // Helper for Keycloak authentication
  async function login(username: string) {
    await page.goto('/e2e');
    
    // Fill credentials (works whether Keycloak pre-fills username or requires both)
    const usernameInput = page.getByRole('textbox', { name: /username/i });
    if (await usernameInput.isVisible()) {
      await usernameInput.fill(username);
    }
    
    await page.getByRole('textbox', { name: /password/i }).fill(username);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/.*\/e2e\/.*/);
  }

  // ---------------------------------------------------------------------------
  // STEP 1: Org Admin Creates Master Org Template
  // ---------------------------------------------------------------------------
  test('1. Org Admin creates and configures Master Org Template', async () => {
    await login('e2e_org_admin');

    // Navigate to Global Settings -> Templates
    await page.getByRole('button', { name: /Global Settings/i }).click();
    await page.getByRole('link', { name: /Templates/i }).click();

    // Create Template
    await page.getByRole('button', { name: /Add Template/i }).click();
    await page.getByRole('textbox', { name: 'Template name' }).fill(orgTemplateName);
    await page.getByRole('button', { name: /Create/i }).click();

    // GATE: Wait for editor canvas & title to finish loading
    const pageTitle = page.locator('#contentEngineTitle');
    await expect(pageTitle).toBeVisible();
    await expect(pageTitle).toContainText(uniqueId);

    // Add Text Element
    await page.getByRole('button', { name: 'text_fields' }).click();
    const defaultText = page.locator('.slide-canvas').getByText('Double click to edit text');
    await expect(defaultText).toBeVisible();
    await defaultText.dblclick();

    // Fill new text and safely blur Tiptap focus by clicking background
    const activeEditor = page.locator('.tiptap.ProseMirror.ProseMirror-focused');
    await activeEditor.press('ControlOrMeta+a');
    await activeEditor.fill('Textbox ');
    await page.locator('.slide-canvas').click();

    // Wait for autosave to complete before signing out
    await page.waitForTimeout(1000);

    // Sign out
    await page.getByRole('button', { name: /e2e_org_admin/i }).click();
    await page.getByRole('button', { name: /Sign Out/i }).click();

    // Wait for the logout redirect chain to settle before the next test navigates,
    // otherwise the next test's goto('/e2e') races the in-flight redirect and aborts.
    await page.getByRole('button', { name: /sign in/i }).waitFor({ state: 'visible', timeout: 15000 });
  });

  // ---------------------------------------------------------------------------
  // STEP 2: Suborg Admin Instantiates and Modifies Suborg Template
  // ---------------------------------------------------------------------------
  test('2. Suborg Admin inherits Org Template and modifies it', async () => {
    await login('e2e_suborg_admin');

    // Navigate to Suborg Settings
    await page.getByRole('button', { name: /Suborg Settings/i }).click();
    await page.getByRole('button', { name: /Add Template/i }).click();

    // Select the master Org Template created in Step 1
    await page.getByRole('cell', { name: orgTemplateName }).click();
    await page.getByRole('textbox', { name: 'Template name' }).fill(suborgTemplateName);
    await page.getByRole('button', { name: /Create/i }).click();

    // GATE: Wait for editor canvas & title to finish loading
    const pageTitle = page.locator('#contentEngineTitle');
    await expect(pageTitle).toBeVisible();
    await expect(pageTitle).toContainText(uniqueId);

    // Verify inherited text from Org Template is present
    const inheritedText = page.locator('.slide-canvas').getByRole('paragraph').filter({ hasText: 'Textbox ' });
    await expect(inheritedText).toBeVisible();
    await inheritedText.dblclick();

    const activeEditor = page.locator('.tiptap.ProseMirror.ProseMirror-focused');
    await activeEditor.press('ControlOrMeta+a');
    await activeEditor.fill('Edited suborg template to use by employee');
    await page.locator('.slide-canvas').click();

    // Wait for autosave to complete before signing out
    await page.waitForTimeout(1000);

    // Sign out
    await page.getByRole('button', { name: /e2e_suborg_admin/i }).click();
    await page.getByRole('button', { name: /Sign Out/i }).click();

    // Wait for the logout redirect chain to settle before the next test navigates,
    // otherwise the next test's goto('/e2e') races the in-flight redirect and aborts.
    await page.getByRole('button', { name: /sign in/i }).waitFor({ state: 'visible', timeout: 15000 });
  });

  // ---------------------------------------------------------------------------
  // STEP 3: Employee Uses Suborg Template in Slideshow & Publishes
  // ---------------------------------------------------------------------------
  test('3. Employee creates slideshow using Suborg Template and publishes', async () => {
    await login('e2e_employee_1');

    // Navigate to Content Creation
    await page.locator('a.nav-link', { hasText: 'Content' }).click();

    // The page's data fetches (categories/tags/slideshows) must resolve before
    // the "Add Content" click handler is attached, otherwise the click is a no-op.
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: /Add Content/i }).click();

    // Create Slideshow
    await page.getByRole('textbox', { name: 'Content title' }).fill(slideshowName);
    await page.getByRole('button', { name: /Create Content/i }).click();
    await page.getByRole('button', { name: /Open Slideshow/i }).click();

    // GATE: Wait for main Slideshow editor to load
    const pageTitle = page.locator('#contentEngineTitle');
    await expect(pageTitle).toBeVisible();

    // Pick the Suborg Template in the slide modal (its preview renders inside an
    // iframe, so select the template by its name cell instead of its canvas text)
    await page.getByRole('cell', { name: suborgTemplateName }).click();
    await page.getByLabel('Select template').getByRole('button', { name: /Add Slide/i }).click();

    // Verify inherited text from Suborg Template is present, then edit it
    const slideText = page.locator('.slide-canvas').getByRole('paragraph').filter({ hasText: 'Edited suborg template to use by employee' });
    await expect(slideText).toBeVisible();
    await slideText.dblclick();

    const activeEditor = page.locator('.tiptap.ProseMirror.ProseMirror-focused');
    await activeEditor.press('ControlOrMeta+a');
    await activeEditor.fill(employeeEditedText);
    await page.locator('.slide-canvas').click();

    // Wait for autosave to complete before publishing
    await page.waitForTimeout(1000);

    // Publish Slideshow to screens
    await page.locator('#publishNowBtn').click();

    // FINAL ASSERTION: Verify edited text is present on the published slide
    await expect(page.locator('.slide-canvas').getByRole('paragraph').filter({ hasText: employeeEditedText })).toBeVisible();
  });
});