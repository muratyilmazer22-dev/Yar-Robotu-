// The Hobby plan allows at most 12 Serverless Functions per deployment, so the light
// read-only routes share this one function. Every public URL is kept by the rewrites in
// vercel.json, which forward the original query string to /api/gateway?route=<name>.
const ROUTES = new Map([
  ['race-history', () => require('./race-history')],
  ['history', () => require('./history')],
  ['model-memory', () => require('./model-memory')],
  ['firebase-config', () => require('./firebase-config')],
  ['workouts', () => require('./workouts')],
  ['bulletin', () => require('./bulletin')],
  ['shadow-signals', () => require('./shadow-signals')]
]);

const GATEWAY_ROUTES = [...ROUTES.keys()];

function routeName(request, routes = ROUTES) {
  const fromQuery = request?.query?.route;
  if (typeof fromQuery === 'string' && routes.has(fromQuery)) return fromQuery;
  const [pathname = '', search = ''] = String(request?.url || '').split('?');
  const fromUrl = new URLSearchParams(search).get('route');
  if (fromUrl && routes.has(fromUrl)) return fromUrl;
  const last = pathname.replace(/\/+$/, '').split('/').pop();
  return routes.has(last) ? last : '';
}

function createGatewayHandler(routes = ROUTES) {
  return async function gatewayHandler(request, response) {
    const load = routes.get(routeName(request, routes));
    if (!load) {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      return response.status(404).json({ error: 'Unknown API route.' });
    }
    return load()(request, response);
  };
}

module.exports = createGatewayHandler();
module.exports.createGatewayHandler = createGatewayHandler;
module.exports.routeName = routeName;
module.exports.GATEWAY_ROUTES = GATEWAY_ROUTES;
