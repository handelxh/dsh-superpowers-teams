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
