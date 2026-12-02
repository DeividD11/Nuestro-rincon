import test from 'node:test';
import assert from 'node:assert/strict';
import { captureSessionSnapshot, isCurrentSession, hasSameSessionIdentity } from '../assets/js/utils/session-context.js';
import { OperationRegistry } from '../assets/js/utils/operation-registry.js';

test('una instantánea exige userId, sessionId y sessionEpoch', () => {
  const session = { user: { id: 'user-a' }, sessionId: 'session-a', sessionEpoch: 4 };
  const snapshot = captureSessionSnapshot(session);
  assert.deepEqual(snapshot, { userId: 'user-a', sessionId: 'session-a', sessionEpoch: 4 });
  assert.equal(isCurrentSession(session, snapshot), true);
  assert.equal(isCurrentSession({ ...session, sessionEpoch: 5 }, snapshot), false);
  assert.equal(isCurrentSession({ ...session, sessionId: 'session-b' }, snapshot), false);
  assert.equal(isCurrentSession({ ...session, user: { id: 'user-b' } }, snapshot), false);
  assert.equal(Object.isFrozen(snapshot), true);
});

test('hasSameSessionIdentity ignora solo la rotación del epoch/token', () => {
  const snapshot = captureSessionSnapshot({ user: { id: 'user-a' }, sessionId: 'session-a', sessionEpoch: 1 });
  assert.equal(hasSameSessionIdentity({ user: { id: 'user-a' }, sessionId: 'session-a', sessionEpoch: 2 }, snapshot), true);
  assert.equal(hasSameSessionIdentity({ user: { id: 'user-b' }, sessionId: 'session-b' }, snapshot), false);
});

test('OperationRegistry reemplaza una operación del recurso y evita que finish antiguo borre la nueva', () => {
  const registry = new OperationRegistry();
  const oldOperation = registry.begin('avatar');
  const newOperation = registry.begin('avatar');
  assert.equal(oldOperation.signal.aborted, true);
  assert.equal(oldOperation.isCurrent(), false);
  assert.equal(newOperation.isCurrent(), true);
  oldOperation.finish();
  assert.equal(registry.isActive('avatar'), true);
  newOperation.finish();
  assert.equal(registry.isActive('avatar'), false);
});

test('OperationRegistry abortAll invalida todas las operaciones en una transición de sesión', () => {
  const registry = new OperationRegistry();
  const first = registry.begin('notifications');
  const second = registry.begin('profile');
  registry.abortAll('logout');
  assert.equal(first.signal.aborted, true);
  assert.equal(second.signal.aborted, true);
  assert.equal(first.isCurrent(), false);
  assert.equal(second.isCurrent(), false);
  assert.equal(registry.operations.size, 0);
});

test('editDraft descarta una respuesta remota si la cuenta cambia durante la consulta', async () => {
  const { LetterController } = await import('../assets/js/controllers/letter-controller.js');
  let resolveGet;
  const controller = Object.assign(Object.create(LetterController.prototype), {
    session: { user: { id: 'user-a' }, sessionId: 'session-a', sessionEpoch: 1 },
    repository: { get: () => new Promise(resolve => { resolveGet = resolve; }) },
    state: { route: 'drafts', editor: null },
    localDraftKeyFor: value => `user-a:${value}`,
    render() { this.renderCount = (this.renderCount || 0) + 1; }
  });
  const pending = controller.editDraft('draft-a');
  controller.session = { user: { id: 'user-b' }, sessionId: 'session-b', sessionEpoch: 1 };
  resolveGet({ letter: { status: 'draft', updated_at: '2026-12-01T00:00:00.000Z' } });
  await pending;
  assert.equal(controller.state.editor, null);
  assert.equal(controller.renderCount || 0, 0);
  assert.equal(controller.localDraftKey, undefined);
});
