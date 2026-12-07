const fs = require('fs');
const path = require('path');

const baseDir = path.resolve(__dirname, '..');
const outDir = path.resolve(__dirname, 'build', 'assets');

if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

let html = fs.readFileSync(path.join(baseDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(baseDir, 'style.css'), 'utf8');
const predictor = fs.readFileSync(path.join(baseDir, 'engine', 'predictor.js'), 'utf8');
const portfolio = fs.readFileSync(path.join(baseDir, 'engine', 'portfolio.js'), 'utf8');
const app = fs.readFileSync(path.join(baseDir, 'app.js'), 'utf8');

// 1. Inline CSS safely using split/join to avoid any regex/dollar sign mangling
const styleBlock = '<style>\n' + css + '\n</style>';
const linkTagRegex = /<link\s+rel=["']stylesheet["']\s+href=["']style\.css["']\s*\/?>/i;
html = html.replace(linkTagRegex, () => styleBlock);

// 2. Remove all external script tags
html = html.replace(/<script\s+src="[^"]+"><\/script>/gi, '');

// 3. Inline all JS into ONE single unified script block (eliminates cross-script scoping and timing issues)
const combinedJs = predictor + '\n;\n' + portfolio + '\n;\n' + app;
const scriptBlock = '\n<script>\n' + combinedJs + '\n</script>\n';

html = html.replace('</body>', () => scriptBlock + '</body>');

const targetPath = path.join(outDir, 'index.html');
fs.writeFileSync(targetPath, html, 'utf8');

// Copy logo icon if present
const logoSrc = path.join(baseDir, 'logo.png');
if (fs.existsSync(logoSrc)) {
  fs.copyFileSync(logoSrc, path.join(outDir, 'logo.png'));
}

console.log('Successfully bundled self-contained index.html into', targetPath);

// 4. Verify syntax of all inline scripts in generated HTML
const scriptRegex = /<script>([\s\S]*?)<\/script>/gi;
let match;
let scriptIdx = 0;
let hasError = false;

while ((match = scriptRegex.exec(html)) !== null) {
  scriptIdx++;
  try {
    new Function(match[1]);
    console.log(`Script ${scriptIdx} syntax: VALID ✅`);
  } catch (err) {
    hasError = true;
    console.error(`Script ${scriptIdx} syntax ERROR ❌:`, err.message);
  }
}

if (hasError) {
  console.error('CRITICAL: Script bundling failed with syntax errors!');
  process.exit(1);
} else {
  console.log('ALL SCRIPTS COMPILED & VALIDATED CLEANLY! 🎉');
}
