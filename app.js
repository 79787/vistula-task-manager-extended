import { getTasks, getCategories, createTask, updateTask, deleteTask, createCategory } from './api.js';

const $ = (id) => document.getElementById(id);
const elements = {
  taskForm: $('task-form'), title: $('task-title'), description: $('task-description'),
  category: $('task-category'), saveTask: $('save-task'), cancelEdit: $('cancel-edit'),
  formHeading: $('form-heading'), formHelp: $('form-help'), editingLabel: $('editing-label'),
  categoryForm: $('category-form'), categoryName: $('category-name'), saveCategory: $('save-category'),
  categoryList: $('category-list'), categoryCount: $('category-count'), categoryHint: $('category-hint'),
  categoryFilter: $('category-filter'), statusFilter: $('status-filter'), clearFilters: $('clear-filters'),
  list: $('task-list'), visibleCount: $('visible-count'), refresh: $('refresh-button'),
  notice: $('notice'), connection: $('connection-message'),
};
let tasks = [];
let categories = [];
let editingId = null;
let busy = false;
let connected = false;

function showNotice(message, isError = false) {
  elements.notice.textContent = message;
  elements.notice.classList.toggle('message--error', isError);
  elements.notice.setAttribute('role', isError ? 'alert' : 'status');
  elements.notice.hidden = !message;
}

function updateControls() {
  elements.refresh.disabled = busy;
  elements.refresh.textContent = busy ? 'Please wait…' : 'Refresh tasks';
  elements.title.disabled = busy || !connected;
  elements.description.disabled = busy || !connected;
  elements.category.disabled = busy || !connected || categories.length === 0;
  elements.saveTask.disabled = busy || !connected || categories.length === 0;
  elements.cancelEdit.disabled = busy;
  elements.categoryName.disabled = busy || !connected;
  elements.saveCategory.disabled = busy || !connected;
  elements.categoryFilter.disabled = busy || !connected;
  elements.statusFilter.disabled = busy || !connected;
  elements.clearFilters.disabled = busy;
  elements.list.querySelectorAll('button').forEach((button) => { button.disabled = busy || !connected; });
}

function option(value, label) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  return item;
}

function populateCategories() {
  const selected = elements.category.value;
  const filtered = elements.categoryFilter.value;
  elements.category.replaceChildren();
  if (!categories.length) elements.category.append(option('', 'Create a category first'));
  else categories.forEach((category) => elements.category.append(option(category.id, category.name)));
  if (categories.some((category) => String(category.id) === selected)) elements.category.value = selected;
  elements.categoryFilter.replaceChildren(option('', 'All categories'));
  categories.forEach((category) => elements.categoryFilter.append(option(category.id, category.name)));
  if (categories.some((category) => String(category.id) === filtered)) elements.categoryFilter.value = filtered;
  elements.categoryHint.textContent = categories.length
    ? 'Every task belongs to one category.'
    : 'Add your first category below to start creating tasks.';
  elements.categoryCount.textContent = String(categories.length);
  elements.categoryList.replaceChildren();
  if (!categories.length) {
    const item = document.createElement('li');
    item.className = 'muted small';
    item.textContent = 'No categories yet. Add one to get started.';
    elements.categoryList.append(item);
  } else categories.forEach((category) => {
    const item = document.createElement('li');
    item.className = 'category-pill';
    const name = document.createElement('span');
    name.textContent = category.name;
    const count = document.createElement('span');
    count.className = 'pill-count';
    count.textContent = String(tasks.filter((task) => String(task.category_id) === String(category.id)).length);
    count.setAttribute('aria-label', `${count.textContent} tasks`);
    item.append(name, count);
    elements.categoryList.append(item);
  });
}

function emptyState(title, message, symbol = '✓') {
  const state = document.createElement('div');
  state.className = 'empty-state';
  const icon = document.createElement('span');
  icon.className = 'empty-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = symbol;
  const heading = document.createElement('h3');
  heading.textContent = title;
  const text = document.createElement('p');
  text.textContent = message;
  state.append(icon, heading, text);
  elements.list.replaceChildren(state);
}

function taskRow(task) {
  const row = document.createElement('article');
  row.className = `task-item${task.is_completed ? ' is-completed' : ''}`;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'task-toggle';
  toggle.setAttribute('aria-pressed', String(Boolean(task.is_completed)));
  toggle.setAttribute('aria-label', `${task.is_completed ? 'Mark as to do' : 'Mark completed'}: ${task.title}`);
  toggle.addEventListener('click', () => performMutation(
    () => updateTask(task.id, { is_completed: !task.is_completed }),
    task.is_completed ? 'Task moved back to your to-do list.' : 'Task marked as completed.',
  ));
  const content = document.createElement('div');
  content.className = 'task-content';
  const title = document.createElement('h3');
  title.className = 'task-title';
  title.textContent = task.title;
  content.append(title);
  if (task.description) {
    const description = document.createElement('p');
    description.className = 'task-description';
    description.textContent = task.description;
    content.append(description);
  }
  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const category = document.createElement('span');
  category.className = 'category-pill';
  category.textContent = task.categories?.name
    || categories.find((item) => String(item.id) === String(task.category_id))?.name
    || 'Category unavailable';
  const status = document.createElement('span');
  status.className = 'status-label';
  status.textContent = task.is_completed ? 'Completed' : 'To do';
  meta.append(category, status);
  content.append(meta);
  const actions = document.createElement('div');
  actions.className = 'task-actions';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Edit';
  edit.setAttribute('aria-label', `Edit task: ${task.title}`);
  edit.addEventListener('click', () => editTask(task));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'delete-task';
  remove.textContent = 'Delete';
  remove.setAttribute('aria-label', `Delete task: ${task.title}`);
  remove.addEventListener('click', () => {
    if (!window.confirm(`Delete “${task.title}”? This task will be permanently removed from the database.`)) return;
    performMutation(() => deleteTask(task.id), 'Task deleted.', () => {
      if (String(editingId) === String(task.id)) resetTaskForm();
    });
  });
  actions.append(edit, remove);
  row.append(toggle, content, actions);
  return row;
}

function renderTasks() {
  const category = elements.categoryFilter.value;
  const status = elements.statusFilter.value;
  const visible = tasks.filter((task) => (!category || String(task.category_id) === category)
    && (status === 'all' || (status === 'completed' ? task.is_completed : !task.is_completed)));
  $('total-count').textContent = String(tasks.length);
  $('pending-count').textContent = String(tasks.filter((task) => !task.is_completed).length);
  $('completed-count').textContent = String(tasks.filter((task) => task.is_completed).length);
  elements.visibleCount.textContent = `${visible.length} ${visible.length === 1 ? 'task' : 'tasks'} shown${category || status !== 'all' ? ` of ${tasks.length}` : ''}`;
  elements.clearFilters.hidden = !category && status === 'all';
  if (!visible.length) {
    emptyState(tasks.length ? 'No tasks match these filters' : 'A fresh start', tasks.length
      ? 'Try another category or status, or clear the filters to see all your tasks.'
      : categories.length ? 'Create your first task using the form. Small steps count.' : 'Add a category, then create your first task.');
  } else {
    elements.list.replaceChildren(...visible.map(taskRow));
  }
  updateControls();
}

function resetTaskForm() {
  editingId = null;
  elements.taskForm.reset();
  elements.title.setCustomValidity('');
  elements.formHeading.textContent = 'Create a task';
  elements.formHelp.textContent = 'Give it a name and a place to belong.';
  elements.saveTask.textContent = 'Create task';
  elements.cancelEdit.hidden = true;
  elements.editingLabel.hidden = true;
}

function editTask(task) {
  if (busy) return;
  editingId = task.id;
  elements.title.value = task.title;
  elements.description.value = task.description || '';
  elements.category.value = String(task.category_id);
  elements.title.setCustomValidity('');
  elements.formHeading.textContent = 'Edit task';
  elements.formHelp.textContent = 'Update the details or move it to another category.';
  elements.saveTask.textContent = 'Save changes';
  elements.cancelEdit.hidden = false;
  elements.editingLabel.hidden = false;
  elements.taskForm.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  elements.title.focus({ preventScroll: true });
}

async function loadData() {
  const [loadedCategories, loadedTasks] = await Promise.all([getCategories(), getTasks()]);
  if (!Array.isArray(loadedCategories) || !Array.isArray(loadedTasks)) throw new Error('The database returned an unexpected response. Check your API configuration.');
  categories = loadedCategories;
  tasks = loadedTasks;
  connected = true;
  elements.connection.hidden = true;
  populateCategories();
  renderTasks();
}

function connectionError(error) {
  const detail = error instanceof Error ? error.message : 'The database could not be reached.';
  connected = false;
  elements.connection.textContent = `Unable to connect to the database. ${detail} If this is your first visit, complete the Supabase setup in the README, then select Refresh tasks.`;
  elements.connection.hidden = false;
  elements.visibleCount.textContent = 'Workspace unavailable';
  emptyState('Connect your workspace', 'Tasks are stored in Supabase. Complete the database configuration to create and manage tasks.', '!');
  updateControls();
}

async function refreshWorkspace() {
  if (busy) return;
  busy = true;
  elements.list.setAttribute('aria-busy', 'true');
  updateControls();
  showNotice('');
  try { await loadData(); } catch (error) { connectionError(error); }
  finally { busy = false; elements.list.setAttribute('aria-busy', 'false'); updateControls(); }
}

async function performMutation(operation, successMessage, afterSuccess = null) {
  if (busy || !connected) return;
  busy = true;
  updateControls();
  showNotice('');
  let saved = false;
  try {
    const result = await operation();
    saved = true;
    afterSuccess?.(result);
    await loadData();
    showNotice(successMessage);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Please try again.';
    showNotice(saved ? `${successMessage} The updated list could not be reloaded: ${detail} Select Refresh tasks to try again.` : `The change could not be saved. ${detail}`, true);
  } finally { busy = false; updateControls(); }
}

elements.taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = elements.title.value.trim();
  elements.title.setCustomValidity(title ? '' : 'Enter a task title with at least one visible character.');
  if (!elements.taskForm.reportValidity()) return;
  const categoryId = elements.category.value;
  if (!categories.some((category) => String(category.id) === categoryId)) {
    showNotice('Choose an existing category for this task.', true);
    return;
  }
  const data = { title, description: elements.description.value.trim(), category_id: categoryId };
  const wasEditing = editingId !== null;
  const id = editingId;
  performMutation(() => wasEditing ? updateTask(id, data) : createTask(data), wasEditing ? 'Task updated.' : 'Task created.', resetTaskForm);
});
elements.title.addEventListener('input', () => elements.title.setCustomValidity(''));
elements.categoryName.addEventListener('input', () => elements.categoryName.setCustomValidity(''));
elements.categoryForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = elements.categoryName.value.trim();
  elements.categoryName.setCustomValidity(name ? '' : 'Enter a category name with at least one visible character.');
  if (!elements.categoryForm.reportValidity()) return;
  if (categories.some((category) => category.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showNotice('That category already exists. Choose a different name.', true);
    return;
  }
  performMutation(() => createCategory(name), 'Category created. You can now assign tasks to it.', () => elements.categoryForm.reset());
});
elements.cancelEdit.addEventListener('click', () => { resetTaskForm(); elements.title.focus(); });
elements.categoryFilter.addEventListener('change', renderTasks);
elements.statusFilter.addEventListener('change', renderTasks);
elements.clearFilters.addEventListener('click', () => {
  elements.categoryFilter.value = '';
  elements.statusFilter.value = 'all';
  renderTasks();
});
elements.refresh.addEventListener('click', refreshWorkspace);
refreshWorkspace();
