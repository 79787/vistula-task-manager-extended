// Native fetch + the Supabase/PostgREST Data API. No SDK or backend server.
const TABLES = { tasks: 'tm_ext_tasks', categories: 'tm_ext_categories' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let configPromise;

export function validateConfig(config) {
  if (!config || typeof config.supabaseUrl !== 'string' || typeof config.supabaseKey !== 'string') {
    throw new Error('Open config.json and enter supabaseUrl and your public Supabase key.');
  }
  const url = config.supabaseUrl.trim().replace(/\/+$/, '');
  const key = config.supabaseKey.trim();
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Enter your HTTPS Project URL in config.json.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('Use the HTTPS Project URL only, without /rest/v1 or other paths.');
  }
  if (url.includes('YOUR_PROJECT') || key.includes('PASTE_') || key.length < 20) {
    throw new Error('Setup needed: replace the example Project URL and public key in config.json.');
  }
  if (key.startsWith('sb_secret_')) {
    throw new Error('Do not publish a secret key. Use a publishable key (sb_publishable_...) instead.');
  }
  let legacy = false;
  if (key.startsWith('sb_publishable_')) {
    // Publishable keys are opaque API keys, not JWT bearer tokens.
  } else {
    try {
      const segment = key.split('.')[1];
      const payload = JSON.parse(atob(segment.replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.role !== 'anon') throw new Error('not-anon');
      legacy = true;
    } catch {
      throw new Error('Use a publishable key or a legacy anon key, never a service_role key or password.');
    }
  }
  return { supabaseUrl: url, supabaseKey: key, legacy };
}

async function loadConfig() {
  if (!configPromise) {
    configPromise = (async () => {
      const response = await fetch(new URL('./config.json', import.meta.url), { cache: 'no-store' });
      if (!response.ok) throw new Error('Cannot read config.json. Put it beside index.html in the repository root.');
      let config;
      try { config = await response.json(); } catch { throw new Error('config.json must contain valid JSON with double quotes.'); }
      return validateConfig(config);
    })().catch(error => { configPromise = undefined; throw error; });
  }
  return configPromise;
}

async function request(table, { method = 'GET', query = {}, body, count = false } = {}) {
  const config = await loadConfig();
  const url = new URL(`${config.supabaseUrl}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  const headers = { apikey: config.supabaseKey, Accept: 'application/json' };
  if (config.legacy) headers.Authorization = `Bearer ${config.supabaseKey}`;
  if (count) headers.Prefer = 'count=exact';
  if (method !== 'GET') {
    headers.Prefer = 'return=representation';
    headers['Content-Type'] = 'application/json';
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method, headers, signal: controller.signal, cache: 'no-store',
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const raw = await response.text();
    let data;
    try { data = raw ? JSON.parse(raw) : []; } catch { throw new Error('Supabase returned an unexpected response. Check the Project URL.'); }
    if (!response.ok) {
      const hints = {
        401: 'Check the public API key and Project URL.',
        403: 'Check the SQL grants and Row Level Security policies.',
        404: 'Run database.sql and enable the Supabase Data API for the public schema.',
        409: 'This category already exists, or the selected record has changed.'
      };
      throw new Error(`Supabase ${response.status}: ${data.message || hints[response.status] || 'Request failed.'} ${hints[response.status] || ''}`.trim());
    }
    if (!Array.isArray(data)) throw new Error('Expected a list of database records.');
    const range = response.headers.get('content-range');
    const match = range?.match(/\/(\d+)$/);
    return { data, total: match ? Number(match[1]) : null };
  } catch (error) {
    // A later explicit refresh should read any corrected configuration.
    configPromise = undefined;
    if (error.name === 'AbortError') throw new Error('Supabase timed out. Check your connection and whether the project is paused.');
    if (error instanceof TypeError) throw new Error('Cannot reach Supabase. Check the Project URL, internet connection and project status.');
    throw error;
  } finally { clearTimeout(timeout); }
}

async function getAll(table, query) {
  // Follow every page so the statistics never stop at the API's row limit.
  const all = [];
  let offset = 0;
  while (true) {
    const { data, total } = await request(table, { query: { ...query, limit: 500, offset }, count: true });
    all.push(...data);
    offset += data.length;
    if (data.length === 0 || (total !== null && offset >= total)) break;
  }
  return all;
}

function id(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Select an existing database record first.');
  return value;
}
function string(value, label, max, required = true) {
  if (typeof value !== 'string') throw new Error(`${label} must be text.`);
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max) throw new Error(`${label} must ${required ? 'contain 1' : 'contain 0'} to ${max} characters.`);
  return trimmed;
}
async function mutation(table, method, query, body) {
  const { data } = await request(table, { method, query, body });
  if (!data.length) throw new Error('The record was not found or the database policy denied this change. Refresh and try again.');
  return data[0];
}

export function getCategories() {
  return getAll(TABLES.categories, { select: 'id,name,created_at', order: 'name.asc,id.asc' });
}
export function getTasks({ categoryId = '', status = 'all' } = {}) {
  const query = {
    select: 'id,title,description,is_completed,category_id,created_at,categories:tm_ext_categories(id,name)',
    order: 'created_at.desc,id.desc'
  };
  if (categoryId) query.category_id = `eq.${id(categoryId)}`;
  if (!['all','completed','incomplete'].includes(status)) throw new Error('Choose a valid completion filter.');
  if (status !== 'all') query.is_completed = `eq.${status === 'completed'}`;
  return getAll(TABLES.tasks, query);
}
export function createCategory(name) {
  return mutation(TABLES.categories, 'POST', {}, { name: string(name, 'Category name', 80) });
}
export function createTask({ title, description = '', category_id }) {
  return mutation(TABLES.tasks, 'POST', {}, {
    title: string(title,'Task title',200), description: string(description,'Description',2000,false),
    category_id: id(category_id)
  });
}
export function updateTask(taskId, changes) {
  const body = {};
  if (Object.hasOwn(changes,'title')) body.title = string(changes.title,'Task title',200);
  if (Object.hasOwn(changes,'description')) body.description = string(changes.description,'Description',2000,false);
  if (Object.hasOwn(changes,'category_id')) body.category_id = id(changes.category_id);
  if (Object.hasOwn(changes,'is_completed')) {
    if (typeof changes.is_completed !== 'boolean') throw new Error('Completion status must be true or false.');
    body.is_completed = changes.is_completed;
  }
  if (!Object.keys(body).length) throw new Error('No supported task changes were provided.');
  return mutation(TABLES.tasks,'PATCH',{ id:`eq.${id(taskId)}` },body);
}
export function deleteTask(taskId) {
  return mutation(TABLES.tasks,'DELETE',{ id:`eq.${id(taskId)}` });
}
