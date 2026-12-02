#!/usr/bin/env node
/**
 * Verifica referencias locales y ciclos entre módulos JavaScript propios.
 * Analiza solo JS/MJS/CJS; TypeScript, dependencias externas y vendor quedan fuera.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve, relative, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from './vendor/acorn.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceRoots = ['assets/js', 'scripts', 'tools', 'tests'];
const extensions = new Set(['.js', '.mjs', '.cjs']);
const files = [];

async function walk(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    if (entry.name === 'node_modules') continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.isFile() && extensions.has(extname(entry.name))) files.push(full);
  }
}

for (const sourceRoot of sourceRoots) await walk(join(root, sourceRoot));
const graph = new Map(files.map(file => [resolve(file), new Set()]));
const errors = [];

function addRelativeDependency(from, specifier) {
  if (!specifier.startsWith('.')) return;
  const base = resolve(dirname(from), specifier);
  const candidates = extname(base) ? [base] : extensions.size ? [...extensions].map(ext => `${base}${ext}`) : [base];
  const target = candidates.find(candidate => graph.has(resolve(candidate)));
  if (!target) {
    // Importar TypeScript queda fuera del análisis JS, pero no se declara roto.
    if (/\.(?:ts|tsx)$/.test(specifier)) return;
    errors.push(`${relative(root, from)} -> ${specifier}: referencia JS local no resuelta`);
    return;
  }
  graph.get(resolve(from)).add(resolve(target));
}

for (const file of files) {
  if (relative(root, file).split('\\').join('/').includes('/vendor/')) continue;
  const source = await readFile(file, 'utf8');
  let ast;
  try { ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module' }); }
  catch (error) { errors.push(`${relative(root, file)}: sintaxis no analizable: ${error.message}`); continue; }
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') {
      if (node.source?.value) addRelativeDependency(file, String(node.source.value));
    } else if (node.type === 'ImportExpression' && node.source?.type === 'Literal' && typeof node.source.value === 'string') {
      addRelativeDependency(file, node.source.value);
    }
    for (const [key, value] of Object.entries(node)) {
      if (['start', 'end', 'loc', 'range'].includes(key)) continue;
      if (Array.isArray(value)) {
        for (const child of value) if (child && typeof child.type === 'string') visit(child);
      } else if (value && typeof value.type === 'string') visit(value);
    }
  };
  visit(ast);
}

const visiting = new Set();
const visited = new Set();
const cycles = new Set();
function visitGraph(node, path = []) {
  if (visiting.has(node)) {
    const index = path.indexOf(node);
    const cycle = [...path.slice(index), node].map(file => relative(root, file)).join(' -> ');
    cycles.add(cycle);
    return;
  }
  if (visited.has(node)) return;
  visiting.add(node);
  for (const dependency of graph.get(node) || []) visitGraph(dependency, [...path, node]);
  visiting.delete(node);
  visited.add(node);
}
for (const node of graph.keys()) visitGraph(node);

if (errors.length) {
  for (const error of errors) process.stderr.write(`[module-graph] ${error}\n`);
}
if (cycles.size) {
  for (const cycle of cycles) process.stderr.write(`[module-cycle] ${cycle}\n`);
}
process.stdout.write(`Module graph: ${files.length} archivos JS; ${[...graph.values()].reduce((sum, set) => sum + set.size, 0)} dependencias locales; ${errors.length} referencias sin resolver; ${cycles.size} ciclos.\n`);
if (errors.length || cycles.size) process.exitCode = 1;
