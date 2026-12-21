/*
 * Bundled sample codebase for the Codebase Graph Explorer.
 * UMD module: window.SampleCodebase in the browser, module.exports in Node.
 *
 * Fifteen small modules shaped like a real app: entry point, router, auth,
 * database, cache, metrics, an api/ folder (with an index.js barrel),
 * utilities, logger, config, validation, a UI component — plus deliberate
 * teaching cases, labelled here so the evaluation checks are auditable:
 *   - a real import cycle: src/cache.js <-> src/metrics.js
 *   - an orphan module nothing imports: src/legacy-report.js
 *   - an external import reported but excluded from the graph: 'react'
 *   - mixed styles: ES imports (default, named, extensionless, folder
 *     index) and one CommonJS require()
 * The sources are plain strings; nothing here is executed.
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.SampleCodebase = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ENTRY = 'src/index.js';

  var modules = [
    {
      id: 'src/index.js',
      source: [
        "// Application entry point: wire config, logging, routing, and UI.",
        "import { createRouter } from './router.js';",
        "import { loadConfig } from './config';",
        "import * as logger from './logger.js';",
        "import { App } from './components/App.js';",
        "",
        "function main() {",
        "  const settings = loadConfig();",
        "  logger.info('starting on port ' + settings.port);",
        "  const router = createRouter(settings);",
        "  router.listen(settings.port);",
        "  return App(settings);",
        "}",
        "",
        "const boot = () => {",
        "  try {",
        "    main();",
        "  } catch (err) {",
        "    logger.error('boot failed: ' + err.message);",
        "  }",
        "};",
        "",
        "boot();",
        ""
      ].join('\n')
    },
    {
      id: 'src/router.js',
      source: [
        "// HTTP routing: match a path, authenticate, validate, dispatch.",
        "import { verifyToken } from './auth.js';",
        "import { createApi } from './api';",
        "import { validateInput } from './validation.js';",
        "",
        "export function createRouter(settings) {",
        "  const api = createApi(settings);",
        "  return {",
        "    listen: function (port) {",
        "      handleRequest(api, '/users', port);",
        "    }",
        "  };",
        "}",
        "",
        "const matchRoute = (path) => {",
        "  if (path === '/users') return 'users';",
        "  if (path === '/health') return 'health';",
        "  return 'not-found';",
        "};",
        "",
        "const handleRequest = (api, path, port) => {",
        "  const route = matchRoute(path);",
        "  const session = verifyToken('token-from-header');",
        "  const clean = validateInput(path);",
        "  if (route === 'users' && session) {",
        "    return api.listUsers(clean, port);",
        "  }",
        "  return null;",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/auth.js',
      source: [
        "// Authentication: sessions backed by the database and the cache.",
        "import { query } from './db.js';",
        "import { createCache } from './cache.js';",
        "import * as logger from './logger.js';",
        "import { hashString } from './utils.js';",
        "",
        "const sessions = createCache();",
        "",
        "export function login(email, password) {",
        "  const rows = query('select user by email', [email]);",
        "  if (rows.length === 0) return null;",
        "  if (rows[0].passwordHash !== hashString(password)) return null;",
        "  const session = createSession(rows[0].id);",
        "  logger.info('login ok for ' + email);",
        "  return session;",
        "}",
        "",
        "export function logout(token) {",
        "  sessions.invalidate(token);",
        "  logger.info('logout');",
        "}",
        "",
        "export function verifyToken(token) {",
        "  const cached = sessions.get(token);",
        "  if (cached) return cached;",
        "  const rows = query('select session by token', [token]);",
        "  return rows.length > 0 ? rows[0] : null;",
        "}",
        "",
        "const createSession = (userId) => {",
        "  const token = hashString(userId + ':' + Date.now());",
        "  sessions.set(token, { userId: userId });",
        "  return token;",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/db.js',
      source: [
        "// Thin database wrapper over the configured connection string.",
        "import { loadConfig } from './config.js';",
        "import * as logger from './logger.js';",
        "",
        "let connection = null;",
        "",
        "export function connect() {",
        "  const settings = loadConfig();",
        "  connection = { url: settings.databaseUrl, open: true };",
        "  logger.info('database connected');",
        "  return connection;",
        "}",
        "",
        "export function query(sql, params) {",
        "  if (!connection) connect();",
        "  logger.info('query: ' + sql);",
        "  return params && params.length > 0 ? [{ id: 1 }] : [];",
        "}",
        "",
        "export function close() {",
        "  if (connection) connection.open = false;",
        "  connection = null;",
        "}",
        ""
      ].join('\n')
    },
    {
      id: 'src/cache.js',
      source: [
        "// In-memory cache. NOTE: imports metrics, and metrics imports back",
        "// from here to report cache size — a deliberate import cycle.",
        "import { recordHit, recordMiss } from './metrics.js';",
        "import { loadConfig } from './config.js';",
        "",
        "class Cache {",
        "  constructor(limit) {",
        "    this.limit = limit;",
        "    this.store = new Map();",
        "  }",
        "",
        "  get(key) {",
        "    if (this.store.has(key)) {",
        "      recordHit();",
        "      return this.store.get(key);",
        "    }",
        "    recordMiss();",
        "    return null;",
        "  }",
        "",
        "  set(key, value) {",
        "    if (this.store.size >= this.limit) {",
        "      const oldest = this.store.keys().next().value;",
        "      this.store.delete(oldest);",
        "    }",
        "    this.store.set(key, value);",
        "  }",
        "",
        "  invalidate(key) {",
        "    this.store.delete(key);",
        "  }",
        "}",
        "",
        "let shared = null;",
        "",
        "export function createCache() {",
        "  if (!shared) {",
        "    const settings = loadConfig();",
        "    shared = new Cache(settings.cacheLimit);",
        "  }",
        "  return shared;",
        "}",
        "",
        "export function cacheSize() {",
        "  return shared ? shared.store.size : 0;",
        "}",
        ""
      ].join('\n')
    },
    {
      id: 'src/metrics.js',
      source: [
        "// Counters for cache behaviour. Imports cacheSize from cache.js,",
        "// which imports recordHit/recordMiss from here: the cycle.",
        "import { cacheSize } from './cache.js';",
        "import * as logger from './logger.js';",
        "",
        "let hits = 0;",
        "let misses = 0;",
        "",
        "export function recordHit() {",
        "  hits += 1;",
        "}",
        "",
        "export function recordMiss() {",
        "  misses += 1;",
        "}",
        "",
        "export const snapshot = () => {",
        "  const total = hits + misses;",
        "  const hitRate = total === 0 ? 0 : hits / total;",
        "  logger.info('cache hit rate ' + hitRate);",
        "  return { hits: hits, misses: misses, size: cacheSize() };",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/api/index.js',
      source: [
        "// Barrel module: the public surface of the api/ folder.",
        "import { listUsers, getUser } from './users.js';",
        "import { request } from './client.js';",
        "",
        "export function createApi(settings) {",
        "  return {",
        "    listUsers: listUsers,",
        "    getUser: getUser,",
        "    health: function () {",
        "      return request(settings, '/health');",
        "    }",
        "  };",
        "}",
        ""
      ].join('\n')
    },
    {
      id: 'src/api/client.js',
      source: [
        "// HTTP client. Uses CommonJS require for config, on purpose:",
        "// mixed module systems are what real codebases look like.",
        "const config = require('../config.js');",
        "import * as logger from '../logger.js';",
        "import { snapshot } from '../metrics.js';",
        "",
        "export function request(settings, path) {",
        "  const base = settings ? settings.apiBase : config.loadConfig().apiBase;",
        "  logger.info('request ' + base + path);",
        "  return { status: 200, path: path, metrics: snapshot() };",
        "}",
        "",
        "export const getJson = (settings, path) => {",
        "  const response = request(settings, path);",
        "  return response.status === 200 ? response : null;",
        "};",
        "",
        "export const postJson = (settings, path, body) => {",
        "  logger.info('post ' + path + ' bytes ' + JSON.stringify(body).length);",
        "  return request(settings, path);",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/api/users.js',
      source: [
        "// User endpoints: auth-checked, validated, cache-backed.",
        "import { getJson } from './client.js';",
        "import { verifyToken } from '../auth.js';",
        "import { validateInput } from '../validation.js';",
        "import { createCache } from '../cache.js';",
        "",
        "const cache = createCache();",
        "",
        "export function getUser(settings, id, token) {",
        "  if (!verifyToken(token)) return null;",
        "  const cached = cache.get('user:' + id);",
        "  if (cached) return cached;",
        "  const user = getJson(settings, '/users/' + validateInput(id));",
        "  cache.set('user:' + id, user);",
        "  return user;",
        "}",
        "",
        "export function listUsers(settings, token) {",
        "  if (!verifyToken(token)) return [];",
        "  return getJson(settings, '/users') || [];",
        "}",
        "",
        "export function updateUser(settings, id, patch, token) {",
        "  if (!verifyToken(token)) return null;",
        "  cache.invalidate('user:' + id);",
        "  return getJson(settings, '/users/' + validateInput(id));",
        "}",
        ""
      ].join('\n')
    },
    {
      id: 'src/utils.js',
      source: [
        "// Small pure helpers. Imports nothing: a leaf of the graph.",
        "",
        "export function hashString(text) {",
        "  let hash = 5381;",
        "  for (let i = 0; i < text.length; i++) {",
        "    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;",
        "  }",
        "  return String(hash >>> 0);",
        "}",
        "",
        "export function slugify(text) {",
        "  return text.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');",
        "}",
        "",
        "export const clamp = (value, min, max) => {",
        "  return Math.min(max, Math.max(min, value));",
        "};",
        "",
        "export const debounce = (fn, waitMs) => {",
        "  let timer = null;",
        "  return function () {",
        "    clearTimeout(timer);",
        "    timer = setTimeout(fn, waitMs);",
        "  };",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/logger.js',
      source: [
        "// Leveled logging, configured once from config.js.",
        "import { loadConfig } from './config.js';",
        "",
        "const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };",
        "",
        "function log(level, message) {",
        "  const settings = loadConfig();",
        "  if (LEVELS[level] >= LEVELS[settings.logLevel]) {",
        "    console.log('[' + level + '] ' + message);",
        "  }",
        "}",
        "",
        "export const info = (message) => log('info', message);",
        "export const warn = (message) => log('warn', message);",
        "export const error = (message) => log('error', message);",
        ""
      ].join('\n')
    },
    {
      id: 'src/config.js',
      source: [
        "// Central configuration. Imports nothing: the other leaf, and the",
        "// module half the codebase depends on.",
        "",
        "const DEFAULTS = {",
        "  port: 8080,",
        "  databaseUrl: 'postgres://localhost/app',",
        "  apiBase: 'https://api.example.com',",
        "  cacheLimit: 500,",
        "  logLevel: 'info'",
        "};",
        "",
        "export function loadConfig(overrides) {",
        "  return Object.assign({}, DEFAULTS, overrides || {});",
        "}",
        "",
        "export const getSetting = (key) => {",
        "  return loadConfig()[key];",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/validation.js',
      source: [
        "// Input validation built on the shared string helpers.",
        "import { slugify, clamp } from './utils.js';",
        "",
        "export function validateInput(value) {",
        "  const text = String(value === null || value === undefined ? '' : value);",
        "  return slugify(text).slice(0, clamp(text.length, 1, 64));",
        "}",
        "",
        "export const isEmail = (text) => {",
        "  return /^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(text);",
        "};",
        "",
        "export const sanitize = (text) => {",
        "  return slugify(text).replace(/^-+|-+$/g, '');",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/legacy-report.js',
      source: [
        "// Legacy weekly report. Nothing imports this module any more:",
        "// it is the orphan the graph analysis should flag as dead code.",
        "import { slugify } from './utils.js';",
        "import * as logger from './logger.js';",
        "",
        "export function buildReport(rows) {",
        "  logger.warn('legacy report generated');",
        "  return rows.map(formatRow).join('\\n');",
        "}",
        "",
        "const formatRow = (row) => {",
        "  return slugify(row.name) + ',' + row.total;",
        "};",
        ""
      ].join('\n')
    },
    {
      id: 'src/components/App.js',
      source: [
        "// Root UI component. 'react' is an external package: reported by",
        "// the analyser, but excluded from the internal dependency graph.",
        "import React from 'react';",
        "import { listUsers } from '../api/users.js';",
        "import { slugify } from '../utils.js';",
        "",
        "export function App(settings) {",
        "  const users = listUsers(settings, 'ui-token');",
        "  return React.createElement('main', null, renderHeader(users));",
        "}",
        "",
        "const renderHeader = (users) => {",
        "  const title = slugify('Team Directory');",
        "  return React.createElement('h1', { id: title }, 'Users: ' + users.length);",
        "};",
        ""
      ].join('\n')
    }
  ];

  /*
   * Hand-labelled evaluation checks. Every expected value below was
   * derived by reading the sources above (counting imports, tracing
   * paths by hand), not by running the analyser — that is what makes
   * them a check on the code rather than a snapshot of its output.
   * PageRank's winner is the instructive one: logger.js has the highest
   * in-degree (6 importers) but its only out-edge points at config.js, so
   * all of logger's rank flows into config — which is also a dangling
   * sink (out-degree 0) with 5 importers of its own. Config therefore
   * accumulates the most rank despite fewer importers: PageRank rewards
   * being depended on by well-connected modules, not raw in-degree.
   */
  var checks = [
    {
      id: 'module-count', type: 'moduleCount', expected: 15,
      label: 'Bundled codebase has 15 modules'
    },
    {
      id: 'edge-count', type: 'edgeCount', expected: 32,
      label: '32 internal import edges (counted by hand per module)'
    },
    {
      id: 'cycle-members', type: 'cycleMembers',
      expected: ['src/cache.js', 'src/metrics.js'],
      label: 'Only cycle is cache.js <-> metrics.js'
    },
    {
      id: 'orphan', type: 'orphans',
      expected: ['src/legacy-report.js'],
      label: 'Only orphan (in-degree 0, not the entry) is legacy-report.js'
    },
    {
      id: 'external', type: 'externalImports',
      expected: ['react'],
      label: "Only external import is 'react', excluded from the graph"
    },
    {
      id: 'bfs-reachable', type: 'bfsReachableCount',
      from: 'src/index.js', expected: 14,
      label: 'BFS from entry reaches 14 of 15 modules (all but the orphan)'
    },
    {
      id: 'dfs-reachable', type: 'dfsReachableCount',
      from: 'src/index.js', expected: 14,
      label: 'DFS from entry reaches the same 14 modules'
    },
    {
      id: 'path-entry-metrics', type: 'shortestPathLength',
      from: 'src/index.js', to: 'src/metrics.js', expected: 4,
      label: 'Shortest path index.js -> metrics.js is 4 edges (via router/auth/cache)'
    },
    {
      id: 'path-entry-utils', type: 'shortestPathLength',
      from: 'src/index.js', to: 'src/utils.js', expected: 2,
      label: 'Shortest path index.js -> utils.js is 2 edges (via App)'
    },
    {
      id: 'path-router-metrics', type: 'shortestPathLength',
      from: 'src/router.js', to: 'src/metrics.js', expected: 3,
      label: 'Shortest path router.js -> metrics.js is 3 edges'
    },
    {
      id: 'path-auth-config', type: 'shortestPathLength',
      from: 'src/auth.js', to: 'src/config.js', expected: 2,
      label: 'Shortest path auth.js -> config.js is 2 edges (via db/cache/logger)'
    },
    {
      id: 'path-unreachable', type: 'shortestPathLength',
      from: 'src/index.js', to: 'src/legacy-report.js', expected: null,
      label: 'index.js -> legacy-report.js is unreachable (orphan)'
    },
    {
      id: 'top-pagerank', type: 'topPageRank',
      expected: 'src/config.js',
      label: 'Most central module by PageRank is config.js (sink fed by logger, in-degree 5)'
    },
    {
      id: 'fn-cache', type: 'functionCount',
      module: 'src/cache.js', expected: 5,
      label: 'cache.js defines 5 functions (3 class methods + createCache + cacheSize)'
    },
    {
      id: 'fn-utils', type: 'functionCount',
      module: 'src/utils.js', expected: 4,
      label: 'utils.js defines 4 functions (2 declarations + 2 arrows)'
    },
    {
      id: 'fn-index', type: 'functionCount',
      module: 'src/index.js', expected: 2,
      label: 'index.js defines 2 functions (main + boot)'
    },
    {
      id: 'fn-api-index', type: 'functionCount',
      module: 'src/api/index.js', expected: 1,
      label: 'api/index.js defines 1 function (createApi; inline methods not counted)'
    }
  ];

  return { entry: ENTRY, modules: modules, checks: checks };
});
