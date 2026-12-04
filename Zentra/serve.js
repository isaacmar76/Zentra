const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 3002);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function resolveFile(urlPath) {
  let reqPath = (urlPath || '/').split('?')[0];
  if (reqPath === '/') reqPath = '/index.html';
  else if (reqPath === '/tienda' || reqPath === '/catalogo' || reqPath.startsWith('/t/')) {
    reqPath = '/tienda.html';
  }
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(__dirname, safePath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(__dirname, 'index.html');
  }
  return filePath;
}

const server = http.createServer((req, res) => {
  const filePath = resolveFile(req.url);
  const ext = path.extname(filePath).toLowerCase();
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error cargando archivo: ' + err.code);
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Zentra (Retail) activo en http://localhost:${PORT}`);
    console.log(`Tienda pública en http://localhost:${PORT}/tienda`);
  });
}

module.exports = { server, resolveFile };

