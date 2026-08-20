import { test, expect } from '@playwright/test';

test('Create org template, suborg template, and use in slideshow', async ({ page }) => {
  // 1. Generate unique names for this specific test run
  const uniqueId = Date.now().toString().slice(-5);
  const orgTemplateName = `Org Template ${uniqueId}`;
  const suborgTemplateName = `Suborg Template ${uniqueId}`;
  const slideshowName = `Test Slideshow ${uniqueId}`;

  const pageTitle = page.locator('#contentEngineTitle');

  // 2. Login Flow (Handling the Keycloak redirect dynamically)
  await page.goto('/e2e');
  await page.getByRole('textbox', { name: /username/i }).fill('e2e_org_admin');
  await page.getByRole('textbox', { name: /password/i }).fill('e2e_org_admin');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/.*\/e2e\/.*/);

  // 3. Navigate to Global Settings -> Templates
  await page.getByRole('button', { name: /Global Settings/i }).click();
  await page.getByRole('link', { name: /Templates/i }).click();

  // 4. Create Org Template
  await page.getByRole('button', { name: /Add Template/i }).click();
  await page.getByRole('textbox', { name: 'Template name' }).fill(orgTemplateName);
  await page.getByRole('button', { name: /Create/i }).click();

  // 5. Edit Org Template (Add Text Element)
  // GATE 1: Wait for Org Template editor canvas to mount and set title
  await expect(pageTitle).toBeVisible();
  await expect(pageTitle).toContainText(uniqueId);

  await page.getByRole('button', { name: 'text_fields' }).click();
  const defaultText = page.locator('.slide-canvas').getByText('Double click to edit text');
  await expect(defaultText).toBeVisible();
  await defaultText.dblclick();

  await page.getByRole('textbox').press('ControlOrMeta+a');
  await page.getByRole('textbox').fill(orgTemplateName);
  await page.locator('.slide-canvas').click();

  // Wait for autosave to complete before navigating away
  await page.waitForTimeout(1000);

  // 6. Navigate to Suborg Settings -> Templates
  await page.getByRole('link', { name: /Global/i }).click();
  await page.getByRole('button', { name: /Suborg Settings/i }).click();
  await page.getByRole('button', { name: /Add Template/i }).click();

  // 7. Create Suborg Template from Org Template
  const orgTemplateCell = page.getByRole('cell', { name: orgTemplateName });
  await expect(orgTemplateCell).toBeVisible();
  await orgTemplateCell.click();

  await page.getByRole('textbox', { name: 'Template name' }).fill(suborgTemplateName);
  await page.getByRole('button', { name: /Create/i }).click();

  // 8. Edit Suborg Template
  // GATE 2: Wait for Suborg Template editor canvas to mount and set title
  await expect(pageTitle).toBeVisible();
  await expect(pageTitle).toContainText(uniqueId);

  const suborgCanvasText = page.locator('.slide-canvas').getByText(orgTemplateName);
  await expect(suborgCanvasText).toBeVisible();
  await suborgCanvasText.dblclick();

  await page.getByRole('textbox').press('ControlOrMeta+a');
  await page.getByRole('textbox').fill(suborgTemplateName);
  await page.locator('.slide-canvas').click();

  // Wait for autosave to complete
  await page.waitForTimeout(1000);

  // 9. Navigate to Branch Content
  await page.getByRole('link', { name: /Demo/i }).click();
  await page.getByRole('button', { name: /Select/i }).click();
  await page.getByRole('link', { name: /Create new content/i }).click();

  // 10. Create Slideshow
  await page.getByRole('textbox', { name: 'Content title' }).fill(slideshowName);
  await page.getByRole('button', { name: /Create Content/i }).click();
  await page.getByRole('button', { name: /Open Slideshow/i }).click();

  // GATE 3: Wait for main Slideshow editor workspace to fully load
  await expect(pageTitle).toBeVisible();

  // 11. Add Slide using Suborg Template
  const suborgTemplateCell = page.getByRole('cell', { name: suborgTemplateName }).first();
  await expect(suborgTemplateCell).toBeVisible();
  await suborgTemplateCell.click();

  const addSlideBtn = page.getByLabel('Select template').getByRole('button', { name: /Add Slide/i });
  await expect(addSlideBtn).toBeEnabled();
  await addSlideBtn.click();

  // 12. Edit Slide Text
  const slideshowCanvasText = page.locator('.slide-canvas').getByText(suborgTemplateName);
  await expect(slideshowCanvasText).toBeVisible();
  await slideshowCanvasText.dblclick();

  await page.getByRole('textbox').press('ControlOrMeta+a');
  await page.getByRole('textbox').fill(slideshowName);
  await page.locator('.slide-canvas').click();

  // Wait for autosave to complete
  await page.waitForTimeout(1000);

  // 13. ASSERTION: Verify the final text is visible on the slide canvas
  await expect(page.locator('.slide-canvas').getByText(slideshowName)).toBeVisible();
});