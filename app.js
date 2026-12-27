(() => {
  'use strict';

  const STORAGE_KEY = 'personal_dashboard_state_v1';
  const RING_CIRCUMFERENCE = 2 * Math.PI * 50;

  const CATEGORIES = [
    { name: 'Work', color: '#2563eb' },
    { name: 'Personal', color: '#0d9488' },
    { name: 'Health', color: '#16a34a' },
    { name: 'Learning', color: '#d97706' },
  ];

  const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

  const DEFAULT_TASKS = [
    { id: 't-1', title: 'Review weekly goals and top priorities', category: 'Work', priority: 'high', due: 'Today', completed: true },
    { id: 't-2', title: 'Send project status summary to the team', category: 'Work', priority: 'high', due: 'Today', completed: false },
    { id: 't-3', title: 'Go for a 30-minute walk outdoors', category: 'Health', priority: 'medium', due: 'Today', completed: true },
    { id: 't-4', title: 'Plan grocery list for the week', category: 'Personal', priority: 'low', due: 'Tomorrow', completed: false },
    { id: 't-5', title: 'Read 20 pages of current book', category: 'Learning', priority: 'medium', due: 'Today', completed: false },
    { id: 't-6', title: 'Hydrate and stretch after deep work', category: 'Health', priority: 'low', due: 'Today', completed: true },
    { id: 't-7', title: 'Practice keyboard shortcuts and cleanup inbox', category: 'Work', priority: 'medium', due: 'This week', completed: false },
  ];

  const DEFAULT_NOTES = 'Focus on finishing the high-priority status summary before noon.\nKeep the evening clear for reading and unwinding.';

  let state = {
    tasks: [],
    filter: 'all',
    categoryFilter: null,
    search: '',
    sort: 'default',
    notes: '',
    theme: 'light',
    editingId: null,
  };

  let undoSnapshot = null;
  let toastTimer = null;
  let notesSaveTimer = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function loadStorage() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveStorage() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tasks: state.tasks,
          notes: state.notes,
          theme: state.theme,
        })
      );
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }

  function initState() {
    const saved = loadStorage();
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (saved && Array.isArray(saved.tasks)) {
      state.tasks = saved.tasks;
      state.notes = typeof saved.notes === 'string' ? saved.notes : '';
      state.theme = saved.theme === 'dark' || saved.theme === 'light' ? saved.theme : prefersDark ? 'dark' : 'light';
    } else {
      state.tasks = DEFAULT_TASKS.map((t) => ({ ...t }));
      state.notes = DEFAULT_NOTES;
      state.theme = prefersDark ? 'dark' : 'light';
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const isDark = state.theme === 'dark';
    $('theme-icon-sun').classList.toggle('hidden', isDark);
    $('theme-icon-moon').classList.toggle('hidden', !isDark);
    $('theme-label').textContent = isDark ? 'Light' : 'Dark';
    const metaTheme = $('theme-color-meta');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0f1217' : '#f6f7f9');
    }
  }

  function updateGreeting() {
    const now = new Date();
    const hour = now.getHours();
    const greeting =
      hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('greeting').textContent = greeting;
    $('current-date').textContent = now.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getFilteredTasks() {
    const query = state.search.trim().toLowerCase();
    let list = state.tasks.filter((task) => {
      if (state.filter === 'active' && task.completed) return false;
      if (state.filter === 'completed' && !task.completed) return false;
      if (state.categoryFilter && task.category !== state.categoryFilter) return false;
      if (query && !task.title.toLowerCase().includes(query) && !task.category.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });

    if (state.sort === 'priority') {
      list = [...list].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
      });
    } else if (state.sort === 'status') {
      list = [...list].sort((a, b) => Number(a.completed) - Number(b.completed));
    } else if (state.sort === 'name') {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title));
    }

    return list;
  }

  function renderProgress() {
    const total = state.tasks.length;
    const completed = state.tasks.filter((t) => t.completed).length;
    const remaining = total - completed;
    const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
    const isComplete = total > 0 && completed === total;

    const ring = $('progress-ring-circle');
    const offset = RING_CIRCUMFERENCE - (percent / 100) * RING_CIRCUMFERENCE;
    ring.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
    ring.style.strokeDashoffset = `${offset}`;
    ring.classList.toggle('complete', isComplete);

    $('progress-ring-container').setAttribute('aria-valuenow', String(percent));
    $('progress-percent').textContent = `${percent}%`;

    const linear = $('linear-progress-fill');
    linear.style.width = `${percent}%`;
    linear.classList.toggle('complete', isComplete);

    $('metric-total').textContent = String(total);
    $('metric-completed').textContent = String(completed);
    $('metric-remaining').textContent = String(remaining);

    $('count-all').textContent = String(total);
    $('count-active').textContent = String(remaining);
    $('count-completed').textContent = String(completed);

    $('progress-summary').textContent = `${completed} of ${total} ${total === 1 ? 'task' : 'tasks'} completed`;

    const badge = $('progress-status-text');
    badge.classList.toggle('done', isComplete);

    if (total === 0) {
      badge.textContent = 'Ready';
      $('progress-message').textContent = 'Add a task to start tracking progress.';
    } else if (isComplete) {
      badge.textContent = 'All done';
      $('progress-message').textContent = 'Everything on your list is complete. Nice work!';
    } else if (percent >= 60) {
      badge.textContent = 'Almost there';
      $('progress-message').textContent = `Strong momentum — ${remaining} ${remaining === 1 ? 'item' : 'items'} left.`;
    } else {
      badge.textContent = 'In progress';
      const highLeft = state.tasks.filter((t) => !t.completed && t.priority === 'high').length;
      $('progress-message').textContent =
        highLeft > 0
          ? `${highLeft} high-priority ${highLeft === 1 ? 'task' : 'tasks'} remaining.`
          : `${remaining} ${remaining === 1 ? 'task' : 'tasks'} remaining for today.`;
    }

    $('clear-completed-btn').disabled = completed === 0;
    $('complete-visible-btn').disabled = remaining === 0;
  }

  function renderCategories() {
    const container = $('category-breakdown');
    $('clear-category-btn').classList.toggle('hidden', !state.categoryFilter);

    container.innerHTML = CATEGORIES.map((cat) => {
      const catTasks = state.tasks.filter((t) => t.category === cat.name);
      const done = catTasks.filter((t) => t.completed).length;
      const pct = catTasks.length === 0 ? 0 : Math.round((done / catTasks.length) * 100);
      const active = state.categoryFilter === cat.name ? 'active' : '';
      return `
        <button type="button" class="category-item ${active}" data-category="${escapeHtml(cat.name)}">
          <div class="category-row-top">
            <span class="category-name">
              <span class="category-dot" style="background-color: ${cat.color};"></span>
              ${escapeHtml(cat.name)}
            </span>
            <span class="muted tabular xs">${done}/${catTasks.length}</span>
          </div>
          <div class="category-bar-track">
            <div class="category-bar-fill" style="width: ${pct}%; background-color: ${cat.color};"></div>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderTasks() {
    const listEl = $('task-list');
    const emptyEl = $('empty-state');
    const tasks = getFilteredTasks();

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isSelected = btn.dataset.filter === state.filter;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    });

    const subtitle = state.categoryFilter
      ? `Showing ${state.categoryFilter} tasks`
      : 'Manage your day and mark items complete.';
    $('tasks-subtitle').textContent = subtitle;

    if (tasks.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      const hasFilters = state.filter !== 'all' || state.categoryFilter || state.search.trim() !== '';
      $('empty-title').textContent = state.tasks.length === 0 ? 'Your task list is empty' : 'No tasks match your view';
      $('empty-subtitle').textContent = hasFilters
        ? 'Try clearing your filters or search to see more tasks.'
        : 'Add your first task above to start tracking your progress.';
      $('empty-action-btn').classList.toggle('hidden', !hasFilters);
      return;
    }

    emptyEl.classList.add('hidden');
    listEl.innerHTML = tasks
      .map((task) => {
        const isEditing = state.editingId === task.id;
        const priorityLabel = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
        const dotColor = CATEGORIES.find((c) => c.name === task.category)?.color || '#6b7280';

        return `
          <li class="task-item ${task.completed ? 'completed' : ''}" data-id="${escapeHtml(task.id)}">
            <button
              type="button"
              class="task-check-btn ${task.completed ? 'checked' : ''}"
              data-action="toggle"
              aria-pressed="${task.completed}"
              aria-label="${task.completed ? 'Mark as incomplete' : 'Mark as complete'}: ${escapeHtml(task.title)}"
              title="${task.completed ? 'Mark incomplete' : 'Mark complete'}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </button>

            <div class="task-body">
              ${
                isEditing
                  ? `<input type="text" class="edit-input" data-edit-input="${escapeHtml(task.id)}" value="${escapeHtml(task.title)}" maxlength="140" aria-label="Edit task title" />`
                  : `<span class="task-title" data-action="start-edit" title="Double-click to edit">${escapeHtml(task.title)}</span>`
              }
              <div class="task-meta">
                <span class="badge">
                  <span class="category-dot" style="background-color: ${dotColor};"></span>
                  ${escapeHtml(task.category)}
                </span>
                <span class="badge badge-${escapeHtml(task.priority)}">${escapeHtml(priorityLabel)}</span>
                <span>${escapeHtml(task.due || 'Today')}</span>
              </div>
            </div>

            <div class="task-actions">
              <button
                type="button"
                class="complete-pill-btn ${task.completed ? 'is-done' : ''}"
                data-action="toggle"
              >${task.completed ? 'Undo' : 'Complete'}</button>
              <button type="button" class="icon-action-btn" data-action="edit" aria-label="Edit task" title="Edit task">
                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"></path>
                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
                </svg>
              </button>
              <button type="button" class="icon-action-btn delete" data-action="delete" aria-label="Delete task" title="Delete task">
                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 6h18"></path>
                  <path d="M8 6V4h8v2"></path>
                  <path d="M19 6l-1 14H6L5 6"></path>
                </svg>
              </button>
            </div>
          </li>
        `;
      })
      .join('');

    if (state.editingId) {
      const editInput = listEl.querySelector(`[data-edit-input="${CSS.escape(state.editingId)}"]`);
      if (editInput) {
        editInput.focus();
        editInput.setSelectionRange(editInput.value.length, editInput.value.length);
      }
    }
  }

  function renderAll() {
    renderProgress();
    renderCategories();
    renderTasks();
  }

  function showToast(message, snapshotTasks = null) {
    clearTimeout(toastTimer);
    undoSnapshot = snapshotTasks;
    $('toast-message').textContent = message;
    $('toast-undo-btn').classList.toggle('hidden', !snapshotTasks);
    $('toast').classList.remove('hidden');
    toastTimer = setTimeout(() => {
      $('toast').classList.add('hidden');
      undoSnapshot = null;
    }, 5500);
  }

  function addTask(title, category, priority, due) {
    const newTask = {
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      category,
      priority,
      due,
      completed: false,
    };
    state.tasks.unshift(newTask);
    saveStorage();
    renderAll();
    showToast(`Added "${title.length > 28 ? `${title.slice(0, 28)}…` : title}"`);
  }

  function toggleTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    saveStorage();
    renderAll();
  }

  function deleteTask(id) {
    const snapshot = state.tasks.map((t) => ({ ...t }));
    const target = state.tasks.find((t) => t.id === id);
    if (!target) return;
    state.tasks = state.tasks.filter((t) => t.id !== id);
    saveStorage();
    renderAll();
    showToast(`Deleted "${target.title.length > 24 ? `${target.title.slice(0, 24)}…` : target.title}"`, snapshot);
  }

  function commitEdit(id, newValue) {
    const trimmed = newValue.trim();
    if (trimmed) {
      const task = state.tasks.find((t) => t.id === id);
      if (task) task.title = trimmed;
      saveStorage();
    }
    state.editingId = null;
    renderAll();
  }

  function bindEvents() {
    $('theme-toggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      saveStorage();
    });

    $('reset-demo-btn').addEventListener('click', () => {
      const snapshot = state.tasks.map((t) => ({ ...t }));
      state.tasks = DEFAULT_TASKS.map((t) => ({ ...t }));
      state.filter = 'all';
      state.categoryFilter = null;
      state.search = '';
      $('search-input').value = '';
      saveStorage();
      renderAll();
      showToast('Sample tasks restored', snapshot);
    });

    $('add-task-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('new-task-title');
      const errorEl = $('form-error');
      const title = input.value.trim();
      if (!title) {
        errorEl.textContent = 'Please enter a task description.';
        errorEl.classList.remove('hidden');
        input.focus();
        return;
      }
      errorEl.classList.add('hidden');
      addTask(
        title,
        $('new-task-category').value,
        $('new-task-priority').value,
        $('new-task-due').value
      );
      input.value = '';
      input.focus();
    });

    $('new-task-title').addEventListener('input', () => {
      $('form-error').classList.add('hidden');
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        renderTasks();
      });
    });

    $('search-input').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTasks();
    });

    $('sort-select').addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderTasks();
    });

    $('category-breakdown').addEventListener('click', (e) => {
      const btn = e.target.closest('.category-item');
      if (!btn) return;
      const cat = btn.dataset.category;
      state.categoryFilter = state.categoryFilter === cat ? null : cat;
      renderAll();
    });

    $('clear-category-btn').addEventListener('click', () => {
      state.categoryFilter = null;
      renderAll();
    });

    $('empty-action-btn').addEventListener('click', () => {
      state.filter = 'all';
      state.categoryFilter = null;
      state.search = '';
      $('search-input').value = '';
      renderAll();
    });

    $('complete-visible-btn').addEventListener('click', () => {
      const snapshot = state.tasks.map((t) => ({ ...t }));
      const visibleIds = new Set(getFilteredTasks().map((t) => t.id));
      let changed = 0;
      state.tasks.forEach((t) => {
        if (visibleIds.has(t.id) && !t.completed) {
          t.completed = true;
          changed += 1;
        }
      });
      if (changed > 0) {
        saveStorage();
        renderAll();
        showToast(`Marked ${changed} ${changed === 1 ? 'task' : 'tasks'} complete`, snapshot);
      }
    });

    $('clear-completed-btn').addEventListener('click', () => {
      const completedCount = state.tasks.filter((t) => t.completed).length;
      if (completedCount === 0) return;
      const snapshot = state.tasks.map((t) => ({ ...t }));
      state.tasks = state.tasks.filter((t) => !t.completed);
      saveStorage();
      renderAll();
      showToast(`Cleared ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}`, snapshot);
    });

    $('task-list').addEventListener('click', (e) => {
      const item = e.target.closest('.task-item');
      if (!item) return;
      const id = item.dataset.id;
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      const action = actionEl.dataset.action;

      if (action === 'toggle') {
        toggleTask(id);
      } else if (action === 'delete') {
        deleteTask(id);
      } else if (action === 'edit') {
        state.editingId = id;
        renderTasks();
      }
    });

    $('task-list').addEventListener('dblclick', (e) => {
      const titleEl = e.target.closest('[data-action="start-edit"]');
      if (!titleEl) return;
      const item = titleEl.closest('.task-item');
      if (!item) return;
      state.editingId = item.dataset.id;
      renderTasks();
    });

    $('task-list').addEventListener('keydown', (e) => {
      const input = e.target.closest('[data-edit-input]');
      if (!input) return;
      const id = input.dataset.editInput;
      if (e.key === 'Enter') {
        e.preventDefault();
        commitEdit(id, input.value);
      } else if (e.key === 'Escape') {
        state.editingId = null;
        renderTasks();
      }
    });

    $('task-list').addEventListener(
      'blur',
      (e) => {
        const input = e.target.closest('[data-edit-input]');
        if (!input) return;
        const id = input.dataset.editInput;
        if (state.editingId === id) {
          commitEdit(id, input.value);
        }
      },
      true
    );

    $('toast-undo-btn').addEventListener('click', () => {
      if (!undoSnapshot) return;
      state.tasks = undoSnapshot;
      undoSnapshot = null;
      $('toast').classList.add('hidden');
      saveStorage();
      renderAll();
    });

    $('quick-notes').addEventListener('input', (e) => {
      state.notes = e.target.value;
      $('notes-status').textContent = 'Saving…';
      clearTimeout(notesSaveTimer);
      notesSaveTimer = setTimeout(() => {
        saveStorage();
        $('notes-status').textContent = 'Saved locally';
      }, 300);
    });
  }

  function setupPWA() {
    const installBtn = $('install-app-btn');
    const iosModal = $('ios-install-modal');
    const isStandalone =
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
    const isIOS = /iPad|iPhone|iPod/.test(window.navigator.userAgent) && !window.MSStream;

    let deferredPrompt = null;

    if (!isStandalone && isIOS && installBtn) {
      installBtn.classList.remove('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (!isStandalone && installBtn) {
        installBtn.classList.remove('hidden');
      }
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
          deferredPrompt.prompt();
          const { outcome } = await deferredPrompt.userChoice;
          if (outcome === 'accepted') {
            installBtn.classList.add('hidden');
          }
          deferredPrompt = null;
        } else if (isIOS && iosModal) {
          iosModal.classList.remove('hidden');
        }
      });
    }

    const closeModal = () => iosModal && iosModal.classList.add('hidden');
    if ($('ios-modal-close')) $('ios-modal-close').addEventListener('click', closeModal);
    if ($('ios-modal-done')) $('ios-modal-done').addEventListener('click', closeModal);
    if (iosModal) {
      iosModal.addEventListener('click', (e) => {
        if (e.target === iosModal) closeModal();
      });
    }

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      if (installBtn) installBtn.classList.add('hidden');
      showToast('App installed to your home screen');
    });

    window.addEventListener('offline', () => {
      showToast('You are offline — changes stay saved locally');
    });
    window.addEventListener('online', () => {
      showToast('Back online');
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Ignore registration errors in unsupported contexts
        });
      });
    }
  }

  initState();
  applyTheme();
  updateGreeting();
  $('quick-notes').value = state.notes;
  bindEvents();
  renderAll();
  setupPWA();
})();
