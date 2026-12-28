// What goes on the website. scripts/build-site.mjs copies only the files
// classed 'publish' into dist/ (the Cloudflare deploy), and check-site.mjs
// fails on any file that is in neither list, so nothing is left out, or
// let out, by accident.
//
// Until GitHub Pages is switched off it still serves every tracked file,
// whatever this says.

const PUBLISH_DIRS = new Set([
  'artist', 'claim', 'concepts', 'contact', 'editions', 'enquiry', 'events', 'find', 'guess',
  'hundred', 'images', 'internship', 'interview', 'js', 'living-room', 'match', 'press', 'press-kit',
  'prints', 'privacy', 'products', 'rearrange', 'terms', 'trade', 'verify', 'world',
]);

const WITHHOLD_DIRS = new Set([
  '.github', '.githooks', 'ar-worker', 'mockups', 'scripts', 'shopify-theme', 'shopify-theme-figure', 'worker',
]);

const PUBLISH_ROOT = [
  /^(404|feedback|index|newsletter|scrapbook|studio|subscribe-embed|unsubscribe)\.html$/,
  /^newsletter-(?!template\.)[a-z0-9-]+\.html$/, // sent issues and campaigns
  /^(apple-touch-icon|home-page)\.png$/,
  /^(favicon|studio-icon)\.svg$/,
  /^(manifest\.json|sw\.js|robots\.txt|sitemap\.xml|portfolio\.pdf)$/,
];

const WITHHOLD_ROOT = [
  /^(\.gitignore|CLAUDE\.md|CNAME|design\.md|package\.json|package-lock\.json|wrangler\.jsonc)$/,
  /^(coa-email|feedback-email|welcome-email|newsletter-template|beehiiv-issue-004-block)\.html$/,
  /\.liquid$/,
];

// Working files that sit inside published directories.
const WITHHOLD_ANYWHERE = /\.(md|mjs|py|sh)$/i;

/** 'publish', 'withhold', or null when nobody has decided. */
export function classify(path) {
  const slash = path.indexOf('/');
  if (slash === -1) {
    if (WITHHOLD_ROOT.some((re) => re.test(path))) return 'withhold';
    return PUBLISH_ROOT.some((re) => re.test(path)) ? 'publish' : null;
  }
  const top = path.slice(0, slash);
  if (WITHHOLD_DIRS.has(top)) return 'withhold';
  if (!PUBLISH_DIRS.has(top)) return null;
  return WITHHOLD_ANYWHERE.test(path) ? 'withhold' : 'publish';
}
