import { type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export const SHOTS = process.env.E2E_SCREENSHOTS_DIR;
export const isDesktop = (info: TestInfo) => info.project.name === 'desktop';

export async function signIn(page: Page, token: string, dark: boolean) {
  await page.goto('/login');
  await page.evaluate(([t, d]) => { localStorage.setItem('vet_token', t); localStorage.setItem('vet_theme', d ? 'dark' : 'light'); }, [token, dark ? '1' : ''] as const);
}

/** serious/critical WCAG 2 A/AA violations only */
export async function axe(page: Page) {
  // Dialogs/sheets fade in over ~200ms; axe derives colour contrast from computed styles, so sampling while an
  // enter animation is still running (opacity < 1) reports a false contrast violation. Let finite animations settle.
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))),
    new Promise(r => setTimeout(r, 1500)),
  ]));
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

export async function shot(page: Page, info: TestInfo, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${info.project.name}.png`, fullPage: true });
}
