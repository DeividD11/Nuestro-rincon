/**
 * Seguimiento de una única operación vigente por recurso (avatar, perfil,
 * preferencias, miniaturas, etc.). Reemplazar una operación aborta la anterior.
 */
export class OperationRegistry {
  constructor() {
    this.operations = new Map();
    this.sequence = 0;
  }

  begin(resource, { replace = true } = {}) {
    const key = String(resource || '');
    if (!key) throw new TypeError('OPERATION_RESOURCE_REQUIRED');
    if (replace) this.abort(key, 'superseded');
    const controller = new AbortController();
    const operation = { key, id: ++this.sequence, controller };
    this.operations.set(key, operation);
    return Object.freeze({
      id: operation.id,
      signal: controller.signal,
      isCurrent: () => this.operations.get(key) === operation && !controller.signal.aborted,
      abort: reason => controller.abort(reason || 'cancelled'),
      finish: () => {
        if (this.operations.get(key) === operation) this.operations.delete(key);
      }
    });
  }

  abort(resource, reason = 'cancelled') {
    const key = String(resource || '');
    const operation = this.operations.get(key);
    if (!operation) return false;
    this.operations.delete(key);
    operation.controller.abort(reason);
    return true;
  }

  abortAll(reason = 'session-invalidated') {
    for (const operation of this.operations.values()) operation.controller.abort(reason);
    this.operations.clear();
  }

  isActive(resource) {
    const operation = this.operations.get(String(resource || ''));
    return Boolean(operation && !operation.controller.signal.aborted);
  }
}
