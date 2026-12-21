import { DeepSukiStack } from './lib/stack.js';
import { API_PREFIX, createApiHandler } from './lib/http-api.js';

export const name = 'deepsuki-autostart';
export const inject = ['webServer'];

const ROUTE_PREFIX = API_PREFIX.replace(/\/api$/, '');

export function apply(ctx, config) {
  const stack = new DeepSukiStack(config || {}, {
    log: (...args) => { try { ctx.log?.(...args); } catch (_) {} },
  });
  const apiHandler = createApiHandler(stack);
  const unregister = ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    handler: apiHandler,
  });
  stack.startWatch();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try { unregister?.(); } catch (_) {}
    try { apiHandler.dispose?.(); } catch (_) {}
    Promise.resolve(stack.dispose()).catch(() => {});
  };
  // ctx.effect is Cordis's lifecycle hook: unload and HMR both call this
  // disposer, releasing the route and every child process owned by the stack.
  ctx.effect(() => dispose, 'deepsuki-autostart: stack and route');
}
