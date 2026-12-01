// Progressive enhancement: the generated list and all links work without JavaScript.
const input = document.querySelector('#task-search');
const tasks = [...document.querySelectorAll('.timing-task')];
const groups = [...document.querySelectorAll('[data-task-group]')];
const alternatives = document.querySelector('#alternative-recordings');
const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
let previousQuery = '', previousOpen = false;

function filterTasks() {
  const query = normalize(input.value.trim());
  if (query && !previousQuery) previousOpen = alternatives?.open ?? false;
  const terms = query.split(/\s+/).filter(Boolean);
  let visible = 0;
  for (const task of tasks) {
    task.hidden = !terms.every(term => normalize(task.dataset.search).includes(term));
    if (!task.hidden) visible += 1;
  }
  for (const group of groups) group.hidden = ![...group.querySelectorAll('.timing-task')].some(task => !task.hidden);
  if (alternatives) {
    alternatives.hidden = ![...alternatives.querySelectorAll('.timing-task')].some(task => !task.hidden);
    if (query) alternatives.open = !alternatives.hidden;
    else if (previousQuery) alternatives.open = previousOpen;
  }
  document.querySelector('#filter-count').textContent = query ? `${visible} matching recording${visible === 1 ? '' : 's'}` : '';
  document.querySelector('#no-matches').hidden = !query || visible > 0;
  previousQuery = query;
}

input.addEventListener('input', filterTasks);
document.querySelector('.task-filter').hidden = false;
filterTasks();
