const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

function localOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Provide a loopback HTTP origin with no path.');
  }
  return url.origin;
}

const output = path.resolve(process.env.CV_AUDIT_OUTPUT || path.join(__dirname, 'artifacts'));
fs.mkdirSync(output, { recursive: true });

module.exports = {
  chromium,
  localOrigin,
  output,
  launch: () => chromium.launch(process.env.CV_AUDIT_CHROMIUM
    ? { executablePath: process.env.CV_AUDIT_CHROMIUM }
    : {}),
  mockURL: process.env.CV_AUDIT_BROWSER_API || 'https://rewrite-psi.vercel.app/api/rewrite',
};
