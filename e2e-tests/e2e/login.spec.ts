import { test, expect } from '@playwright/test';

test('Successful login redirects to select-sub-org', async ({ page }) => {
  // 1. Navigate to the org root (redirects to Keycloak)
  await page.goto('/e2e');

  // 2. Fill out the Keycloak login form
  await page.getByRole('textbox', { name: 'Username' }).fill('e2e_org_admin');
  await page.getByRole('textbox', { name: 'Password' }).fill('e2e_org_admin');

  // 3. Submit the form
  await page.getByRole('button', { name: 'Sign In' }).click();

  // 4. ASSERTION: Verify the redirect lands exactly on the sub-org selection page
  await expect(page).toHaveURL(/.*\/e2e\/select-sub-org/);

  // 5. ASSERTION: Verify the Organization name rendered correctly
  const orgNameHeading = page.locator('#org-name');
  await expect(orgNameHeading).toBeVisible();
  await expect(orgNameHeading).toHaveText('Playwright Testing Organisation');

  // 6. ASSERTION: Verify the Navbar shows the correct logged-in user
  const navbarUsername = page.locator('#navbar-username');
  await expect(navbarUsername).toBeVisible();
  await expect(navbarUsername).toHaveText('Organisation Admin');
});