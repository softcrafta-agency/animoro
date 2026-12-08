function toDate(value) {
  const date = value?.toDate instanceof Function
    ? value.toDate()
    : value ? new Date(value) : null;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
}

export function getEditorialDate(post) {
  return toDate(post.status === 'published'
    ? post.publishedAt || post.createdAt
    : post.createdAt);
}

export function getCalendarDays(view, cursor = new Date()) {
  if (view === 'week') {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - cursor.getDay());
    return Array.from({ length: 7 }, (_, index) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    );
  }

  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const offset = monthStart.getDay();
  const dayCount = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const totalDays = Math.ceil((offset + dayCount) / 7) * 7;
  const gridStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - offset);
  return Array.from({ length: totalDays }, (_, index) =>
    new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index)
  );
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatMonth(date) {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
}

function formatWeekRange(days) {
  const formatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  return `${formatter.format(days[0])} – ${formatter.format(days[days.length - 1])}, ${days[0].getFullYear()}`;
}

let articles = [];
let articlesError = '';
let currentDate = new Date();
let currentView = 'month';
let isSetup = false;

export function setEditorialCalendarArticles(posts, error = '') {
  articles = Array.isArray(posts) ? posts : [];
  articlesError = error;
  renderCalendar();
}

function renderCalendar() {
  const grid = document.getElementById('editorialCalendarGrid');
  const heading = document.getElementById('editorialCalendarHeading');
  const status = document.getElementById('editorialCalendarStatus');
  if (!grid || !heading || !status) return;

  const days = getCalendarDays(currentView, currentDate);
  heading.textContent = currentView === 'month' ? formatMonth(currentDate) : formatWeekRange(days);
  const articleDates = articles.map(post => ({ post, date: getEditorialDate(post) }))
    .filter(item => item.date);
  const articlesByDay = new Map();
  articleDates.forEach(item => {
    const key = dateKey(item.date);
    if (!articlesByDay.has(key)) articlesByDay.set(key, []);
    articlesByDay.get(key).push(item.post);
  });

  const visiblePosts = days.flatMap(day => articlesByDay.get(dateKey(day)) || []);
  status.textContent = articlesError
    ? 'Article dates could not be loaded.'
    : visiblePosts.length
      ? `${visiblePosts.length} article${visiblePosts.length === 1 ? '' : 's'} in this calendar view.`
      : `No article dates in this ${currentView}.`;
  grid.replaceChildren();
  grid.classList.toggle('is-week-view', currentView === 'week');

  const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  days.slice(0, 7).forEach(day => {
    const label = document.createElement('div');
    label.className = 'editorial-calendar-weekday';
    label.setAttribute('role', 'columnheader');
    label.textContent = weekdays.format(day);
    grid.appendChild(label);
  });

  const today = dateKey(new Date());
  days.forEach(day => {
    const cell = document.createElement('div');
    cell.className = 'editorial-calendar-day';
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-label', new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(day));
    if (currentView === 'month' && day.getMonth() !== currentDate.getMonth()) {
      cell.classList.add('is-outside-month');
    }
    if (dateKey(day) === today) cell.classList.add('is-today');

    const dayLabel = document.createElement('span');
    dayLabel.className = 'editorial-calendar-day-number';
    dayLabel.textContent = String(day.getDate());
    cell.appendChild(dayLabel);

    (articlesByDay.get(dateKey(day)) || []).forEach(post => {
      const link = document.createElement('a');
      link.className = `editorial-calendar-article ${post.status === 'published' ? 'is-published' : 'is-draft'}`;
      link.href = `admin-post-editor.html?id=${encodeURIComponent(post.id)}`;
      const title = document.createElement('strong');
      title.textContent = post.title || 'Untitled article';
      const details = document.createElement('small');
      details.textContent = `${post.status === 'published' ? 'Published' : 'Draft'} · ${post.authorName || 'Unknown author'}`;
      link.append(title, details);
      cell.appendChild(link);
    });
    grid.appendChild(cell);
  });
}

export function setupEditorialCalendar() {
  if (isSetup) return;
  const grid = document.getElementById('editorialCalendarGrid');
  if (!grid) return;
  isSetup = true;

  document.getElementById('editorialCalendarPrevious')?.addEventListener('click', () => {
    currentDate = currentView === 'month'
      ? new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1)
      : new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() - 7);
    renderCalendar();
  });
  document.getElementById('editorialCalendarNext')?.addEventListener('click', () => {
    currentDate = currentView === 'month'
      ? new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)
      : new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + 7);
    renderCalendar();
  });
  document.querySelectorAll('[data-calendar-view]').forEach(button => {
    button.addEventListener('click', () => {
      currentView = button.dataset.calendarView === 'week' ? 'week' : 'month';
      document.querySelectorAll('[data-calendar-view]').forEach(viewButton => {
        const active = viewButton === button;
        viewButton.classList.toggle('active', active);
        viewButton.setAttribute('aria-pressed', String(active));
      });
      renderCalendar();
    });
  });
  renderCalendar();
}
