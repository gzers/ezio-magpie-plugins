import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../page/topology/node-banks.js', import.meta.url), 'utf8');
const banks = runInNewContext(`${source}\nnodeBanks`, {
  nodes: { trace: {role:'provider'} }, providerDirectory: new Map(),
  endpoint: (_, id) => id, nameOf: () => 'Same name',
});

test('node identity survives repeated pins, matching names and overlapping focus and trace', () => {
  const display = { limit: 4, sort: 'name', pins: {client:[],provider:['second','first','second']} };
  const rows = ['first','second','third','fourth'].map(provider=>({client:'first',provider,count:1,at:1}));
  const trace = { client:'first',nodes:new Set(['first','trace']) };
  const result = banks(rows,[{client:'first',provider:'second'}],display,trace,'trace');
  expect(result.provider.visible).toEqual(['second','first','fourth','trace']);
  expect(result.provider.overflow).toEqual(['third']);
  expect(result.provider.total).toBe(5);
  expect(result.client.visible).toEqual(['first']);
});
