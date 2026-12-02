#!/usr/bin/env node
/**
 * Análisis estático local, sin dependencias descargadas. Acorn analiza ECMAScript;
 * las reglas propias son conservadoras y complementan (no sustituyen) ESLint.
 * - no-undef: resolución léxica por módulo/función/bloque.
 * - no-floating-promise: candidatos de llamadas directas a async conocidos.
 * - complexity: complejidad ciclomática aproximada (>20 = advertencia).
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve, relative, join, extname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from './vendor/acorn.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceRoot = join(root, 'assets/js');
const globalNames = new Set((
  'window document navigator location history localStorage sessionStorage indexedDB fetch Headers Request Response Blob File FormData URL URLSearchParams AbortController AbortSignal DOMParser XMLSerializer HTMLElement Element HTMLImageElement HTMLInputElement HTMLTextAreaElement HTMLSelectElement Node CustomEvent Event EventTarget Notification PushManager WebSocket BroadcastChannel MutationObserver IntersectionObserver ResizeObserver Image crypto isSecureContext createImageBitmap caches clients registration self importScripts atob btoa performance requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback queueMicrotask setTimeout clearTimeout setInterval clearInterval console globalThis Intl TextEncoder TextDecoder DOMException NodeFilter ShadowRoot screen devicePixelRatio FileReader customElements matchMedia getComputedStyle documentElement visualViewport structuredClone scheduler onmessage oninstall onactivate onfetch onpush onnotificationclick skipWaiting Cache CacheStorage IDBDatabase IDBTransaction IDBKeyRange IDBRequest IDBObjectStore IDBCursor IDBOpenDBRequest DOMRect DOMRectReadOnly URLPattern HTMLFormElement HTMLButtonElement HTMLAnchorElement HTMLCanvasElement CanvasRenderingContext2D CSSStyleSheet CSSStyleDeclaration MediaQueryList MessageChannel MessagePort Worker SharedWorker ServiceWorker ServiceWorkerRegistration ServiceWorkerGlobalScope PushSubscription NotificationEvent ExtendableEvent CacheStorage CryptoKey URLSearchParams ReadableStream WritableStream TransformStream CompressionStream DecompressionStream queueMicrotask' )
  .split(/\s+/));
const ecmaNames = new Set((
  'undefined NaN Infinity Object Function Boolean Symbol Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError Number BigInt Math Date String RegExp Array Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array BigInt64Array BigUint64Array Map Set WeakMap WeakSet ArrayBuffer SharedArrayBuffer DataView JSON Promise Reflect Proxy Intl Atomics WebAssembly parseInt parseFloat isNaN isFinite decodeURI decodeURIComponent encodeURI encodeURIComponent escape unescape' )
  .split(/\s+/));

class Scope {
  constructor(parent = null, kind = 'block') {
    this.parent = parent;
    this.kind = kind;
    this.bindings = new Set();
  }
  declare(name) { if (name) this.bindings.add(name); }
  resolve(name) { return this.bindings.has(name) || Boolean(this.parent?.resolve(name)); }
  functionScope() { return this.kind === 'function' || this.kind === 'program' ? this : this.parent?.functionScope() || this; }
}

async function walk(directory, result = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) await walk(full, result);
    else if (entry.isFile() && ['.js', '.mjs', '.cjs'].includes(extname(entry.name))) result.push(full);
  }
  return result;
}
function eachChild(node, callback) {
  for (const [key, value] of Object.entries(node || {})) {
    if (['start', 'end', 'loc', 'range'].includes(key)) continue;
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item.type === 'string') callback(item, key);
    } else if (value && typeof value.type === 'string') callback(value, key);
  }
}
function declarePattern(pattern, scope) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') scope.declare(pattern.name);
  else if (pattern.type === 'RestElement') declarePattern(pattern.argument, scope);
  else if (pattern.type === 'AssignmentPattern') declarePattern(pattern.left, scope);
  else if (pattern.type === 'ArrayPattern') for (const item of pattern.elements) declarePattern(item, scope);
  else if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties) {
      if (property.type === 'RestElement') declarePattern(property.argument, scope);
      else declarePattern(property.value, scope);
    }
  }
}
function declareDirectStatements(statements, scope) {
  for (const rawStatement of statements || []) {
    const statement = ['ExportNamedDeclaration', 'ExportDefaultDeclaration'].includes(rawStatement.type) && rawStatement.declaration
      ? rawStatement.declaration : rawStatement;
    if (statement.type === 'VariableDeclaration' && statement.kind !== 'var') {
      for (const item of statement.declarations) declarePattern(item.id, scope);
    } else if (statement.type === 'FunctionDeclaration' && statement.id) scope.declare(statement.id.name);
    else if (statement.type === 'ClassDeclaration' && statement.id) scope.declare(statement.id.name);
    else if (statement.type === 'ImportDeclaration') {
      for (const specifier of statement.specifiers) scope.declare(specifier.local.name);
    }
  }
}
function collectVarDeclarations(node, scope) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression'
      || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') return;
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const declaration of node.declarations) declarePattern(declaration.id, scope.functionScope());
  }
  eachChild(node, child => collectVarDeclarations(child, scope));
}
function predeclareStatements(statements, scope) {
  declareDirectStatements(statements, scope);
  for (const statement of statements || []) collectVarDeclarations(statement, scope);
}

function lintReferences(ast, fileName) {
  const undefinedRefs = [];
  const asyncNames = new Set();
  const functions = [];
  const rootScope = new Scope(null, 'program');
  predeclareStatements(ast.body, rootScope);

  const noteIdentifier = (node, scope) => {
    if (!scope.resolve(node.name) && !globalNames.has(node.name) && !ecmaNames.has(node.name)) {
      undefinedRefs.push({ name: node.name, line: node.loc?.start?.line || 0 });
    }
  };
  const visitPatternInitializers = (node, scope) => {
    if (!node) return;
    if (node.type === 'AssignmentPattern') visit(node.right, scope);
    else if (node.type === 'RestElement') visitPatternInitializers(node.argument, scope);
    else if (node.type === 'ArrayPattern') for (const item of node.elements) visitPatternInitializers(item, scope);
    else if (node.type === 'ObjectPattern') {
      for (const property of node.properties) {
        if (property.type === 'RestElement') visitPatternInitializers(property.argument, scope);
        else {
          if (property.computed) visit(property.key, scope);
          visitPatternInitializers(property.value, scope);
        }
      }
    }
  };
  const visitFunction = (node, parentScope, declaration = false) => {
    const scope = new Scope(parentScope, 'function');
    scope.declare('arguments');
    if (node.id && !declaration) scope.declare(node.id.name);
    for (const param of node.params || []) {
      declarePattern(param, scope);
      visitPatternInitializers(param, scope);
    }
    if (node.body?.type === 'BlockStatement') {
      predeclareStatements(node.body.body, scope);
      for (const statement of node.body.body) visit(statement, scope);
    } else visit(node.body, scope);
  };
  const visit = (node, scope, mode = 'normal') => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Identifier') {
      if (mode === 'normal') noteIdentifier(node, scope);
      return;
    }
    switch (node.type) {
      case 'Program':
        for (const statement of node.body) visit(statement, scope);
        return;
      case 'VariableDeclaration':
        for (const declaration of node.declarations) {
          visitPatternInitializers(declaration.id, scope);
          visit(declaration.init, scope);
        }
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.async && node.id?.name) asyncNames.add(node.id.name);
        if (node.async && parentKeyIsMethod(node)) asyncNames.add(parentKeyIsMethod(node));
        functions.push(node);
        visitFunction(node, scope, node.type === 'FunctionDeclaration');
        return;
      case 'ClassDeclaration':
      case 'ClassExpression': {
        visit(node.superClass, scope);
        const classScope = new Scope(scope, 'class');
        if (node.id && node.type === 'ClassExpression') classScope.declare(node.id.name);
        visit(node.body, classScope);
        return;
      }
      case 'BlockStatement': {
        const blockScope = new Scope(scope, 'block');
        predeclareStatements(node.body, blockScope);
        for (const statement of node.body) visit(statement, blockScope);
        return;
      }
      case 'CatchClause': {
        const catchScope = new Scope(scope, 'catch');
        if (node.param) declarePattern(node.param, catchScope);
        visitPatternInitializers(node.param, catchScope);
        visit(node.body, catchScope);
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const loopScope = new Scope(scope, 'block');
        if (node.init?.type === 'VariableDeclaration' && node.init.kind !== 'var') {
          for (const declaration of node.init.declarations) declarePattern(declaration.id, loopScope);
        }
        if (node.left?.type === 'VariableDeclaration' && node.left.kind !== 'var') {
          for (const declaration of node.left.declarations) declarePattern(declaration.id, loopScope);
        }
        collectVarDeclarations(node, loopScope);
        if (node.init) visit(node.init, loopScope);
        if (node.left) visit(node.left, loopScope);
        if (node.right) visit(node.right, loopScope);
        if (node.test) visit(node.test, loopScope);
        if (node.update) visit(node.update, loopScope);
        visit(node.body, loopScope);
        return;
      }
      case 'SwitchStatement': {
        visit(node.discriminant, scope);
        const switchScope = new Scope(scope, 'block');
        predeclareStatements(node.cases.flatMap(item => item.consequent), switchScope);
        for (const branch of node.cases) visit(branch, switchScope);
        return;
      }
      case 'ObjectPattern':
      case 'ArrayPattern':
      case 'RestElement':
      case 'AssignmentPattern':
        if (mode === 'binding') {
          visitPatternInitializers(node, scope);
          return;
        }
        break;
      case 'Property':
        if (node.computed) visit(node.key, scope);
        if (node.shorthand) visit(node.value, scope);
        else visit(node.value, scope);
        return;
      case 'MemberExpression':
        visit(node.object, scope);
        if (node.computed) visit(node.property, scope);
        return;
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (node.computed) visit(node.key, scope);
        visit(node.value, scope);
        return;
      case 'ImportDeclaration':
      case 'ImportSpecifier':
      case 'ImportDefaultSpecifier':
      case 'ImportNamespaceSpecifier':
      case 'MetaProperty':
      case 'PrivateIdentifier':
        return;
      case 'ExportSpecifier':
        visit(node.local, scope);
        return;
      case 'LabeledStatement':
        visit(node.body, scope);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'WithStatement':
        // `with` is not used by the application; a dynamic object can shadow
        // lexical names, so references remain conservatively resolved outside it.
        visit(node.object, scope);
        visit(node.body, scope);
        return;
      case 'StaticBlock': {
        const staticScope = new Scope(scope, 'block');
        predeclareStatements(node.body, staticScope);
        for (const statement of node.body) visit(statement, staticScope);
        return;
      }
      default:
        break;
    }
    eachChild(node, child => visit(child, scope));
  };
  // Parent-key helper is intentionally conservative; named async declarations
  // and variable-bound async functions are the primary floating-promise signals.
  function parentKeyIsMethod() { return ''; }

  visit(ast, rootScope);
  walkAstFunctions(ast, fn => {
    if (fn.async && fn.id?.name) asyncNames.add(fn.id.name);
    if (fn.type === 'VariableDeclarator' && fn.id?.type === 'Identifier' && fn.init?.async) asyncNames.add(fn.id.name);
    if (fn.type === 'MethodDefinition' && fn.value?.async && fn.key?.type === 'Identifier') asyncNames.add(fn.key.name);
    if (fn.type === 'Property' && fn.value?.async && fn.key?.type === 'Identifier') asyncNames.add(fn.key.name);
  });
  return { undefinedRefs, asyncNames, functions };
}
function walkAstFunctions(ast, callback) {
  const walkNode = node => {
    if (!node || typeof node !== 'object') return;
    if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'VariableDeclarator', 'MethodDefinition', 'Property'].includes(node.type)) callback(node);
    eachChild(node, walkNode);
  };
  walkNode(ast);
}
function parentKeyIsMethod() { return ''; }
function functionComplexity(node) {
  let complexity = 1;
  const visit = current => {
    if (!current || typeof current !== 'object') return;
    if (current !== node && ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(current.type)) return;
    if (['IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'CatchClause', 'ConditionalExpression'].includes(current.type)) complexity++;
    if (current.type === 'SwitchCase' && current.test) complexity++;
    if (current.type === 'LogicalExpression' && ['&&', '||', '??'].includes(current.operator)) complexity++;
    eachChild(current, visit);
  };
  visit(node.body);
  return complexity;
}
function collectAsyncCallCandidates(ast, asyncNames) {
  const candidates = [];
  const visit = (node, parent, key) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression') {
      const name = node.callee?.type === 'Identifier' ? node.callee.name
        : node.callee?.type === 'MemberExpression' && !node.callee.computed ? node.callee.property?.name : '';
      if (name && asyncNames.has(name) && parent?.type === 'ExpressionStatement' && key === 'expression') {
        candidates.push({ name, line: node.loc?.start?.line || 0 });
      }
    }
    eachChild(node, (child, childKey) => visit(child, node, childKey));
  };
  // `void asyncCall()` is an explicit fire-and-forget contract.
  const visitWithUnary = (node, parent = null, key = null) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression') {
      const name = node.callee?.type === 'Identifier' ? node.callee.name
        : node.callee?.type === 'MemberExpression' && !node.callee.computed ? node.callee.property?.name : '';
      const explicitVoid = parent?.type === 'UnaryExpression' && parent.operator === 'void';
      if (name && asyncNames.has(name) && !explicitVoid && parent?.type === 'ExpressionStatement' && key === 'expression') {
        candidates.push({ name, line: node.loc?.start?.line || 0 });
      }
    }
    eachChild(node, (child, childKey) => visitWithUnary(child, node, childKey));
  };
  visitWithUnary(ast);
  return candidates;
}

const args = process.argv.slice(2);
const fileArgs = args.filter(argument => !argument.startsWith('--'));
let files;
if (fileArgs.length) files = fileArgs.map(file => isAbsolute(file) ? file : resolve(root, file));
else {
  files = await walk(sourceRoot);
  const serviceWorker = join(root, 'service-worker.js');
  try { await stat(serviceWorker); files.push(serviceWorker); } catch {}
}
files.sort();
let errors = 0;
let floatingWarnings = 0;
let complexityWarnings = 0;
let parsedFiles = 0;
for (const file of files) {
  const source = await readFile(file, 'utf8');
  const name = relative(root, file).split('\\').join('/');
  let ast;
  try {
    ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true });
    parsedFiles++;
  } catch (error) {
    errors++;
    process.stderr.write(`[syntax] ${name}:${error.loc?.line || 0}:${error.loc?.column || 0} ${error.message}\n`);
    continue;
  }
  const result = lintReferences(ast, name);
  const uniqueUndefined = new Map();
  for (const reference of result.undefinedRefs) if (!uniqueUndefined.has(reference.name)) uniqueUndefined.set(reference.name, reference.line);
  for (const [identifier, line] of uniqueUndefined) {
    errors++;
    process.stderr.write(`[no-undef] ${name}:${line} '${identifier}' is not declared in its lexical scope or known runtime globals.\n`);
  }
  const floating = collectAsyncCallCandidates(ast, result.asyncNames);
  for (const candidate of floating) {
    floatingWarnings++;
    process.stdout.write(`[no-floating-promise?] ${name}:${candidate.line} call to async '${candidate.name}' is not awaited/returned; verify explicit fire-and-forget handling.\n`);
  }
  for (const fn of result.functions) {
    const complexity = functionComplexity(fn);
    if (complexity > 20) {
      complexityWarnings++;
      process.stdout.write(`[complexity] ${name}:${fn.loc?.start?.line || 0} complexity=${complexity} (review threshold 20).\n`);
    }
  }
}
process.stdout.write(`\nJS quality lint: ${parsedFiles}/${files.length} files parsed; ${errors} errors; ${floatingWarnings} floating-promise candidates; ${complexityWarnings} complexity warnings.\n`);
if (errors) process.exitCode = 1;
