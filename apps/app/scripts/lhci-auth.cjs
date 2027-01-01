// LHCI calls this before collecting each URL (collect.puppeteerScript). The app keeps its session token and the
// attendance consent in localStorage, so the audited page is signed in by writing those keys on the proxy origin.
// Tokens come from scripts/lighthouse.mjs (seedSessions → LHCI_TOKEN_ADMIN/KEEPER/BRANCH); without them only
// /login is audited as a guest.
const roleFor = (pathname) => {
  if (pathname.startsWith('/login')) return null;
  if (pathname.startsWith('/use') || pathname.startsWith('/attendance') || pathname.startsWith('/requests')) return 'branch';
  if (pathname.startsWith('/send') || pathname.startsWith('/goods-in')) return 'keeper';
  return 'admin';
};

module.exports = async (browser, context) => {
  const role = roleFor(new URL(context.url).pathname);
  const token = role ? process.env[`LHCI_TOKEN_${role.toUpperCase()}`] : null;
  if (!token) return;
  const origin = new URL(context.url).origin;
  const page = await browser.newPage();
  try {
    await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((t) => {
      localStorage.setItem('vet_token', t);
      localStorage.setItem('vet_att_consent_v1', '1');
    }, token);
  } finally {
    await page.close();
  }
};
