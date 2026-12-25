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

test('round-trips durable run and chat recovery references', () => {
    const linked = {
        ...valid,
        runId: 'mission:run-1',
        sessionId: 'chat-session-1',
        requestId: 'chat-request-1'
    };
    assert.deepEqual(parseMissions(serializeMissions([linked])), [linked]);
});

test('rejects malformed recovery references', () => {
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, runId: '' }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, sessionId: 42 }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, requestId: {} }])), /invalid format/);
});

test('round-trips model calibration identity with a mission', () => {
    const linked = {
        ...valid,
        providerId: 'local',
        modelId: 'model-42',
        taskKind: 'coding'
    };
    assert.deepEqual(parseMissions(serializeMissions([linked])), [linked]);
});

test('rejects invalid model calibration metadata', () => {
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, providerId: '' }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, modelId: 12 }])), /invalid format/);
    assert.throws(() => parseMissions(JSON.stringify([{ ...valid, taskKind: 'guess' }])), /invalid format/);
});

test('round-trips bounded restart reconciliation notes', () => {
    const linked = { ...valid, recoveryNotes: 'Previous write was confirmed applied; inspect before changing it.' };
    assert.deepEqual(parseMissions(serializeMissions([linked])), [linked]);
    assert.throws(() => serializeMissions([{ ...valid, recoveryNotes: 'x'.repeat(4001) }]), /invalid mission list/);
});
