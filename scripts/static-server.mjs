// F8 — Servidor estático local, sem internet e sem dependências (só Node).
//
// Uso:  npm run serve:local            → http://127.0.0.1:5500
//       node scripts/static-server.mjs --port 5500
//
// Por que 127.0.0.1:5500: os dados do TempoFoco ficam no localStorage do
// navegador, separados por ENDEREÇO (protocolo + host + porta). Quem já usa o
// app em http://127.0.0.1:5500 (Live Server do VS Code) continua vendo os
// mesmos dados por aqui. Outro host ou porta (localhost:5500, 127.0.0.1:3000…)
// é outro endereço, com outro localStorage: os dados não somem, só não
// aparecem. Por isso, se a porta estiver ocupada, este servidor AVISA E PARA,
// nunca troca de porta sozinho.
//
// Só leitura: atende GET e HEAD, nunca grava nada; escuta só em 127.0.0.1;
// recusa qualquer caminho fora da pasta do projeto e arquivos ocultos (.git…).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOST = '127.0.0.1';
export const PERSONAL_PORT = 5500;   // endereço do uso pessoal: http://127.0.0.1:5500

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.md':   'text/plain; charset=utf-8',
};

/**
 * Converte o caminho da URL num arquivo dentro de `root`, ou `null` se sair
 * dela (`..`, caminho absoluto, outra unidade, byte nulo, URL malformada).
 */
export function resolveInside(root, urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const rel  = decoded.replace(/^\/+/, '');
  const file = path.resolve(root, rel || 'index.html');
  const fromRoot = path.relative(root, file);
  if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) return null;
  // Nada oculto (.git, .claude, .env…): o app não precisa de nenhum.
  if (fromRoot.split(path.sep).some(seg => seg.startsWith('.'))) return null;
  return file;
}

/**
 * Cria o servidor (ainda sem escutar).
 * @param {{ root?: string }} [opts]
 */
export function createStaticServer({ root = PROJECT_ROOT } = {}) {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let urlPath;
    try { urlPath = new URL(req.url, 'http://x').pathname; } catch { res.writeHead(400).end(); return; }
    let file = resolveInside(root, urlPath);
    if (!file) { res.writeHead(403).end(); return; }
    fs.stat(file, (err, st) => {
      if (!err && st.isDirectory()) file = path.join(file, 'index.html');
      fs.readFile(file, (readErr, data) => {
        if (readErr) { res.writeHead(404).end(); return; }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
    });
  });
}

/**
 * Sobe o servidor em 127.0.0.1:<port>. Porta ocupada → rejeita com
 * `code: 'EADDRINUSE'` (quem chama decide; nunca troca de porta).
 * @returns {Promise<{ server: http.Server, url: string, close: () => Promise<void> }>}
 */
export function startStaticServer({ port = PERSONAL_PORT, root = PROJECT_ROOT } = {}) {
  const server = createStaticServer({ root });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      const real = server.address().port;
      resolve({
        server,
        url: `http://${HOST}:${real}/`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function _argPort(argv, fallback) {
  const i = argv.indexOf('--port');
  if (i === -1) return fallback;
  const n = Number(argv[i + 1]);
  return Number.isInteger(n) && n >= 0 && n < 65536 ? n : fallback;
}

async function main() {
  const port = _argPort(process.argv, PERSONAL_PORT);
  try {
    const { url } = await startStaticServer({ port });
    console.log(`TempoFoco no ar, sem internet: ${url}`);
    if (port === PERSONAL_PORT) console.log('Mesmo endereço do uso pessoal (127.0.0.1:5500): seus dados aparecem normalmente.');
    console.log('Ctrl+C para parar.');
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      console.error(`A porta ${port} já está em uso (o Live Server pode estar aberto).`);
      console.error(`Se o Live Server estiver rodando, use-o: http://${HOST}:${port}/`);
      console.error('Este servidor não troca de porta sozinho: em outra porta, os dados pessoais não apareceriam.');
      process.exit(1);
    }
    throw err;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
