import assert from 'node:assert/strict';

export const nativeNavigationOrigin = 'http://127.0.0.1:3201';
const allowed = /^http:\/\/127\.0\.0\.1:3201(?:\/|$)/;
const prefix = 'ntc-native-ci-token=';

type NavigationRoute = {
  request(): { url(): string };
  continue(): Promise<void>;
  abort(): Promise<void>;
};
type NavigationSocket = {
  url(): string;
  connectToServer(): unknown;
  close(): unknown;
};
type NavigationCookie = {
  name: 'ntc-native-ci-token';
  value: string;
  url: string;
  httpOnly: true;
  sameSite: 'Strict';
};
type NavigationContext = {
  route(pattern: RegExp, handler: (route: NavigationRoute) => Promise<void>): Promise<void>;
  routeWebSocket(pattern: string, handler: (socket: NavigationSocket) => void): Promise<void>;
  clearCookies(): Promise<void>;
  addCookies(cookies: NavigationCookie[]): Promise<void>;
};

// The proof only navigates the local fixture and never persists browser credentials.
export async function installNativeNavigationTransport(context: NavigationContext) {
  await context.route(/.*/, (route) => {
    return allowed.test(route.request().url()) ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*', (socket) => {
    if (new URL(socket.url()).host === '127.0.0.1:3201') socket.connectToServer();
    else socket.close();
  });

  return async function useCookie(cookie: string | null | undefined): Promise<void> {
    await context.clearCookies();
    if (!cookie) return;
    assert.ok(cookie.startsWith(prefix));
    await context.addCookies([
      {
        name: 'ntc-native-ci-token',
        value: cookie.slice(prefix.length),
        url: nativeNavigationOrigin,
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
  };
}
