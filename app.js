(() => {
  'use strict';

  const STORAGE_KEY = 'personal_dashboard_state_v2';
  const RING_CIRCUMFERENCE = 2 * Math.PI * 50;

  const CATEGORIES = [
    { name: 'Work', color: '#2563eb' },
    { name: 'Personal', color: '#0d9488' },
    { name: 'Health', color: '#16a34a' },
    { name: 'Learning', color: '#d97706' },
  ];

  const CATEGORY_NAMES = CATEGORIES.map((c) => c.name);
  const PRIORITIES = ['high', 'medium', 'low'];
  const DUES = ['Today', 'Tomorrow', 'This week', 'Later'];
  const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

  let state = {
    tasks: [],
    filter: 'all',
    categoryFilter: null,
    search: '',
    sort: 'default',
    notes: '',
    theme: 'light',
    editingId: null,
    voiceLang: 'ms-MY',
    geminiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
  };

  let previewTasks = [];
  let recognition = null;
  let isListening = false;
  let baseTranscript = '';
  let undoSnapshot = null;
  let toastTimer = null;
  let notesSaveTimer = null;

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
          voiceLang: state.voiceLang,
          geminiKey: state.geminiKey,
          geminiModel: state.geminiModel,
        })
      );
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }

  function initState() {
    const saved = loadStorage();
    const prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (saved) {
      state.tasks = Array.isArray(saved.tasks) ? saved.tasks : [];
      state.notes = typeof saved.notes === 'string' ? saved.notes : '';
      state.theme =
        saved.theme === 'dark' || saved.theme === 'light'
          ? saved.theme
          : prefersDark
          ? 'dark'
          : 'light';
      state.voiceLang =
        saved.voiceLang === 'en-US' || saved.voiceLang === 'ms-MY'
          ? saved.voiceLang
          : 'ms-MY';
      state.geminiKey = typeof saved.geminiKey === 'string' ? saved.geminiKey : '';
      state.geminiModel =
        saved.geminiModel === 'gemini-3.8-flash' || saved.geminiModel === 'gemini-3.5-flash-lite'
          ? saved.geminiModel
          : 'gemini-3.5-flash-lite';
    } else {
      state.tasks = [];
      state.notes = '';
      state.theme = prefersDark ? 'dark' : 'light';
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const isDark = state.theme === 'dark';
    $('theme-icon-sun').classList.toggle('hidden', isDark);
    $('theme-icon-moon').classList.toggle('hidden', !isDark);
    const metaTheme = $('theme-color-meta');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0c1017' : '#f5f7fb');
    }
  }

  function updateAIModeUI() {
    const hasGemini = state.geminiKey.trim().length > 10;
    $('ai-mode-label').textContent = hasGemini ? 'Gemini AI' : 'Smart AI';
    $('ai-settings-btn').classList.toggle('is-gemini', hasGemini);
    $('voice-engine-text').textContent = hasGemini ? 'Gemini AI' : 'Smart Parser';
    $('voice-engine-pill').classList.toggle('is-gemini', hasGemini);
    $('remove-key-btn').classList.toggle('hidden', !hasGemini);
  }

  function updateClock() {
    const now = new Date();
    const hour = now.getHours();
    $('greeting').textContent =
      hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('current-date').textContent = now.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const timeEl = $('live-time');
    if (timeEl) {
      timeEl.textContent = now.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }

  function escapeHtml(str) {
    return String(str)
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
      if (
        query &&
        !task.title.toLowerCase().includes(query) &&
        !task.category.toLowerCase().includes(query)
      ) {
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

    $('progress-summary').textContent = `${completed} of ${total} ${
      total === 1 ? 'task' : 'tasks'
    } completed`;

    const badge = $('progress-status-text');
    badge.classList.toggle('done', isComplete);

    if (total === 0) {
      badge.textContent = 'Ready';
      $('progress-message').textContent = 'Tap Voice AI to speak your first task.';
    } else if (isComplete) {
      badge.textContent = 'All done';
      $('progress-message').textContent = 'Everything on your list is complete. Great job!';
    } else if (percent >= 60) {
      badge.textContent = 'Almost there';
      $('progress-message').textContent = `Strong momentum — ${remaining} ${
        remaining === 1 ? 'item' : 'items'
      } left.`;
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

    $('tasks-subtitle').textContent = state.categoryFilter
      ? `Showing ${state.categoryFilter} tasks`
      : 'Speak naturally or add tasks manually below.';

    if (tasks.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.remove('hidden');
      const isTotallyEmpty = state.tasks.length === 0;
      const hasFilters = state.filter !== 'all' || state.categoryFilter || state.search.trim() !== '';

      $('empty-title').textContent = isTotallyEmpty ? 'Your day is clear' : 'No tasks match your view';
      $('empty-subtitle').textContent = isTotallyEmpty
        ? 'Tap the microphone and tell AI what you need to get done — in Malay or English.'
        : 'Try clearing your filters or search to see more tasks.';
      $('empty-cta-group').classList.toggle('hidden', !isTotallyEmpty);
      $('empty-action-btn').classList.toggle('hidden', !hasFilters || isTotallyEmpty);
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
              aria-label="${task.completed ? 'Mark incomplete' : 'Mark complete'}: ${escapeHtml(task.title)}"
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

  function createTaskObject(title, category, priority, due) {
    return {
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: String(title).trim().slice(0, 140),
      category: CATEGORY_NAMES.includes(category) ? category : 'Work',
      priority: PRIORITIES.includes(priority) ? priority : 'medium',
      due: DUES.includes(due) ? due : 'Today',
      completed: false,
    };
  }

  function addTask(title, category, priority, due) {
    state.tasks.unshift(createTaskObject(title, category, priority, due));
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

  /* -------------------------------------------
   * Smart Bilingual (BM / EN / Manglish) Parser
   * ------------------------------------------- */
  function detectCategory(text) {
    const t = text.toLowerCase();
    const rules = [
      {
        category: 'Health',
        words: [
          'gym', 'jog', 'jogging', 'lari', 'run', 'running', 'walk', 'jalan', 'senam', 'senaman',
          'workout', 'exercise', 'makan', 'diet', 'air', 'minum', 'hydrate', 'tidur', 'sleep',
          'doktor', 'doctor', 'klinik', 'clinic', 'ubat', 'vitamin', 'stretch', 'yoga', 'sukan',
          'bola', 'badminton', 'swim', 'swimming', 'kesihatan', 'health', 'hospital',
        ],
      },
      {
        category: 'Learning',
        words: [
          'baca', 'read', 'reading', 'buku', 'book', 'belajar', 'study', 'kursus', 'course',
          'kelas', 'class', 'exam', 'peperiksaan', 'quiz', 'kuiz', 'tutorial', 'video', 'podcast',
          'latihan', 'practice', 'research', 'kaji', 'revision', 'ulangkaji', 'assignment', 'tugasan',
          'english', 'coding', 'learn',
        ],
      },
      {
        category: 'Personal',
        words: [
          'beli', 'buy', 'shop', 'shopping', 'barang', 'grocery', 'groceries', 'pasar', 'bayar',
          'pay', 'bil', 'bill', 'bank', 'kemas', 'clean', 'basuh', 'laundry', 'cuci', 'kereta',
          'car', 'servis', 'rumah', 'home', 'mak', 'ayah', 'ibu', 'family', 'keluarga', 'kawan',
          'friend', 'call', 'telefon', 'hadiah', 'gift', 'cuti', 'trip', 'travel', 'masak', 'cook',
          'ibu', 'adik', 'abang', 'kakak',
        ],
      },
      {
        category: 'Work',
        words: [
          'kerja', 'work', 'report', 'laporan', 'meeting', 'mesyuarat', 'bos', 'boss', 'client',
          'klien', 'email', 'emel', 'projek', 'project', 'slide', 'presentation', 'deadline',
          'office', 'pejabat', 'invoice', 'invois', 'team', 'pasukan', 'code', 'kod', 'deploy',
          'design', 'proposal', 'dokumen', 'document', 'hantar', 'submit', 'review', 'semak',
          'followup', 'follow up',
        ],
      },
    ];

    for (const rule of rules) {
      if (rule.words.some((w) => new RegExp(`\\b${w.replace(/\s+/g, '\\s+')}\\b`, 'i').test(t))) {
        return rule.category;
      }
    }
    return 'Personal';
  }

  function detectPriority(text) {
    const t = text.toLowerCase();
    if (/(urgent|penting|segera|asap|kritikal|wajib|mesti|high priority|priority tinggi|paling penting|emergency|must|important|critical)/i.test(t)) {
      return 'high';
    }
    if (/(santai|tak urgent|low priority|priority rendah|bila free|bila senang|nanti je|optional|kalau sempat|tak penting|whenever|later)/i.test(t)) {
      return 'low';
    }
    return 'medium';
  }

  function detectDue(text) {
    const t = text.toLowerCase();
    if (/(esok|tomorrow)/i.test(t)) return 'Tomorrow';
    if (/(minggu depan|next week|bulan depan|next month|someday|lain kali)/i.test(t)) return 'Later';
    if (/(minggu ni|minggu ini|this week|lusa|hujung minggu|weekend|\b(isnin|selasa|rabu|khamis|jumaat|sabtu|ahad|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)/i.test(t)) {
      return 'This week';
    }
    if (/(hari ni|hari ini|harini|today|malam ni|petang ni|pagi ni|sekarang|now|tonight)/i.test(t)) {
      return 'Today';
    }
    return 'Today';
  }

  function cleanTaskTitle(clause) {
    let s = clause.trim();
    // Strip leading conversational filler (BM & EN)
    const leadingPatterns = [
      /^(?:okey|okay|ok|so|jadi|ha|eh|tolong|please|pls|hey|hai)\s+/i,
      /^(?:aku|saya|kita|i)\s+(?:nak|kena|perlu|mahu|need to|want to|have to|gonna|will|should)\s+/i,
      /^(?:buat|tambah|create|add|masukkan|record)\s+(?:satu\s+)?(?:task|tugasan|todo|reminder)\s*(?:untuk|pasal|about|to)?\s*/i,
      /^(?:ingatkan|remind)\s+(?:aku|saya|me)\s+(?:untuk|to)\s+/i,
      /^(?:jangan lupa|don't forget)\s+(?:untuk|to)?\s*/i,
      /^(?:esok pagi|pagi esok|esok petang|esok malam|esok|tomorrow morning|tomorrow|hari ini|hari ni|harini|today|malam ni|petang ni|pagi ni|tonight|minggu ni|minggu ini|this week|nanti|later)\s*,?\s*/i,
      /^(?:dan|lepas tu|pastu|kemudian|then|also|after that)\s+/i,
    ];
    let prev = '';
    while (s !== prev) {
      prev = s;
      for (const re of leadingPatterns) {
        s = s.replace(re, '');
      }
    }

    // Strip priority tags that were purely modifiers at ends
    s = s.replace(/\s*\b(urgent|penting banget|penting sangat|high priority|low priority|priority tinggi|priority rendah|sangat penting|asap)\b\s*/gi, ' ').trim();
    s = s.replace(/^(?:untuk|to|pasal|about)\s+/i, '');
    s = s.replace(/\s{2,}/g, ' ').replace(/^[,.:;\-\s]+|[,.:;\-\s]+$/g, '').trim();

    if (!s) return clause.trim().replace(/^[,.:;\-\s]+|[,.:;\-\s]+$/g, '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function smartParseTasks(rawText) {
    const text = rawText.trim();
    if (!text) return [];

    // Inherit global due/priority context if only stated once at the start
    const globalDue = detectDue(text);
    const hasExplicitDue = /(esok|tomorrow|minggu depan|next week|minggu ni|minggu ini|this week|lusa|hari ni|hari ini|harini|today|tonight|malam ni|petang ni|pagi ni)/i;

    // Split naturally by sentence/clause connectors
    const rawParts = text
      .split(/\n+|;|\.\s+|\s+(?:lepas tu|pastu|lepastu|kemudian|lalu|dan juga|serta|and then|after that|also|plus)\s+|,\s+(?=(?:aku|saya|kena|perlu|nak|esok|hari|petang|pagi|malam|go|buy|send|read|call|finish|complete|hantar|pergi|beli|baca|buat|kemas|bayar|belajar|siapkan))/i)
      .flatMap((part) => {
        // Carefully split on " dan " / " and " only when both sides look like separate tasks (3+ words or verb-like)
        const sub = part.split(/\s+(?:dan|and)\s+/i);
        if (sub.length > 1 && sub.every((p) => p.trim().split(/\s+/).length >= 2)) {
          return sub;
        }
        return [part];
      })
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);

    const parsed = rawParts
      .map((part) => {
        const title = cleanTaskTitle(part);
        if (!title || title.length < 2) return null;
        return {
          checked: true,
          title,
          category: detectCategory(part),
          priority: detectPriority(part),
          due: hasExplicitDue.test(part) ? detectDue(part) : globalDue,
        };
      })
      .filter(Boolean);

    return parsed.slice(0, 12);
  }

  /* -------------------------------------------
   * Optional Gemini API Parsing (User BYO Key)
   * ------------------------------------------- */
  async function parseTasksWithGemini(text, apiKey, model) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const prompt = [
      'Extract actionable personal tasks from the user message below (may be Bahasa Melayu, English, or Manglish).',
      'Return ONLY a valid JSON array of objects, with no markdown fences or extra commentary.',
      'Each object must have exactly these fields:',
      '- "title": short, clean, capitalized task title in the same language as the user (max 100 chars). Remove filler words.',
      '- "category": one of "Work", "Personal", "Health", "Learning"',
      '- "priority": one of "high", "medium", "low"',
      '- "due": one of "Today", "Tomorrow", "This week", "Later"',
      '',
      `User message: """${text}"""`,
    ].join('\n');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}: ${errBody.slice(0, 120)}`);
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error('Gemini returned unexpected format');

    const arr = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(arr) || arr.length === 0) throw new Error('No tasks found');

    return arr
      .map((item) => ({
        checked: true,
        title: String(item.title || '').trim().slice(0, 140),
        category: CATEGORY_NAMES.includes(item.category) ? item.category : detectCategory(item.title || ''),
        priority: PRIORITIES.includes(item.priority) ? item.priority : 'medium',
        due: DUES.includes(item.due) ? item.due : 'Today',
      }))
      .filter((t) => t.title.length > 0)
      .slice(0, 12);
  }

  /* -------------------------------------------
   * Voice Recognition (Web Speech API)
   * ------------------------------------------- */
  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function setListeningUI(active, statusText = null) {
    isListening = active;
    const orb = $('mic-orb-btn');
    const wave = $('waveform');
    const status = $('voice-status');
    orb.classList.toggle('listening', active);
    orb.setAttribute('aria-pressed', String(active));
    orb.setAttribute('aria-label', active ? 'Stop listening' : 'Start listening');
    wave.classList.toggle('hidden', !active);
    status.classList.toggle('listening', active);
    status.textContent =
      statusText || (active ? 'Listening… tap mic to stop' : 'Tap the microphone and speak naturally');
  }

  function stopListening() {
    if (recognition && isListening) {
      try {
        recognition.stop();
      } catch {
        // Ignore already stopped
      }
    }
    setListeningUI(false);
  }

  function startListening() {
    const SpeechRec = getSpeechRecognitionCtor();
    const errEl = $('voice-error');
    if (!SpeechRec) {
      errEl.textContent =
        'Voice input is not supported in this browser. You can type your request below and still generate tasks with AI.';
      errEl.classList.remove('hidden');
      $('voice-transcript').focus();
      return;
    }

    errEl.classList.add('hidden');
    if (recognition) {
      try {
        recognition.abort();
      } catch {
        // Ignore
      }
    }

    recognition = new SpeechRec();
    recognition.lang = state.voiceLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    baseTranscript = $('voice-transcript').value.trim();

    recognition.onstart = () => {
      setListeningUI(true, 'Listening… speak naturally');
    };

    recognition.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interimChunk += transcript;
        }
      }
      const combined = [baseTranscript, finalChunk.trim(), interimChunk.trim()]
        .filter(Boolean)
        .join(' ');
      $('voice-transcript').value = combined;
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        errEl.textContent =
          'Microphone permission denied. Allow mic access in your browser settings, or type below.';
        errEl.classList.remove('hidden');
      } else if (event.error === 'no-speech') {
        setListeningUI(false, 'No speech heard — tap mic to try again');
        return;
      } else if (event.error !== 'aborted') {
        errEl.textContent = `Voice error (${event.error}). You can try again or type below.`;
        errEl.classList.remove('hidden');
      }
      setListeningUI(false);
    };

    recognition.onend = () => {
      setListeningUI(false);
    };

    try {
      recognition.start();
    } catch {
      setListeningUI(false);
    }
  }

  function openVoiceModal({ autoStart = false, prefill = '' } = {}) {
    $('voice-modal').classList.remove('hidden');
    $('voice-error').classList.add('hidden');
    updateLangPills();
    updateAIModeUI();
    if (prefill) {
      $('voice-transcript').value = prefill;
      previewTasks = [];
      $('ai-preview-section').classList.add('hidden');
      runTaskGeneration();
      return;
    }
    if (autoStart) {
      startListening();
    } else {
      $('voice-transcript').focus();
    }
  }

  function closeVoiceModal() {
    stopListening();
    $('voice-modal').classList.add('hidden');
  }

  function updateLangPills() {
    document.querySelectorAll('.lang-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === state.voiceLang);
    });
  }

  function renderPreviewTasks(sourceLabel) {
    const section = $('ai-preview-section');
    const list = $('ai-preview-list');
    if (previewTasks.length === 0) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    const selectedCount = previewTasks.filter((t) => t.checked).length;
    $('preview-count-label').textContent = `Suggested ${previewTasks.length === 1 ? 'task' : 'tasks'} (${previewTasks.length})`;
    $('preview-source-label').textContent = sourceLabel || '';
    $('ai-add-all-btn').textContent =
      selectedCount === 0 ? 'Add tasks' : `Add ${selectedCount} ${selectedCount === 1 ? 'task' : 'tasks'}`;
    $('ai-add-all-btn').disabled = selectedCount === 0;

    list.innerHTML = previewTasks
      .map((t, i) => {
        const dotColor = CATEGORIES.find((c) => c.name === t.category)?.color || '#2563eb';
        const prioClass = t.priority === 'high' ? 'prio-high' : t.priority === 'medium' ? 'prio-medium' : '';
        const prioLabel = t.priority.charAt(0).toUpperCase() + t.priority.slice(1);
        return `
          <li class="preview-item" data-index="${i}">
            <input type="checkbox" ${t.checked ? 'checked' : ''} data-p-action="check" aria-label="Include task" />
            <div class="preview-body">
              <input type="text" class="preview-title-input" data-p-action="title" value="${escapeHtml(t.title)}" maxlength="140" aria-label="Task title" />
              <div class="preview-chips">
                <button type="button" class="chip-cycle" data-p-action="category" title="Tap to change category">
                  <span class="category-dot" style="display:inline-block;margin-right:4px;background-color:${dotColor};"></span>${escapeHtml(t.category)}
                </button>
                <button type="button" class="chip-cycle ${prioClass}" data-p-action="priority" title="Tap to change priority">${escapeHtml(prioLabel)}</button>
                <button type="button" class="chip-cycle" data-p-action="due" title="Tap to change due date">${escapeHtml(t.due)}</button>
              </div>
            </div>
          </li>
        `;
      })
      .join('');
  }

  async function runTaskGeneration() {
    stopListening();
    const text = $('voice-transcript').value.trim();
    const errEl = $('voice-error');
    const genBtn = $('voice-generate-btn');
    const genLabel = $('generate-btn-label');

    if (!text) {
      errEl.textContent = 'Speak or type something first so AI can build your task list.';
      errEl.classList.remove('hidden');
      return;
    }

    errEl.classList.add('hidden');
    genBtn.disabled = true;
    genLabel.textContent = 'Thinking…';
    $('voice-status').textContent = 'Turning your words into tasks…';

    const hasGemini = state.geminiKey.trim().length > 10;

    try {
      if (hasGemini) {
        try {
          previewTasks = await parseTasksWithGemini(text, state.geminiKey.trim(), state.geminiModel);
          renderPreviewTasks(`via ${state.geminiModel}`);
          $('voice-status').textContent = 'Review & tap Add to save your tasks';
          return;
        } catch (err) {
          // Graceful fallback to built-in smart parser
          previewTasks = smartParseTasks(text);
          renderPreviewTasks('Smart Parser (Gemini fallback)');
          errEl.textContent = 'Could not reach Gemini — used built-in Smart Parser instead. Check your API key in AI Settings.';
          errEl.classList.remove('hidden');
          $('voice-status').textContent = 'Review & tap Add to save your tasks';
          return;
        }
      }

      previewTasks = smartParseTasks(text);
      if (previewTasks.length === 0) {
        errEl.textContent = 'Could not detect a clear task. Try adding a bit more detail.';
        errEl.classList.remove('hidden');
        return;
      }
      renderPreviewTasks('via Smart Parser (free)');
      $('voice-status').textContent = 'Review & tap Add to save your tasks';
    } finally {
      genBtn.disabled = false;
      genLabel.textContent = 'Generate Tasks';
    }
  }

  /* -------------------------------------------
   * AI Settings Modal
   * ------------------------------------------- */
  function openSettingsModal() {
    $('gemini-key-input').value = state.geminiKey;
    $('gemini-model-select').value = state.geminiModel;
    $('settings-status').classList.add('hidden');
    $('gemini-key-input').type = 'password';
    $('toggle-key-vis').textContent = 'Show';
    updateAIModeUI();
    $('ai-settings-modal').classList.remove('hidden');
  }

  function closeSettingsModal() {
    $('ai-settings-modal').classList.add('hidden');
  }

  function bindEvents() {
    $('theme-toggle').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      saveStorage();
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

    // Voice triggers
    $('voice-fab').addEventListener('click', () => openVoiceModal({ autoStart: true }));
    $('inline-voice-btn').addEventListener('click', () => openVoiceModal({ autoStart: true }));
    $('empty-voice-btn').addEventListener('click', () => openVoiceModal({ autoStart: true }));

    document.querySelectorAll('.hint-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        openVoiceModal({ autoStart: false, prefill: chip.dataset.sample || '' });
      });
    });

    $('voice-modal-close').addEventListener('click', closeVoiceModal);
    $('voice-modal').addEventListener('click', (e) => {
      if (e.target === $('voice-modal')) closeVoiceModal();
    });

    $('voice-engine-pill').addEventListener('click', () => {
      closeVoiceModal();
      openSettingsModal();
    });

    $('ai-settings-btn').addEventListener('click', openSettingsModal);
    $('ai-settings-close').addEventListener('click', closeSettingsModal);
    $('ai-settings-modal').addEventListener('click', (e) => {
      if (e.target === $('ai-settings-modal')) closeSettingsModal();
    });

    $('toggle-key-vis').addEventListener('click', () => {
      const inp = $('gemini-key-input');
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      $('toggle-key-vis').textContent = showing ? 'Show' : 'Hide';
    });

    $('save-settings-btn').addEventListener('click', () => {
      state.geminiKey = $('gemini-key-input').value.trim();
      state.geminiModel = $('gemini-model-select').value;
      saveStorage();
      updateAIModeUI();
      const st = $('settings-status');
      st.classList.remove('hidden', 'error');
      st.textContent = state.geminiKey
        ? 'Gemini AI enabled locally on this device.'
        : 'Using built-in Smart Parser (free & offline).';
      setTimeout(closeSettingsModal, 700);
    });

    $('remove-key-btn').addEventListener('click', () => {
      state.geminiKey = '';
      $('gemini-key-input').value = '';
      saveStorage();
      updateAIModeUI();
      const st = $('settings-status');
      st.classList.remove('hidden', 'error');
      st.textContent = 'API key removed. Switched back to Smart Parser.';
    });

    document.querySelectorAll('.lang-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.voiceLang = btn.dataset.lang;
        saveStorage();
        updateLangPills();
        if (isListening) {
          stopListening();
          startListening();
        }
      });
    });

    $('mic-orb-btn').addEventListener('click', () => {
      if (isListening) {
        stopListening();
        if ($('voice-transcript').value.trim()) {
          runTaskGeneration();
        }
      } else {
        startListening();
      }
    });

    $('voice-clear-btn').addEventListener('click', () => {
      stopListening();
      $('voice-transcript').value = '';
      $('voice-error').classList.add('hidden');
      previewTasks = [];
      $('ai-preview-section').classList.add('hidden');
      $('voice-status').textContent = 'Tap the microphone and speak naturally';
    });

    $('voice-generate-btn').addEventListener('click', runTaskGeneration);

    $('voice-transcript').addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        runTaskGeneration();
      }
    });

    $('ai-preview-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-p-action]');
      if (!btn) return;
      const item = btn.closest('.preview-item');
      if (!item) return;
      const idx = Number(item.dataset.index);
      const t = previewTasks[idx];
      if (!t) return;

      const action = btn.dataset.pAction;
      if (action === 'check') {
        t.checked = btn.checked;
        renderPreviewTasks($('preview-source-label').textContent);
      } else if (action === 'category') {
        const next = (CATEGORY_NAMES.indexOf(t.category) + 1) % CATEGORY_NAMES.length;
        t.category = CATEGORY_NAMES[next];
        renderPreviewTasks($('preview-source-label').textContent);
      } else if (action === 'priority') {
        const next = (PRIORITIES.indexOf(t.priority) + 1) % PRIORITIES.length;
        t.priority = PRIORITIES[next];
        renderPreviewTasks($('preview-source-label').textContent);
      } else if (action === 'due') {
        const next = (DUES.indexOf(t.due) + 1) % DUES.length;
        t.due = DUES[next];
        renderPreviewTasks($('preview-source-label').textContent);
      }
    });

    $('ai-preview-list').addEventListener('input', (e) => {
      if (e.target.dataset.pAction !== 'title') return;
      const item = e.target.closest('.preview-item');
      if (!item) return;
      const idx = Number(item.dataset.index);
      if (previewTasks[idx]) previewTasks[idx].title = e.target.value;
    });

    $('ai-discard-btn').addEventListener('click', () => {
      previewTasks = [];
      $('ai-preview-section').classList.add('hidden');
      $('voice-status').textContent = 'Tap the microphone and speak naturally';
    });

    $('ai-add-all-btn').addEventListener('click', () => {
      const toAdd = previewTasks.filter((t) => t.checked && t.title.trim());
      if (toAdd.length === 0) return;
      for (let i = toAdd.length - 1; i >= 0; i -= 1) {
        const t = toAdd[i];
        state.tasks.unshift(createTaskObject(t.title, t.category, t.priority, t.due));
      }
      state.filter = 'all';
      state.categoryFilter = null;
      saveStorage();
      renderAll();
      previewTasks = [];
      $('ai-preview-section').classList.add('hidden');
      $('voice-transcript').value = '';
      closeVoiceModal();
      showToast(`Added ${toAdd.length} ${toAdd.length === 1 ? 'task' : 'tasks'} with AI`);
    });

    // Filtering & sorting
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
      showToast(
        `Cleared ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}`,
        snapshot
      );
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
        $('notes-status').textContent = 'Auto-saved';
      }, 300);
    });

    // Global Escape to close open modals
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('voice-modal').classList.contains('hidden')) closeVoiceModal();
      if (!$('ai-settings-modal').classList.contains('hidden')) closeSettingsModal();
      if (!$('ios-install-modal').classList.contains('hidden')) {
        $('ios-install-modal').classList.add('hidden');
      }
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

    if (
      'serviceWorker' in navigator &&
      (location.protocol === 'https:' ||
        location.hostname === 'localhost' ||
        location.hostname === '127.0.0.1')
    ) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Ignore registration errors
        });
      });
    }
  }

  initState();
  applyTheme();
  updateClock();
  setInterval(updateClock, 30000);
  updateAIModeUI();
  $('quick-notes').value = state.notes;
  bindEvents();
  renderAll();
  setupPWA();
})();
