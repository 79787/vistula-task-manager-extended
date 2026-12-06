/**
 * Derive statistics from a complete REST snapshot.
 * Unknown categories and uncategorized tasks remain visible, while categories
 * with no tasks receive a zero count. No task or category objects are mutated.
 */
export function calculateStatistics(tasks = [], categories = []) {
  if (!Array.isArray(tasks) || !Array.isArray(categories)) {
    throw new TypeError('Tasks and categories must be arrays.');
  }

  const categoryCounts = new Map();
  const uncategorizedKey = Symbol('uncategorized');
  for (const category of categories) {
    if (!category || category.id == null || category.id === '') continue;
    const id = String(category.id);
    categoryCounts.set(id, {
      id,
      name: category.name || 'Unnamed category',
      count: 0,
    });
  }

  let completed = 0;
  for (const task of tasks) {
    if (!task || typeof task !== 'object') {
      throw new TypeError('Every task must be an object.');
    }
    if (task.is_completed === true) completed += 1;

    const hasCategory = task.category_id != null && task.category_id !== '';
    const id = hasCategory ? String(task.category_id) : null;
    const key = hasCategory ? id : uncategorizedKey;
    if (!categoryCounts.has(key)) {
      const joinedCategory = task.categories;
      const joinedName = hasCategory && joinedCategory
        && String(joinedCategory.id) === id && joinedCategory.name;
      categoryCounts.set(key, {
        id,
        name: hasCategory ? joinedName || 'Unknown category' : 'Uncategorized',
        count: 0,
      });
    }
    categoryCounts.get(key).count += 1;
  }

  const total = tasks.length;
  return {
    total,
    completed,
    incomplete: total - completed,
    completionPercentage: total === 0 ? 0 : (completed / total) * 100,
    tasksByCategory: [...categoryCounts.values()].sort((a, b) => (
      String(a.name).localeCompare(String(b.name))
      || String(a.id ?? '').localeCompare(String(b.id ?? ''))
    )),
  };
}

function formatPercentage(value) {
  return `${Number(value.toFixed(1))}%`;
}

function initializeStatisticsPage() {
  const refreshButton = document.getElementById('refresh-statistics');
  const results = document.getElementById('statistics-results');
  const status = document.getElementById('statistics-status');
  const errorMessage = document.getElementById('statistics-error');
  if (!refreshButton || !results || !status || !errorMessage) return;

  const author = document.getElementById('statistics-author');
  const authorId = document.querySelector('meta[name="statistics-author-student-id"]')
    ?.content.trim();
  if (author) {
    author.textContent = authorId && authorId !== 'REPLACE_WITH_PARTNER_STUDENT_ID'
      ? `Statistics page author · Student ID: ${authorId}`
      : 'Statistics page author · Student ID: REPLACE_WITH_PARTNER_STUDENT_ID (set your student ID before submitting)';
  }

  let hasSnapshot = false;

  function renderStatistics(statistics) {
    document.getElementById('statistics-total').textContent = String(statistics.total);
    document.getElementById('statistics-completed').textContent = String(statistics.completed);
    document.getElementById('statistics-incomplete').textContent = String(statistics.incomplete);
    const percentage = formatPercentage(statistics.completionPercentage);
    document.getElementById('statistics-percentage').textContent = percentage;
    const progress = document.getElementById('statistics-progress');
    progress.value = statistics.completionPercentage;
    progress.textContent = percentage;

    const rows = document.getElementById('statistics-category-rows');
    const fragment = document.createDocumentFragment();
    for (const category of statistics.tasksByCategory) {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = String(category.name);
      const count = document.createElement('td');
      count.textContent = String(category.count);
      row.append(name, count);
      fragment.append(row);
    }
    rows.replaceChildren(fragment);
    document.querySelector('.statistics-category-table').hidden = statistics.tasksByCategory.length === 0;
    document.getElementById('statistics-category-empty').hidden = statistics.tasksByCategory.length !== 0;
    document.getElementById('statistics-no-tasks').hidden = statistics.total !== 0;

    const now = new Date();
    const updated = document.getElementById('statistics-updated');
    updated.replaceChildren(document.createTextNode('Last refreshed: '));
    const time = document.createElement('time');
    time.dateTime = now.toISOString();
    time.textContent = now.toLocaleString('en-GB');
    updated.append(time);
    results.hidden = false;
    status.textContent = `Statistics updated. ${statistics.total} ${statistics.total === 1 ? 'task' : 'tasks'}; ${percentage} completed.`;
  }

  async function refreshStatistics() {
    refreshButton.disabled = true;
    results.setAttribute('aria-busy', 'true');
    errorMessage.hidden = true;
    errorMessage.textContent = '';
    status.textContent = hasSnapshot ? 'Refreshing live statistics...' : 'Loading live statistics...';
    try {
      // Lazy loading keeps the exported calculation usable without a browser.
      const { getTasks, getCategories } = await import('./api.js');
      const [tasks, categories] = await Promise.all([
        getTasks({ status: 'all' }),
        getCategories(),
      ]);
      renderStatistics(calculateStatistics(tasks, categories));
      hasSnapshot = true;
    } catch (error) {
      status.textContent = hasSnapshot ? 'Showing the last successfully loaded statistics.' : '';
      errorMessage.textContent = 'Statistics could not be loaded. Check your connection and try Refresh Statistics.';
      errorMessage.hidden = false;
      console.error('Unable to load statistics.', error);
    } finally {
      results.setAttribute('aria-busy', 'false');
      refreshButton.disabled = false;
    }
  }

  refreshButton.addEventListener('click', refreshStatistics);
  void refreshStatistics();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeStatisticsPage, { once: true });
  } else {
    initializeStatisticsPage();
  }
}
