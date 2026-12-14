// Copies the Material Icons font (the same icon set the phone app uses) next to the window's files.
const fs = require('fs'); const path = require('path');
const from = path.join(__dirname, '..', 'node_modules', 'material-icons', 'iconfont', 'material-icons.woff2');
const to = path.join(__dirname, '..', 'src', 'ui', 'fonts', 'material-icons.woff2');
fs.mkdirSync(path.dirname(to), { recursive: true });
if (fs.existsSync(from)) fs.copyFileSync(from, to);
else if (!fs.existsSync(to)) { console.error('material-icons font not found: run npm install first'); process.exit(1); }
