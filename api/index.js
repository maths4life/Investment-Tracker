let app = null;
let initError = null;

try {
  const mod = require('./_app.cjs');
  app = mod.default || mod;
} catch (err) {
  initError = err;
}

/**
 * Vercel Serverless Function entrypoint forwarding /api/* requests to the bundled Express app.
 */
module.exports = function handler(req, res) {
  if (initError || !app) {
    console.error('[api/index] Initialization failed:', initError);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      error: 'Server initialization failed',
      message: initError instanceof Error ? initError.message : String(initError || 'Unknown error'),
    }));
    return;
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const pathParam = url.searchParams.get('__path');
  if (pathParam !== null) {
    url.searchParams.delete('__path');
    const cleanPath = pathParam.replace(/^\/+/, '');
    const qs = url.searchParams.toString();
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  }

  return app(req, res);
};
