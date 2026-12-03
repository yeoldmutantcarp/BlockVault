'use strict';

const state = {
  user: null,
  csrfToken: '',
  categories: [],
  page: 'explore',
  pendingMakerFile: null,
  maxUploadBytes: 0,
  category: '',
  search: '',
  sort: 'newest',
  pageNumber: 1,
  currentDetailId: null,
  returnPage: 'explore',
  profileUsername: null,
  isRegistering: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined && content !== null) node.textContent = String(content);
  return node;
}

function button(label, className, onClick, type = 'button') {
  const node = element('button', className, label);
  node.type = type;
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function append(parent, ...children) {
  for (const child of children) {
    if (child === undefined || child === null) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

function setText(selector, value) {
  const node = $(selector);
  if (node) node.textContent = value ?? '';
}

function show(node) { node?.classList.remove('hidden'); }
function hide(node) { node?.classList.add('hidden'); }

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const method = (options.method || 'GET').toUpperCase();
  const isForm = options.body instanceof FormData;
  if (options.body && !isForm && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('X-CSRF-Token', state.csrfToken);
  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
  });
  const contentType = response.headers.get('content-type') || '';
  let payload = null;
  if (contentType.includes('application/json')) payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload?.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

function toast(message, type = 'success') {
  const region = $('#toastRegion');
  const item = element('div', `toast${type === 'error' ? ' error' : ''}`, message);
  region.append(item);
  window.setTimeout(() => item.remove(), 4300);
}

function readableBytes(bytes) {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) < 0) return '—';
  const value = Number(bytes);
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

function formatDate(value) {
  if (!value) return 'Date unavailable';
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}

function initials(title) {
  const words = String(title || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'BV';
  return words.slice(0, 2).map((word) => word[0].toUpperCase()).join('');
}

function packageLabel(type) {
  return `.${String(type || 'zip').toUpperCase()}`;
}

function starText(value) {
  const rounded = Math.round(Number(value) || 0);
  return '★'.repeat(rounded) + '☆'.repeat(5 - rounded);
}

function setFeedback(selector, message, isError = false) {
  const node = $(selector);
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('error', isError);
}

function updateAccountUI() {
  const loggedIn = Boolean(state.user);
  if (loggedIn) {
    hide($('#accountActions'));
    show($('#accountMenu'));
    setText('#accountName', state.user.username);
    setText('#accountAvatar', initials(state.user.username));
    setText('#profileAvatar', initials(state.user.username));
    setText('#profileUsername', state.user.username);
    setText('#profileEmail', state.user.email || '');
    $('#profileBio').value = state.user.bio || '';
    $('#adminNav').classList.toggle('hidden', state.user.role !== 'admin');
  } else {
    show($('#accountActions'));
    hide($('#accountMenu'));
    hide($('#accountDropdown'));
    hide($('#adminNav'));
  }
  $$('.auth-required').forEach((node) => {
    node.classList.toggle('locked-link', !loggedIn);
    node.title = loggedIn ? '' : 'Sign in to use this feature';
  });
}

function setPage(page) {
  const protectedPages = ['favorites', 'mine', 'upload', 'profile', 'admin'];
  if (protectedPages.includes(page) && !state.user) {
    state.returnPage = page;
    openAuth('login');
    return;
  }
  if (page === 'admin' && state.user?.role !== 'admin') {
    toast('Administrator access is required.', 'error');
    return;
  }
  state.page = page;
  $$('.page-view').forEach((view) => view.classList.toggle('active', view.id === `page-${page}`));
  $$('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.page === page));
  const labels = {
    explore: 'EXPLORE', categories: 'CATEGORIES', maker: 'BUILT-IN MOD MAKER', upload: 'UPLOAD PROJECT',
    mine: 'MY UPLOADS', favorites: 'SAVED UPLOADS', profile: 'YOUR PROFILE', admin: 'MODERATION', creator: 'CREATOR PAGE',
  };
  setText('#currentCrumb', labels[page] || page.toUpperCase());
  $('#sidebar').classList.remove('open');
  hide($('#accountDropdown'));
  if (page === 'explore') loadExplore();
  if (page === 'categories') renderCategories();
  if (page === 'mine') loadMine();
  if (page === 'favorites') loadFavorites();
  if (page === 'profile') updateAccountUI();
  if (page === 'admin') loadAdmin();
  if (page === 'upload') setFeedback('#uploadFeedback', '');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openAuth(mode = 'login') {
  state.isRegistering = mode === 'register';
  const registering = state.isRegistering;
  $('#authForm').reset();
  setFeedback('#authFeedback', '');
  setText('#authEyebrow', registering ? 'JOIN THE COMMUNITY' : 'WELCOME BACK');
  setText('#authTitle', registering ? 'Create your account' : 'Sign in to BlockVault');
  setText('#authSubtitle', registering
    ? 'Create a creator account to upload and save community projects.'
    : 'Access your saved projects and creator studio.');
  setText('#authSubmit', registering ? 'Create account →' : 'Sign in →');
  $('#registerFields').classList.toggle('hidden', !registering);
  $('#loginFields').classList.toggle('hidden', registering);
  $('#rulesCheck').classList.toggle('hidden', !registering);
  $('#authUsername').required = registering;
  $('#authEmail').required = registering;
  $('#authIdentity').required = !registering;
  $('#acceptedRules').required = registering;
  $('#authPassword').autocomplete = registering ? 'new-password' : 'current-password';
  $('#authPassword').setAttribute('minlength', registering ? '12' : '1');
  setText('#authSwitchText', registering ? 'Already have an account?' : 'New to BlockVault?');
  const switchButton = $('#switchAuth');
  switchButton.textContent = registering ? 'Sign in' : 'Create an account';
  $('#authModal').classList.remove('hidden');
  (registering ? $('#authUsername') : $('#authIdentity')).focus();
}

function closeModal(modal) {
  modal?.classList.add('hidden');
}

function createCategoryPills() {
  const host = $('#categoryPills');
  clear(host);
  const all = button('All uploads', `category-pill${state.category === '' ? ' active' : ''}`, () => {
    state.category = '';
    state.pageNumber = 1;
    createCategoryPills();
    loadExplore();
  });
  host.append(all);
  for (const category of state.categories) {
    const pill = button(category, `category-pill${state.category === category ? ' active' : ''}`, () => {
      state.category = category;
      state.pageNumber = 1;
      createCategoryPills();
      loadExplore();
    });
    host.append(pill);
  }
}

function createCard(item) {
  const card = element('article', 'mod-card');
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Open ${item.title}`);
  card.addEventListener('click', () => openDetail(item.id));
  card.addEventListener('keydown', (event) => {
    if (event.target !== card) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDetail(item.id);
    }
  });

  const cover = element('div', 'mod-cover');
  const category = element('span', 'cover-category', item.category);
  const letter = element('span', 'cover-letter', initials(item.title));
  const packageType = element('span', 'cover-package', packageLabel(item.packageType));
  append(cover, category, letter, packageType);

  const body = element('div', 'mod-card-body');
  const titleRow = element('div', 'mod-card-title-row');
  const title = element('h3', '', item.title);
  const favorite = button('♡', `favorite-button${item.favorited ? ' saved' : ''}`, async (event) => {
    event.stopPropagation();
    if (!state.user) return openAuth('login');
    try {
      const result = await api(`/api/mods/${item.id}/favorite`, { method: 'POST', body: '{}' });
      favorite.classList.toggle('saved', result.favorited);
      favorite.textContent = result.favorited ? '♥' : '♡';
    } catch (error) { toast(error.message, 'error'); }
  });
  favorite.setAttribute('aria-label', 'Save upload');
  if (item.favorited) favorite.textContent = '♥';
  append(titleRow, title, favorite);

  const description = element('p', 'mod-card-description', item.description);
  const meta = element('div', 'mod-card-meta');
  const creator = button(`@${item.creator?.username || 'creator'}`, 'creator-link', (event) => {
    event.stopPropagation();
    openCreator(item.creator?.username);
  });
  const stats = element('span', 'card-stat', `${item.downloads || 0} downloads`);
  const rating = element('span', 'card-stat', item.ratingCount ? `${Number(item.ratingAverage).toFixed(1)} ★` : 'Not rated');
  append(meta, creator, stats, rating);
  append(body, titleRow, description, meta);
  append(card, cover, body);
  return card;
}

function emptyState(title, description, actionLabel, actionPage) {
  const box = element('div', 'empty-state');
  append(box,
    element('span', 'empty-icon', '◇'),
    element('h3', '', title),
    element('p', '', description),
  );
  if (actionLabel && actionPage) {
    box.append(button(`${actionLabel} →`, 'button button-outline', () => {
      if (actionPage === 'register') openAuth('register');
      else setPage(actionPage);
    }));
  }
  return box;
}

async function loadExplore() {
  const host = $('#exploreGrid');
  clear(host);
  host.append(element('div', 'empty-state', 'Loading published uploads…'));
  const params = new URLSearchParams({ page: String(state.pageNumber), limit: '12', sort: state.sort });
  if (state.search) params.set('search', state.search);
  if (state.category) params.set('category', state.category);
  try {
    const result = await api(`/api/mods?${params.toString()}`);
    clear(host);
    if (!result.items.length) {
      const title = state.search || state.category ? 'No matching uploads' : 'No published uploads yet';
      const description = state.search || state.category
        ? 'Try another search or category. This catalogue lists valid packages as soon as creators upload them.'
        : 'The library is empty because no projects have been published yet. Create an account and publish the first community package.';
      host.append(emptyState(title, description, state.user ? 'Upload a project' : 'Create an account', state.user ? 'upload' : 'register'));
    } else {
      for (const item of result.items) host.append(createCard(item));
    }
    renderPagination(result.pagination);
  } catch (error) {
    clear(host);
    host.append(emptyState('Could not load uploads', error.message, 'Try again', 'explore'));
  }
}

function renderPagination(pagination) {
  const host = $('#explorePagination');
  clear(host);
  if (!pagination || pagination.pages <= 1) return;
  const previous = button('←', '', () => {
    state.pageNumber = Math.max(1, state.pageNumber - 1);
    loadExplore();
  });
  previous.disabled = state.pageNumber <= 1;
  host.append(previous);
  const start = Math.max(1, state.pageNumber - 2);
  const end = Math.min(pagination.pages, state.pageNumber + 2);
  for (let page = start; page <= end; page += 1) {
    host.append(button(String(page), page === state.pageNumber ? 'active' : '', () => {
      state.pageNumber = page;
      loadExplore();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  }
  const next = button('→', '', () => {
    state.pageNumber = Math.min(pagination.pages, state.pageNumber + 1);
    loadExplore();
  });
  next.disabled = state.pageNumber >= pagination.pages;
  host.append(next);
}

function renderCategories() {
  const host = $('#categoryGrid');
  clear(host);
  const symbols = ['✦', '▣', '◈', '⌂', '▧', '♙', '⚒', '＋'];
  const descriptions = [
    'Gameplay changes and combined projects', 'Behaviour and entity logic packs',
    'Visual and audio resource files', 'Playable worlds and custom maps',
    'Textures and visual changes', 'Player appearance packs',
    'Creator utilities and tools', 'Anything that does not fit elsewhere',
  ];
  state.categories.forEach((category, index) => {
    const tile = button('', 'category-tile', () => {
      state.category = category;
      state.pageNumber = 1;
      createCategoryPills();
      setPage('explore');
    });
    tile.dataset.symbol = symbols[index] || '◇';
    append(tile,
      element('strong', '', category),
      element('span', '', descriptions[index] || 'Community uploads'),
    );
    host.append(tile);
  });
}

function statusPill(status) {
  const label = String(status || 'pending');
  return element('span', `status-pill status-${label}`, label);
}

async function loadMine() {
  const host = $('#mineList');
  clear(host);
  host.append(element('div', 'empty-state', 'Loading your uploads…'));
  try {
    const result = await api('/api/mods/mine');
    clear(host);
    if (!result.items.length) {
      host.append(emptyState('You have not uploaded anything', 'Your published projects will appear here with their download and status details.', 'Upload your first project', 'upload'));
      return;
    }
    for (const item of result.items) {
      const row = element('article', 'stack-item');
      const icon = element('div', 'stack-icon', initials(item.title));
      const main = element('div', 'stack-main');
      append(main,
        element('h3', '', item.title),
        element('p', '', item.description),
      );
      const meta = element('div', 'stack-meta');
      append(meta,
        element('span', '', packageLabel(item.packageType)),
        element('span', '', readableBytes(item.fileSize)),
        element('span', '', formatDate(item.createdAt)),
      );
      if (item.moderationNote) meta.append(element('span', '', `Moderator note: ${item.moderationNote}`));
      main.append(meta);
      const actions = element('div', 'stack-actions');
      actions.append(statusPill(item.status));
      if (item.status !== 'removed') {
        actions.append(button('Remove', 'small-button danger', async () => {
          if (!window.confirm(`Remove "${item.title}" and its uploaded file? This cannot be undone.`)) return;
          try {
            await api(`/api/mods/${item.id}`, { method: 'DELETE' });
            toast('Upload removed.');
            loadMine();
          } catch (error) { toast(error.message, 'error'); }
        }));
      }
      append(row, icon, main, actions);
      host.append(row);
    }
  } catch (error) {
    clear(host);
    host.append(emptyState('Could not load your uploads', error.message));
  }
}

async function loadFavorites() {
  const host = $('#favoritesGrid');
  clear(host);
  host.append(element('div', 'empty-state', 'Loading saved uploads…'));
  try {
    const result = await api('/api/mods/favorites');
    clear(host);
    if (!result.items.length) {
      host.append(emptyState('No saved uploads yet', 'Use the heart button on a published project to keep it in your library.', 'Explore uploads', 'explore'));
      return;
    }
    result.items.forEach((item) => host.append(createCard({ ...item, favorited: true })));
  } catch (error) {
    clear(host);
    host.append(emptyState('Could not load saved uploads', error.message));
  }
}

function renderReview(review) {
  const item = element('article', 'review-item');
  const heading = element('div', 'review-heading');
  append(heading,
    element('strong', '', `@${review.creator.username}`),
    element('span', 'review-stars', starText(review.rating)),
  );
  append(item, heading, element('p', '', review.body || 'No written comment.'), element('span', 'stack-meta', formatDate(review.createdAt)));
  return item;
}

async function openDetail(id) {
  state.currentDetailId = id;
  const host = $('#detailContent');
  clear(host);
  host.append(element('div', 'empty-state', 'Loading project details…'));
  $('#detailModal').classList.remove('hidden');
  try {
    const result = await api(`/api/mods/${encodeURIComponent(id)}`);
    const item = result.item;
    if (state.currentDetailId !== id) return;
    clear(host);
    const cover = element('div', 'mod-cover detail-cover');
    append(cover, element('span', 'cover-category', item.category), element('span', 'cover-letter', initials(item.title)), element('span', 'cover-package', packageLabel(item.packageType)));
    const topLine = element('div', 'detail-topline');
    append(topLine, element('span', `status-pill status-${item.status}`, item.status === 'published' ? 'PUBLISHED' : item.status.toUpperCase()), element('span', 'cover-category', item.category));
    const title = element('h2', '', item.title);
    title.id = 'detailTitle';
    const desc = element('p', 'detail-description', item.description);
    const creatorLine = element('p', 'section-subtitle', `Uploaded by @${item.creator?.username || 'creator'} · ${formatDate(item.publishedAt || item.createdAt)}`);
    const metadata = element('div', 'detail-metadata');
    const metaValues = [
      ['Package', packageLabel(item.packageType)],
      ['File size', readableBytes(item.fileSize)],
      ['Downloads', String(item.downloads)],
      ['Bedrock version', item.gameVersion || 'Not specified'],
      ['Project version', item.packVersion || 'Not specified'],
      ['Rating', item.ratingCount ? `${Number(item.ratingAverage).toFixed(1)} / 5 (${item.ratingCount})` : 'No ratings yet'],
      ['SHA-256', item.sha256],
      ['Saved by', String(item.favoriteCount)],
      ['Original file', item.originalFilename],
    ];
    for (const [label, value] of metaValues) {
      const tile = element('div', 'detail-meta-tile');
      append(tile, element('span', '', label), element('strong', '', value));
      metadata.append(tile);
    }
    const actions = element('div', 'detail-actions');
    if (item.status === 'published') {
      const download = element('a', 'button button-primary', 'Download package ↓');
      download.href = `/api/mods/${encodeURIComponent(item.id)}/download`;
      download.setAttribute('download', '');
      actions.append(download);
      if (state.user) {
        actions.append(button(item.favorited ? '♥ Saved' : '♡ Save upload', 'button button-outline', async () => {
          try {
            const updated = await api(`/api/mods/${item.id}/favorite`, { method: 'POST', body: '{}' });
            item.favorited = updated.favorited;
            actions.firstChild?.classList.toggle('saved', item.favorited);
            actions.querySelector('.favorite-detail')?.remove();
            toast(updated.favorited ? 'Added to saved uploads.' : 'Removed from saved uploads.');
            openDetail(item.id);
          } catch (error) { toast(error.message, 'error'); }
        }));
        const report = button('Report upload', 'button button-outline', () => openReportForm(item.id, host));
        actions.append(report);
      }
    } else if (item.moderationNote) {
      actions.append(element('p', 'form-feedback error', `Moderator note: ${item.moderationNote}`));
    }

    append(host, cover, topLine, title, creatorLine, desc, metadata, actions);
    if (item.status === 'published') {
      const reviewSection = element('section', 'detail-section');
      reviewSection.append(element('h3', '', `Community reviews (${result.reviews.length})`));
      if (result.reviews.length) result.reviews.forEach((review) => reviewSection.append(renderReview(review)));
      else reviewSection.append(element('p', 'section-subtitle', 'No reviews have been submitted yet.'));
      if (state.user && state.user.id !== item.creator?.id) reviewSection.append(createReviewForm(item.id));
      else if (!state.user) reviewSection.append(button('Sign in to review', 'button button-outline', () => openAuth('login')));
      host.append(reviewSection);
    }
  } catch (error) {
    clear(host);
    host.append(emptyState('Could not load this project', error.message));
  }
}

function createReviewForm(id) {
  const form = element('form', 'review-form');
  const ratingWrap = element('div');
  const ratingLabel = element('label', '', 'Rating');
  const rating = element('select', 'text-input');
  rating.required = true;
  for (let number = 5; number >= 1; number -= 1) {
    const option = element('option', '', `${number} / 5`);
    option.value = String(number);
    rating.append(option);
  }
  append(ratingWrap, ratingLabel, rating);
  const bodyWrap = element('div');
  const bodyLabel = element('label', '', 'Comment (optional)');
  const body = element('textarea', 'text-area');
  body.maxLength = 1200;
  body.placeholder = 'Share your experience…';
  append(bodyWrap, bodyLabel, body);
  const submit = button('Post review', 'button button-primary', null, 'submit');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await api(`/api/mods/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(rating.value), body: body.value }),
      });
      toast('Review saved.');
      openDetail(id);
    } catch (error) {
      toast(error.message, 'error');
      submit.disabled = false;
    }
  });
  append(form, ratingWrap, bodyWrap, submit);
  return form;
}

function openReportForm(id, host) {
  const section = element('section', 'detail-section');
  section.append(element('h3', '', 'Report this upload'));
  const form = element('form');
  const reason = element('select', 'text-input');
  for (const label of ['Malware or suspicious file', 'Copyright or permission concern', 'Inappropriate content', 'Misleading description', 'Broken or invalid package', 'Other']) {
    const option = element('option', '', label);
    option.value = label;
    reason.append(option);
  }
  const details = element('textarea', 'text-area');
  details.maxLength = 1500;
  details.placeholder = 'Optional details to help moderators understand the report.';
  const submit = button('Send report', 'button button-primary', null, 'submit');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await api(`/api/mods/${id}/report`, { method: 'POST', body: JSON.stringify({ reason: reason.value, details: details.value }) });
      toast('Report sent to moderators.');
      section.remove();
    } catch (error) {
      toast(error.message, 'error');
      submit.disabled = false;
    }
  });
  append(form, element('label', 'field-label', 'Reason'), reason, element('label', 'field-label', 'Details'), details, submit);
  section.append(form);
  host.append(section);
  section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function openCreator(username) {
  if (!username) return;
  state.profileUsername = username;
  let view = $('#page-creator');
  if (!view) {
    view = element('section', 'page-view');
    view.id = 'page-creator';
    $('#page-explore').parentElement.insertBefore(view, $('.main-footer'));
  }
  $$('.page-view').forEach((page) => page.classList.toggle('active', page === view));
  setText('#currentCrumb', 'CREATOR PAGE');
  clear(view);
  view.append(element('div', 'empty-state', 'Loading creator profile…'));
  state.page = 'creator';
  try {
    const result = await api(`/api/profiles/${encodeURIComponent(username)}`);
    clear(view);
    const intro = element('div', 'page-intro');
    append(intro,
      element('div', 'eyebrow muted-eyebrow', 'COMMUNITY CREATOR'),
      element('h1', '', `@${result.creator.username}`),
      element('p', '', result.creator.bio || 'This creator has not added a bio.'),
    );
    const details = element('p', 'section-subtitle', `${result.creator.publishedCount} published upload(s) · Member since ${formatDate(result.creator.createdAt)}`);
    const grid = element('div', 'mod-grid');
    if (!result.uploads.length) grid.append(emptyState('No published uploads', 'This creator does not have any public uploads yet.'));
    else result.uploads.forEach((item) => grid.append(createCard({ ...item, creator: { username: result.creator.username } })));
    const heading = element('div', 'section-heading-row');
    heading.append(element('h2', '', 'Published projects'));
    append(view, intro, details, heading, grid);
    const back = button('← Back to explore', 'button button-outline', () => setPage('explore'));
    view.insertBefore(back, view.firstChild);
  } catch (error) {
    clear(view);
    view.append(emptyState('Could not load creator', error.message, 'Back to explore', 'explore'));
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function submitUpload(event) {
  event.preventDefault();
  const form = $('#uploadForm');
  const file = state.pendingMakerFile || $('#packageFile').files[0];
  if (!file) return setFeedback('#uploadFeedback', 'Choose a package file first.', true);
  if (!$('#rightsConfirm').checked) return setFeedback('#uploadFeedback', 'Confirm that you have permission to share this upload.', true);
  const submit = $('#uploadSubmit');
  submit.disabled = true;
  setText('#uploadSubmit', 'Checking package…');
  setFeedback('#uploadFeedback', 'Uploading file and checking its archive structure…');
  const body = new FormData();
  body.set('title', $('#uploadTitle').value);
  body.set('description', $('#uploadDescription').value);
  body.set('category', $('#uploadCategory').value);
  body.set('gameVersion', $('#uploadGameVersion').value);
  body.set('packVersion', $('#uploadPackVersion').value);
  body.set('package', file);
  try {
    const result = await api('/api/mods/upload', { method: 'POST', body });
    form.reset();
    state.pendingMakerFile = null;
    setText('#selectedFile', '');
    hide($('#selectedFile'));
    setFeedback('#uploadFeedback', result.message);
    toast('Project published and is now visible to everyone!');
    loadMine();
    setPage('mine');
  } catch (error) {
    setFeedback('#uploadFeedback', error.message, true);
  } finally {
    submit.disabled = false;
    setText('#uploadSubmit', 'Publish project →');
  }
}

async function submitAuth(event) {
  event.preventDefault();
  const registering = state.isRegistering;
  const submit = $('#authSubmit');
  submit.disabled = true;
  setFeedback('#authFeedback', registering ? 'Creating account…' : 'Signing in…');
  const body = registering
    ? {
      username: $('#authUsername').value,
      email: $('#authEmail').value,
      password: $('#authPassword').value,
      acceptedRules: $('#acceptedRules').checked,
    }
    : {
      identity: $('#authIdentity').value,
      password: $('#authPassword').value,
    };
  try {
    const result = await api(registering ? '/api/auth/register' : '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    state.user = result.user;
    state.csrfToken = result.csrfToken;
    updateAccountUI();
    closeModal($('#authModal'));
    toast(registering ? 'Account created.' : `Welcome back, ${state.user.username}.`);
    const destination = state.returnPage || 'explore';
    state.returnPage = 'explore';
    setPage(destination);
  } catch (error) {
    setFeedback('#authFeedback', error.message, true);
  } finally {
    submit.disabled = false;
    setText('#authSubmit', registering ? 'Create account →' : 'Sign in →');
  }
}

async function signOut() {
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
    state.user = null;
    state.csrfToken = (await api('/api/bootstrap')).csrfToken;
    updateAccountUI();
    state.returnPage = 'explore';
    toast('Signed out.');
    setPage('explore');
  } catch (error) { toast(error.message, 'error'); }
}

async function saveProfile(event) {
  event.preventDefault();
  const buttonNode = $('#profileForm button[type="submit"]');
  buttonNode.disabled = true;
  try {
    const result = await api('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ bio: $('#profileBio').value }),
    });
    state.user = result.user;
    updateAccountUI();
    setFeedback('#profileFeedback', 'Profile bio saved.');
    toast('Profile updated.');
  } catch (error) {
    setFeedback('#profileFeedback', error.message, true);
  } finally { buttonNode.disabled = false; }
}

async function loadAdmin() {
  const queue = $('#adminQueue');
  const reports = $('#adminReports');
  clear(queue);
  clear(reports);
  queue.append(element('div', 'empty-state', 'Loading moderation queue…'));
  try {
    const [overview, pending, reportList] = await Promise.all([
      api('/api/admin/overview'),
      api('/api/admin/mods/pending'),
      api('/api/admin/reports?status=open'),
    ]);
    clear($('#adminStats'));
    const statLabels = [
      ['Accounts', overview.counts.users],
      ['Published', overview.counts.published],
      ['Pending', overview.counts.pending],
      ['Open reports', overview.counts.openReports],
    ];
    for (const [label, value] of statLabels) {
      const tile = element('div', 'stat-tile');
      append(tile, element('span', '', label), element('strong', '', value));
      $('#adminStats').append(tile);
    }
    clear(queue);
    if (!pending.items.length) queue.append(emptyState('No older uploads are waiting for review', 'New uploads are published automatically. Community reports still appear below.'));
    for (const item of pending.items) queue.append(createAdminModRow(item));

    clear(reports);
    if (!reportList.items.length) reports.append(emptyState('No open reports', 'There are no unresolved community reports.'));
    for (const report of reportList.items) reports.append(createReportRow(report));
  } catch (error) {
    clear(queue);
    queue.append(emptyState('Could not load moderation data', error.message));
  }
}

function createAdminModRow(item) {
  const row = element('article', 'stack-item');
  const icon = element('div', 'stack-icon', initials(item.title));
  const main = element('div', 'stack-main');
  append(main,
    element('h3', '', item.title),
    element('p', '', item.description),
  );
  const meta = element('div', 'stack-meta');
  append(meta,
    element('span', '', `by @${item.creator?.username || 'unknown'}`),
    element('span', '', packageLabel(item.packageType)),
    element('span', '', readableBytes(item.fileSize)),
    element('span', '', `SHA-256 ${item.sha256}`),
  );
  main.append(meta);
  const actions = element('div', 'stack-actions');
  actions.append(button('Inspect file', 'small-button', () => {
    window.open(`/api/admin/mods/${item.id}/file`, '_blank', 'noopener');
  }));
  actions.append(button('Approve', 'small-button', () => moderate(item.id, 'approve')));
  actions.append(button('Reject', 'small-button danger', () => moderate(item.id, 'reject')));
  append(row, icon, main, actions);
  return row;
}

async function moderate(id, action) {
  let note = '';
  if (action === 'reject') {
    note = window.prompt('Optional reason for rejecting this upload:', '') ?? null;
    if (note === null) return;
  }
  try {
    await api(`/api/admin/mods/${id}/moderate`, {
      method: 'PATCH',
      body: JSON.stringify({ action, note }),
    });
    toast(action === 'approve' ? 'Upload published.' : 'Upload rejected.');
    loadAdmin();
  } catch (error) { toast(error.message, 'error'); }
}

function createReportRow(report) {
  const row = element('article', 'stack-item');
  const icon = element('div', 'stack-icon', '⚑');
  const main = element('div', 'stack-main');
  append(main,
    element('h3', '', report.modTitle),
    element('p', 'report-reason', report.reason),
    element('p', '', report.details || 'No additional details provided.'),
  );
  main.append(element('div', 'stack-meta', `Reported by @${report.reporter} · ${formatDate(report.createdAt)}`));
  const actions = element('div', 'stack-actions');
  actions.append(button('Open mod', 'small-button', () => openDetail(report.modId)));
  actions.append(button('Resolve', 'small-button', () => updateReport(report.id, 'resolved')));
  actions.append(button('Dismiss', 'small-button danger', () => updateReport(report.id, 'dismissed')));
  append(row, icon, main, actions);
  return row;
}

async function updateReport(id, status) {
  const note = window.prompt('Optional moderator note:', '') ?? '';
  try {
    await api(`/api/admin/reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status, note }) });
    toast(`Report ${status}.`);
    loadAdmin();
  } catch (error) { toast(error.message, 'error'); }
}

async function copyProfileLink() {
  const url = `${window.location.origin}/?creator=${encodeURIComponent(state.user.username)}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('Profile link copied.');
  } catch {
    toast(url);
  }
}

let makerFullscreenPortal = null;
let makerFullscreenPlaceholder = null;
let makerFullscreenChildDocument = null;

function makerNativeFullscreenActive(frame) {
  if (!frame) return false;
  if (document.fullscreenElement === frame) return true;
  try { return Boolean(frame.contentDocument?.fullscreenElement); }
  catch { return false; }
}

function updateMakerFullscreenButtons(active) {
  const isActive = Boolean(active);
  const button = $('#makerFullscreenButton');
  if (!button) return;
  button.textContent = isActive ? '↙ Exit full screen' : '⛶ Full screen';
  button.setAttribute('aria-pressed', String(isActive));
  button.setAttribute('aria-label', isActive ? 'Exit full screen Mod Maker' : 'Open Mod Maker full screen');
}

function syncMakerFullscreen() {
  const frame = $('#modMakerFrame');
  if (!frame) return;
  const active = makerNativeFullscreenActive(frame) || Boolean(makerFullscreenPortal);
  updateMakerFullscreenButtons(active);
  try {
    frame.contentWindow?.postMessage({ type: 'blockvault:fullscreen-state', active }, window.location.origin);
  } catch { /* The iframe may still be navigating. */ }
}

function setMakerFullscreenFallback(active) {
  const frame = $('#modMakerFrame');
  if (!frame) return;
  if (active && !makerFullscreenPortal) {
    if (!frame.parentNode) return;
    makerFullscreenPlaceholder = document.createComment('BlockVault Mod Maker position');
    frame.parentNode.insertBefore(makerFullscreenPlaceholder, frame);
    makerFullscreenPortal = document.createElement('div');
    makerFullscreenPortal.className = 'maker-fullscreen-portal';
    makerFullscreenPortal.setAttribute('role', 'region');
    makerFullscreenPortal.setAttribute('aria-label', 'Fullscreen Mod Maker');
    document.body.append(makerFullscreenPortal);
    makerFullscreenPortal.append(frame);
  } else if (!active && makerFullscreenPortal) {
    if (makerFullscreenPlaceholder?.parentNode) {
      makerFullscreenPlaceholder.parentNode.insertBefore(frame, makerFullscreenPlaceholder);
    }
    makerFullscreenPlaceholder?.remove();
    makerFullscreenPortal.remove();
    makerFullscreenPortal = null;
    makerFullscreenPlaceholder = null;
  }
  document.body.classList.toggle('maker-fullscreen-active', Boolean(makerFullscreenPortal));
  syncMakerFullscreen();
}

function exitMakerFullscreen() {
  const frame = $('#modMakerFrame');
  if (!frame) return;
  if (makerFullscreenPortal) {
    setMakerFullscreenFallback(false);
    return;
  }
  if (document.fullscreenElement) {
    const result = document.exitFullscreen?.();
    result?.catch?.(() => {});
    return;
  }
  try {
    const childDocument = frame.contentDocument;
    if (childDocument?.fullscreenElement) {
      const result = childDocument.exitFullscreen?.();
      result?.catch?.(() => {});
      return;
    }
  } catch { /* The embedded document may still be loading. */ }
  syncMakerFullscreen();
}

function toggleMakerFullscreen() {
  const frame = $('#modMakerFrame');
  if (!frame) return;
  if (makerNativeFullscreenActive(frame) || makerFullscreenPortal) {
    exitMakerFullscreen();
    return;
  }
  // Called synchronously from the click handler to preserve browser user activation.
  try {
    if (typeof frame.requestFullscreen !== 'function') {
      setMakerFullscreenFallback(true);
      toast('Native fullscreen is unavailable; using the expanded editor view.', 'error');
      return;
    }
    const request = frame.requestFullscreen({ navigationUI: 'hide' });
    if (request?.catch) {
      request.catch((error) => {
        setMakerFullscreenFallback(true);
        toast('Browser fullscreen was blocked; expanded editor view is active. ' + (error?.message || ''), 'error');
      });
    }
  } catch (error) {
    setMakerFullscreenFallback(true);
    toast('Browser fullscreen was unavailable; expanded editor view is active. ' + (error?.message || ''), 'error');
  }
}

function attachMakerFullscreenListeners() {
  const frame = $('#modMakerFrame');
  if (!frame) return;
  try {
    const childDocument = frame.contentDocument;
    if (!childDocument || childDocument === makerFullscreenChildDocument) return;
    makerFullscreenChildDocument = childDocument;
    childDocument.addEventListener('fullscreenchange', syncMakerFullscreen);
    childDocument.addEventListener('webkitfullscreenchange', syncMakerFullscreen);
    syncMakerFullscreen();
  } catch { /* Same-origin checks prevent binding to an unexpected document. */ }
}

window.BlockVaultMaker = Object.freeze({
  toggleFullscreen: toggleMakerFullscreen,
  exitFullscreen: exitMakerFullscreen,
  enterFallback: () => setMakerFullscreenFallback(true),
  syncFullscreen: syncMakerFullscreen
});

function receiveMakerPackage(event) {
  const frame = $('#modMakerFrame');
  if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
  const data = event.data;
  if (data?.type === 'blockvault:fullscreen-state') {
    updateMakerFullscreenButtons(Boolean(data.active) || Boolean(makerFullscreenPortal));
    return;
  }
  if (!data || data.type !== 'blockvault:forge-package' || !(data.packageBlob instanceof Blob)) return;
  const maxBytes = state.maxUploadBytes || 50 * 1024 * 1024;
  if (data.packageBlob.size < 22) { toast('The generated package is empty or incomplete.', 'error'); return; }
  if (data.packageBlob.size > maxBytes) {
    toast(`The generated package is larger than BlockVault's ${readableBytes(maxBytes)} upload limit.`, 'error');
    return;
  }
  let filename = String(data.filename || 'minecraft-addon.mcaddon').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  if (!/\.mcaddon$/i.test(filename)) filename = filename.replace(/\.[^.]*$/, '') + '.mcaddon';
  state.pendingMakerFile = new File([data.packageBlob], filename, { type: 'application/octet-stream', lastModified: Date.now() });
  const meta = data.meta && typeof data.meta === 'object' ? data.meta : {};
  const title = String(meta.title || 'My Minecraft Add-on').trim().slice(0, 90);
  const description = String(meta.description || '').trim().slice(0, 5000);
  $('#uploadTitle').value = title.length >= 3 ? title : 'My Minecraft Add-on';
  $('#uploadDescription').value = description.length >= 20 ? description : 'A Minecraft Bedrock add-on created with BlockVault Forge.';
  $('#uploadCategory').value = 'Add-ons';
  $('#uploadGameVersion').value = String(meta.gameVersion || '').slice(0, 60);
  $('#uploadPackVersion').value = String(meta.packVersion || '1.0.0').slice(0, 40);
  $('#rightsConfirm').checked = false;
  updateSelectedFile();
  setFeedback('#uploadFeedback', 'Generated .mcaddon received from the built-in Mod Maker. Review the details and confirm you have permission to share it before publishing.');
  setPage('upload');
  toast('Mod Maker package added to the upload form.');
}

function bindEvents() {
  $$('[data-page]').forEach((node) => node.addEventListener('click', () => setPage(node.dataset.page)));
  $('#loginButton').addEventListener('click', () => openAuth('login'));
  $('#registerButton').addEventListener('click', () => openAuth('register'));
  $('#switchAuth').addEventListener('click', () => openAuth(state.isRegistering ? 'login' : 'register'));
  $('#authForm').addEventListener('submit', submitAuth);
  $('#logoutButton').addEventListener('click', signOut);
  $('#accountChip').addEventListener('click', () => $('#accountDropdown').classList.toggle('hidden'));
  $('#uploadForm').addEventListener('submit', submitUpload);
  $('#makerFullscreenButton')?.addEventListener('click', toggleMakerFullscreen);
  document.addEventListener('fullscreenchange', syncMakerFullscreen);
  document.addEventListener('webkitfullscreenchange', syncMakerFullscreen);
  $('#modMakerFrame')?.addEventListener('load', attachMakerFullscreenListeners);
  attachMakerFullscreenListeners();
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && makerFullscreenPortal) exitMakerFullscreen();
  });
  window.addEventListener('message', receiveMakerPackage);
  $('#packageFile').addEventListener('change', () => { state.pendingMakerFile = null; updateSelectedFile(); });
  $('#dropzone').addEventListener('dragover', (event) => {
    event.preventDefault();
    $('#dropzone').classList.add('dragging');
  });
  $('#dropzone').addEventListener('dragleave', () => $('#dropzone').classList.remove('dragging'));
  $('#dropzone').addEventListener('drop', (event) => {
    event.preventDefault();
    $('#dropzone').classList.remove('dragging');
    if (event.dataTransfer.files.length) {
      state.pendingMakerFile = null;
      $('#packageFile').files = event.dataTransfer.files;
      updateSelectedFile();
    }
  });
  $('#profileForm').addEventListener('submit', saveProfile);
  $('#copyProfileLink').addEventListener('click', copyProfileLink);
  $('#refreshAdmin').addEventListener('click', loadAdmin);
  $('#menuButton').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#searchInput').addEventListener('input', debounce((event) => {
    state.search = event.target.value.trim();
    state.pageNumber = 1;
    loadExplore();
  }, 280));
  $('#sortSelect').addEventListener('change', (event) => {
    state.sort = event.target.value;
    state.pageNumber = 1;
    loadExplore();
  });
  $$('[data-close-modal]').forEach((node) => node.addEventListener('click', () => {
    closeModal(node.closest('.modal-backdrop'));
  }));
  $$('.modal-backdrop').forEach((modal) => modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal(modal);
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $$('.modal-backdrop').forEach((modal) => closeModal(modal));
    if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
      event.preventDefault();
      setPage('explore');
      $('#searchInput').focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.account-menu')) hide($('#accountDropdown'));
  });
}

function updateSelectedFile() {
  const file = state.pendingMakerFile || $('#packageFile').files[0];
  const node = $('#selectedFile');
  if (!file) {
    hide(node);
    setText('#selectedFile', '');
    return;
  }
  setText('#selectedFile', `${file.name} · ${readableBytes(file.size)}`);
  show(node);
}

function debounce(callback, delay) {
  let timer;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), delay);
  };
}

async function boot() {
  bindEvents();
  try {
    const bootstrap = await api('/api/bootstrap');
    state.user = bootstrap.user;
    state.csrfToken = bootstrap.csrfToken;
    state.categories = bootstrap.categories;
    state.maxUploadBytes = bootstrap.maxUploadBytes;
    updateAccountUI();
    createCategoryPills();
    const categorySelect = $('#uploadCategory');
    categorySelect.replaceChildren();
    for (const category of state.categories) {
      const option = element('option', '', category);
      option.value = category;
      categorySelect.append(option);
    }
    setText('#uploadLimitText', `Maximum package size: ${readableBytes(bootstrap.maxUploadBytes)}. Package structure is checked before submission.`);
    await loadExplore();

    const params = new URLSearchParams(window.location.search);
    const creator = params.get('creator');
    if (creator) openCreator(creator);
  } catch (error) {
    toast(`Could not connect to BlockVault: ${error.message}`, 'error');
  }
}

document.addEventListener('DOMContentLoaded', boot);
