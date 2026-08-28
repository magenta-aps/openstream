import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import { expect } from '@playwright/test';

const BASE_URL = 'http://localhost:4174';
const NUM_BOTS = 20;
const EMPLOYEE_ACCOUNTS = 20; // e2e_employee_1..20 in realms.json
// Any authenticated page inside the org. Two URLs must NOT match: the OIDC code
// exchange hops through localhost:8000/auth/code, and sign-out lands back on
// /e2e/sign-in — which lives under the same prefix as the app itself.
const SIGNED_IN_URL = new RegExp(
  `^${BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/e2e/(?!sign-in)..*`
);
const AUTH_TIMEOUT_MS = 60_000;
const CYCLE_PAUSE_MS = 10000;
const DRAG_MOVES = 20;
const DRAG_PAUSE_MS = 1000;

// Reuse your login helper, adapted to take a page param since bots run
// concurrently. Landing on /e2e can end in two places, so race them rather
// than assume the form is there: an SSO session that outlived the last
// sign-out drops us straight into the app, and blocking on a password field
// that will never appear burns 30s per cycle and reports the wrong cause.
// That should not happen now every bot has its own account (the server keeps
// one KeycloakSession per user, so accounts shared between bots signed each
// other out), which is exactly why it is worth logging rather than hiding.
//
// The redirect chain also needs a generous timeout: under 20 bots the OIDC
// code exchange regularly takes longer than the 5s default of a plain
// toHaveURL assertion.
async function login(page: Page, username: string) {
  await page.goto(`${BASE_URL}/e2e`);

  const password = page.getByRole('textbox', { name: /password/i });
  const outcome = await Promise.race([
    password
      .waitFor({ state: 'visible', timeout: AUTH_TIMEOUT_MS })
      .then(() => 'form' as const)
      .catch(() => 'neither' as const),
    page
      .waitForURL(SIGNED_IN_URL, { timeout: AUTH_TIMEOUT_MS })
      .then(() => 'signed-in' as const)
      .catch(() => 'neither' as const),
  ]);

  if (outcome === 'signed-in') {
    console.warn(`[${username}] was still signed in — sign-out did not end the session`);
    return;
  }
  if (outcome === 'neither') {
    throw new Error(`Neither the sign-in form nor an authenticated page appeared (at ${page.url()})`);
  }

  const usernameInput = page.getByRole('textbox', { name: /username/i });
  if (await usernameInput.isVisible()) {
    await usernameInput.fill(username);
  }
  await password.fill(username);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(SIGNED_IN_URL, { timeout: AUTH_TIMEOUT_MS });
}

// Playwright aims at an element's centre by default, and that is the one spot
// on a selected element that never reaches it: a 25px circular
// `.drag-indicator` overlay (z-index 10000) is centred on it. So `click()`
// fails actionability ("subtree intercepts pointer events"), and a forced
// dblclick lands on the indicator — a sibling node, not a descendant — so the
// textbox's own dblclick handler never runs and edit mode is never entered.
//
// Every bot also drops its new textbox at the same default 10,10, so on a
// shared slideshow the elements stack and the topmost one swallows the press.
// Both problems are the same question: which node is actually on top at the
// point we are about to press? Ask the page, and take the first candidate
// offset that really belongs to our element.
const GRAB_CANDIDATES = [
  { fx: 0.25, fy: 0.25 },
  { fx: 0.75, fy: 0.25 },
  { fx: 0.25, fy: 0.75 },
  { fx: 0.75, fy: 0.75 },
  { fx: 0.5, fy: 0.2 },
  { fx: 0.5, fy: 0.8 },
];

async function boxOf(locator: import('playwright').Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element has no bounding box');
  return box;
}

/**
 * A point inside the element (offset from its top-left, as Playwright's
 * `position` wants) that hits the element itself rather than an overlay handle
 * or another bot's element stacked on top of it.
 */
async function grabPoint(page: Page, elementId: string, box: { x: number; y: number; width: number; height: number }) {
  for (const { fx, fy } of GRAB_CANDIDATES) {
    const x = Math.max(4, Math.min(box.width - 4, box.width * fx));
    const y = Math.max(4, Math.min(box.height - 4, box.height * fy));
    const hitsUs = await page.evaluate(
      ({ px, py, id }) =>
        document.elementFromPoint(px, py)?.closest('.slide-element')?.id === `el-${id}`,
      { px: box.x + x, py: box.y + y, id: elementId }
    );
    if (hitsUs) return { x, y };
  }
  throw new Error('No point on the element is clickable (covered by overlays or other elements)');
}

async function clickElement(page: Page, elementId: string, locator: import('playwright').Locator, { dbl = false } = {}) {
  const box = await boxOf(locator);
  const position = await grabPoint(page, elementId, box);
  if (dbl) await locator.dblclick({ position });
  else await locator.click({ position });
}

async function dragBy(page: Page, elementId: string, locator: import('playwright').Locator, dx: number, dy: number) {
  const box = await boxOf(locator);
  const grab = await grabPoint(page, elementId, box);
  const startX = box.x + grab.x;
  const startY = box.y + grab.y;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // Two hops: the drag only commits once the pointer passes a 2px threshold,
  // and a single jump can be delivered before the mousedown handler has bound
  // its document-level mousemove listener.
  await page.mouse.move(startX + dx / 2, startY + dy / 2, { steps: 5 });
  await page.mouse.move(startX + dx, startY + dy, { steps: 5 });
  await page.mouse.up();
}

/** The element's committed grid position, for asserting a drag actually landed. */
function positionOf(page: Page, elementId: string) {
  return page.evaluate((id) => {
    const node = document.getElementById(`el-${id}`);
    return node ? `${node.style.left},${node.style.top}` : null;
  }, elementId);
}

/**
 * A random step that keeps the element inside its container: 20px minimum so it
 * clears the drag threshold and any snapping, and never more room than the
 * element has left on that side.
 */
async function randomStep(page: Page, elementId: string) {
  const room = await page.evaluate((id) => {
    const node = document.getElementById(`el-${id}`);
    const parent = node?.parentElement;
    if (!node || !parent) return null;
    const n = node.getBoundingClientRect();
    const p = parent.getBoundingClientRect();
    return { left: n.left - p.left, right: p.right - n.right, top: n.top - p.top, bottom: p.bottom - n.bottom };
  }, elementId);
  if (!room) throw new Error('Element is not on the canvas any more');

  const pick = (back: number, forward: number) => {
    const options: number[] = [];
    if (forward > 25) options.push(1);
    if (back > 25) options.push(-1);
    if (!options.length) return 0; // pinned on this axis
    const sign = options[Math.floor(Math.random() * options.length)];
    const headroom = Math.min(80, (sign > 0 ? forward : back) - 5);
    return sign * (20 + Math.floor(Math.random() * Math.max(1, headroom - 20)));
  };

  return { dx: pick(room.left, room.right), dy: pick(room.top, room.bottom) };
}

/**
 * One drag that is proven to have landed. A collab re-render can swallow the
 * gesture (see waitForCollabQuiet), so retry rather than trust a single try.
 */
async function dragStep(page: Page, elementId: string, locator: import('playwright').Locator) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { dx, dy } = await randomStep(page, elementId);
    if (!dx && !dy) throw new Error('No room left to drag the element');
    const before = await positionOf(page, elementId);
    await dragBy(page, elementId, locator, dx, dy);
    if ((await positionOf(page, elementId)) !== before) return;
    await waitForCollabQuiet(page, elementId); // re-render ate the gesture
  }
  throw new Error('Drag did not move the element after 3 attempts');
}

// The slideshow editor is collaborative (Yjs) and shared across bots, so
// matching a new text element by its placeholder text is unreliable: another
// bot's own textbox may match instead, or several may exist on-screen at
// once. Also, the toolbar's click listener is only wired up once the
// collab websocket load finishes, which can lose a race with the very first
// click right after the editor becomes visible, so the click is retried.
// Every new element sets `window.selectedElementForUpdate` to itself, which
// gives a unique DOM id (`el-<uuid>`) to scope all further interactions to.
async function addTextElement(page: Page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const previousId = await page.evaluate(
      () => (window as any).selectedElementForUpdate?.element?.id ?? null
    );
    await page.getByRole('button', { name: 'text_fields' }).click();
    try {
      await page.waitForFunction(
        (prevId) => {
          const el = (window as any).selectedElementForUpdate?.element;
          return !!el && el.type === 'tiptap-textbox' && el.id !== prevId;
        },
        previousId,
        { timeout: 3000 }
      );
      const newId: string = await page.evaluate(
        () => (window as any).selectedElementForUpdate.element.id
      );
      return { id: newId, locator: page.locator(`#el-${newId}`) };
    } catch {
      // Listener probably wasn't attached yet on this attempt; retry.
    }
  }
  throw new Error('Failed to add a text element after several attempts');
}

// A drag holds the element node it pressed on for the whole gesture: mousemove
// writes to that node's style, and mouseup commits the geometry to the data
// object captured with it. Meanwhile the collab (Yjs) round-trip of the element
// we just created comes back as a remote change and re-renders it — replacing
// the node and its store object. If that lands mid-gesture the drag keeps
// moving an orphaned node and commits to an orphaned object, so nothing visible
// happens: the element sits at its original position, and even the store still
// reports the old coordinates.
//
// Timing is out of the bot's hands (the echo can arrive well over a second
// after creation), so wait for the churn to die down and then simply retry.
function watchRerenders(page: Page) {
  return page.evaluate(() => {
    (window as any).__rerenders = 0;
    (window as any).__lastSeenRerenders = undefined;
    document.addEventListener('collab:rerendered', () => { (window as any).__rerenders++; });
  });
}

/** Wait until no collab re-render has landed for ~1s and the node is stable. */
async function waitForCollabQuiet(page: Page, elementId: string) {
  for (let quiet = 0; quiet < 4; ) {
    const settled = await page.evaluate((id) => {
      const seen = (window as any).__rerenders ?? 0;
      const last = (window as any).__lastSeenRerenders;
      (window as any).__lastSeenRerenders = seen;
      const node = document.getElementById(`el-${id}`);
      if (!node) return false;
      const sameNode = node.dataset.botTag === '1';
      node.dataset.botTag = '1';
      return sameNode && seen === last;
    }, elementId);
    quiet = settled ? quiet + 1 : 0;
    await page.waitForTimeout(250);
  }
}

async function runBot(browser: Browser, botId: number, username: string, slideshowNames: string[]) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  let cycle = 0;

  await login(page, username);

  while (true) {
    cycle++;
    const label = `bot${botId}-cycle${cycle}`;
    const t0 = Date.now();

    try {
      // Navigate + pick a random slideshow from the pool
      await page.locator('a.nav-link', { hasText: 'Content' }).click();
      await page.waitForLoadState('networkidle');

      const target = slideshowNames[Math.floor(Math.random() * slideshowNames.length)];
      await page.getByRole('cell', { name: target }).dblclick();

      const pageTitle = page.locator('#contentEngineTitle');
      await expect(pageTitle).toBeVisible();
      await page.waitForLoadState('networkidle');
      await watchRerenders(page);

      // Add a text element, scoped to its own DOM id (see addTextElement)
      const { id, locator: el } = await addTextElement(page);
      await expect(el).toBeVisible();

      // Select it, then walk it around the canvas a step at a time, pausing
      // between moves so the editor (and any watching human) can keep up.
      await clickElement(page, id, el);
      await waitForCollabQuiet(page, id);

      for (let move = 1; move <= DRAG_MOVES; move++) {
        await dragStep(page, id, el);
        await page.waitForTimeout(DRAG_PAUSE_MS);
      }

      // Edit its text. `getByRole('textbox')` matches every textbox on the page
      // (sidebar inputs included), so target this element's own editor.
      await clickElement(page, id, el, { dbl: true });
      const editor = page.locator(`#el-${id} .ProseMirror`);
      await editor.press('ControlOrMeta+a');
      await editor.pressSequentially(`${label} edit`);
      // Escape finalizes the editor and makes it non-editable again. Clicking
      // the canvas only blurs it: the ProseMirror stays contenteditable, keeps
      // stealing focus on the next click, and Delete is then ignored because
      // the key belongs to the focused text field.
      await editor.press('Escape');

      await page.waitForTimeout(500); // let autosave fire

      // Delete it
      await clickElement(page, id, el);
      await page.keyboard.press('Delete');
      await expect(el).toHaveCount(0);

      console.log(`[${label}] OK in ${Date.now() - t0}ms`);

    } catch (err) {
      console.error(`[${label}] ERROR: ${(err as Error).message}`);
      await login(page, username).catch(() => {}); // try to reset state
    }

    await page.waitForTimeout(CYCLE_PAUSE_MS);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, slowMo: 300 }); // ms delay between actions

  const slideshowNames = ['Test Slideshow A', 'Test Slideshow B', 'Test Slideshow C'];
  // dev-environment/backend/realms.json defines e2e_employee_1..20, one per
  // bot. They must not be shared: the backend stores a single KeycloakSession
  // per user, so two bots on one account sign each other out.
  const employeeUsernames = Array.from(
    { length: EMPLOYEE_ACCOUNTS },
    (_, i) => `e2e_employee_${i + 1}`
  );
  if (NUM_BOTS > employeeUsernames.length) {
    throw new Error(
      `NUM_BOTS is ${NUM_BOTS} but only ${employeeUsernames.length} e2e_employee accounts exist in realms.json`
    );
  }

  const bots = Array.from({ length: NUM_BOTS }, (_, i) =>
    runBot(browser, i, employeeUsernames[i], slideshowNames)
  );

  await Promise.all(bots);
})();