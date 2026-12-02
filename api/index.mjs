import app from '../server/dist/app.js';

/**
 * Vercel Serverless Function entrypoint forwarding all /api/* traffic to the compiled Express app.
 */
export default function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathParam = url.searchParams.get('__path');
  if (pathParam !== null) {
    url.searchParams.delete('__path');
    const cleanPath = pathParam.replace(/^\/+/, '');
    const qs = url.searchParams.toString();
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }
  return app(req, res);
}
