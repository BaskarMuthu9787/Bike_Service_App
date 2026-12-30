/** Opens a signed-in WebSocket. The token travels as a subprotocol, so it never shows in a URL. */
export function openLiveSocket(path: string, token: string): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const host = import.meta.env.VITE_WS_URL || `${proto}://${window.location.hostname}:8000`;
  return new WebSocket(`${host}${path}`, ["jwt", token]);
}
