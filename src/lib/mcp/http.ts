/** Small helpers shared by the connector's routes. */

/** This site's origin as Claude reached it, e.g. https://tenda-pro.vercel.app. */
export function originOf(req: Request): string {
  return new URL(req.url).origin
}

export function resourceMetadataUrl(origin: string): string {
  return `${origin}/.well-known/oauth-protected-resource/api/mcp`
}

export const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

/** CORS for the public OAuth documents and endpoints, which browsers-based clients may read. */
export const OPEN_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
}
