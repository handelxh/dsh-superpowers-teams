import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../index.js';

function fakeContext() {
  const routes = [];
  const pending = [];
  const registeredTools = [];
  const services = {
    tools: {
      register(tool) {
        registeredTools.push(tool);
        return () => {};
      },
    },
    systemPrompt: { section: () => ({}) },
  };
  const server = {
    register(route) {
      routes.push(route);
      return () => {};
    },
  };
  const ctx = {
    effect(fn) {
      const dispose = fn();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get(name) {
      if (name === 'webServer' || name === 'httpServer') return undefined;
      return services[name];
    },
    tools: services.tools,
    logger: { info() {}, warn() {} },
    fiber: {},
    inject(deps, callback) {
      pending.push({ deps, callback });
      return () => {};
    },
  };
  return { ctx, routes, pending, registeredTools, server };
}

test('routes are deferred until webServer becomes available', () => {
  const { ctx, routes, pending, registeredTools, server } = fakeContext();
  apply(ctx, {
    stateDir: '.spt-test',
    roles: [
      {
        name: 'scout',
        label: '侦察兵',
        phase: 'brainstorm',
        provider: '',
        model: '',
        executionPrompt: 'recon',
        enabled: true,
      },
    ],
  });

  assert.ok(registeredTools.length >= 6, 'pipeline tools still register without webServer');
  assert.equal(routes.length, 0, 'no route yet: webServer was not available at apply time');
  assert.equal(pending.length, 1, 'one deferred injection was scheduled');
  assert.deepEqual(pending[0].deps, ['webServer']);

  pending[0].callback({ webServer: server, effect: ctx.effect });

  assert.deepEqual(
    routes.map((route) => route.path).sort(),
    [
      '/plugins/superpowers-teams/models',
      '/plugins/superpowers-teams/roles',
      '/plugins/superpowers-teams/status',
      '/plugins/superpowers-teams/status/clear',
    ],
  );
  assert.equal(routes.every((route) => route.kind === 'exact'), true);
});

// DSH 0.4 moved admission into the webserver (`required` by default) and
// removed connection.requestRejection(); the host connection now exposes
// admit(). The handlers must work without the legacy guard.
test('DSH 0.4 host: routes work without connection.requestRejection', async () => {
  const { ctx, routes, pending, server } = fakeContext();
  apply(ctx, {
    stateDir: '.spt-test',
    roles: [{
      name: 'scout',
      label: '侦察兵',
      phase: 'brainstorm',
      provider: '',
      model: '',
      executionPrompt: 'recon',
      enabled: true,
    }],
  });
  const originalGet = ctx.get.bind(ctx);
  ctx.get = (name) => {
    if (name === 'connection') return { admit: () => ({ peer: {} }) };
    return originalGet(name);
  };
  pending[0].callback({ webServer: server, effect: ctx.effect });

  const call = async (route, method) => {
    const req = { method, url: route.path, headers: {} };
    const res = {
      statusCode: 0,
      body: '',
      writeHead(code) { this.statusCode = code; },
      end(body) { this.body = body || ''; },
    };
    await route.handler(req, res);
    return res;
  };
  const status = routes.find((route) => route.path === '/plugins/superpowers-teams/status');
  const ok = await call(status, 'GET');
  assert.equal(ok.statusCode, 200, ok.body);

  const wrongMethod = await call(status, 'POST');
  assert.equal(wrongMethod.statusCode, 405);
  assert.equal(JSON.parse(wrongMethod.body).error, 'method not allowed');
});
