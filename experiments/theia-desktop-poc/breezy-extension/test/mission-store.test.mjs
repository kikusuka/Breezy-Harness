import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMissions, serializeMissions, MAX_MISSIONS } from '../src/browser/mission-store.js';

const valid = { id: 'm-1', title: 'Ship the first test build', status: 'open', createdAt: '2026-12-23T00:00:00.000Z' };

test('round-trips a valid project mission list', () => {
    assert.deepEqual(parseMissions(serializeMissions([valid])), [valid]);
});

test('rejects malformed JSON and invalid mission records', () => {
    assert.throws(() => parseMissions('{'), /invalid JSON/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, status: 'running' }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, title: '  ' }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, createdAt: 'yesterday' }])), /invalid format/);
});

test('rejects duplicate ids and more than 500 missions', () => {
    assert.throws(() => parseMissions(JSON.stringify([valid, valid])), /invalid format/);
    assert.throws(() => serializeMissions(Array.from({ length: MAX_MISSIONS + 1 }, (_, i) => ({ ...valid, id: String(i) }))), /invalid mission list/);
});

test('rejects oversized UTF-8 data by bytes, not JavaScript character count', () => {
    const oversized = JSON.stringify([{ ...valid, title: '💙'.repeat(300000) }]);
    assert.throws(() => parseMissions(oversized), /1 MiB/);
});

test('rejects invalid lists before writing', () => {
    assert.throws(() => serializeMissions([{ ...valid, id: '' }]), /invalid mission list/);
});
