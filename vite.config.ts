import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(), 
      tailwindcss(),
      {
        name: 'netlify-functions-mock',
        configureServer(server) {
          const allowedRoutes = new Set(['ask-naitik', 'chat-start', 'config', 'feedback']);
          const apiDir = path.resolve(import.meta.dirname, 'api');

          const handleApiRequest = (req: any, res: any, next: any) => {
            if (!req.url?.startsWith('/api/')) return next();

            const route = req.url.split('?')[0].replace(/^\/api\//, '').replace(/\/+$/, '');
            if (!allowedRoutes.has(route)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Not found' }));
              return;
            }

            const resolvedModule = path.resolve(apiDir, `${route}.js`);
            if (!resolvedModule.startsWith(apiDir + path.sep)) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Forbidden' }));
              return;
            }

            let body = '';
            req.on('data', (chunk: Buffer) => {
              if (body.length < 102400) body += chunk.toString();
            });
            req.on('end', async () => {
              try {
                const func = await import(resolvedModule + '?t=' + Date.now());
                let parsedBody: any = body;
                try {
                  parsedBody = body ? JSON.parse(body) : {};
                } catch {
                  parsedBody = body || {};
                }
                const mockReq = {
                  method: req.method,
                  headers: req.headers,
                  body: parsedBody,
                  socket: req.socket,
                };
                const mockRes = {
                  setHeader(k: string, v: string) { res.setHeader(k, v); return this; },
                  status(code: number) { res.statusCode = code; return this; },
                  write(data: any) { res.write(data); return this; },
                  json(data: any) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return this; },
                  send(data: any) { res.end(typeof data === 'string' ? data : JSON.stringify(data)); return this; },
                  end(data?: any) {
                    if (data) res.write(data);
                    res.end();
                  },
                };
                await func.default(mockReq, mockRes);
              } catch (e) {
                console.error('Dev API middleware error:', e);
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Internal server error' }));
              }
            });
          };

          server.middlewares.use(handleApiRequest);
        },
        configurePreviewServer(server) {
          const allowedRoutes = new Set(['ask-naitik', 'chat-start', 'config', 'feedback']);
          const apiDir = path.resolve(import.meta.dirname, 'api');

          server.middlewares.use((req: any, res: any, next: any) => {
            if (!req.url?.startsWith('/api/')) return next();

            const route = req.url.split('?')[0].replace(/^\/api\//, '').replace(/\/+$/, '');
            if (!allowedRoutes.has(route)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Not found' }));
              return;
            }

            const resolvedModule = path.resolve(apiDir, `${route}.js`);
            if (!resolvedModule.startsWith(apiDir + path.sep)) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Forbidden' }));
              return;
            }

            let body = '';
            req.on('data', (chunk: Buffer) => {
              if (body.length < 102400) body += chunk.toString();
            });
            req.on('end', async () => {
              try {
                const func = await import(resolvedModule + '?t=' + Date.now());
                let parsedBody: any = body;
                try {
                  parsedBody = body ? JSON.parse(body) : {};
                } catch {
                  parsedBody = body || {};
                }
                const mockReq = {
                  method: req.method,
                  headers: req.headers,
                  body: parsedBody,
                  socket: req.socket,
                };
                const mockRes = {
                  setHeader(k: string, v: string) { res.setHeader(k, v); return this; },
                  status(code: number) { res.statusCode = code; return this; },
                  write(data: any) { res.write(data); return this; },
                  json(data: any) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return this; },
                  send(data: any) { res.end(typeof data === 'string' ? data : JSON.stringify(data)); return this; },
                  end(data?: any) {
                    if (data) res.write(data);
                    res.end();
                  },
                };
                await func.default(mockReq, mockRes);
              } catch (e) {
                console.error('Preview API middleware error:', e);
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: 'Internal server error' }));
              }
            });
          });
        }
      }
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify -- file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      port: 3000,
      host: '0.0.0.0',
    },
  };
});
