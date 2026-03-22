// ── CDN Base URLs ─────────────────────────────────────────────────────
const COVER_URL = "https://cdn.jsdelivr.net/gh/gn-math/covers@main";
const HTML_URL  = "https://cdn.jsdelivr.net/gh/gn-math/html@main";
const ZONES_URL = "https://cdn.jsdelivr.net/gh/gn-math/assets@main/zones.json";

// ── Source definition (filled after fetch) ────────────────────────────
const GAME_LISTS = [
  {
    Name: "gn-math",
    Icon: "ri-calculator-line",
    Type: "local",
    games: []   // populated by fetchGames()
  }
];

// ── Globals ───────────────────────────────────────────────────────────
const browserView   = document.getElementById("browser-view");
const grid          = document.getElementById("grid");
const noResults     = document.querySelector(".no-results-message");
const listDesc      = document.getElementById("list-description");
const gridLoading   = document.getElementById("grid-loading");
const dropdowns     = document.querySelectorAll(".dropdown-wrapper");
const gameOverlay   = document.getElementById("game-overlay");
const srcWrapper    = document.getElementById("source-dropdown-wrapper");
const srcContainer  = document.getElementById("source-options-container");
const srcText       = srcWrapper.querySelector(".dropdown-menu .dropdown-text");
const srcIcon       = document.getElementById("current-source-icon");
const searchBar     = document.querySelector(".search-bar");
const input         = searchBar.querySelector("input");
const filterIcon    = document.querySelector(".filter-icon");
const filterWrapper = document.getElementById("filter-dropdown-wrapper");
const backdrop      = document.getElementById("backdrop");
const iframe        = document.getElementById("game-content-frame");
const loadingCont   = document.getElementById("loading-container");
const loadingMsg    = document.getElementById("loading-message");
const btnPanel      = document.getElementById("button-panel");
const fullscreenBtn = document.getElementById("fullscreen-btn");
const backBtn       = document.getElementById("back-btn");
const globalBtn     = document.getElementById("global-search-btn");
const globalStatus  = document.getElementById("global-status-text");

let currentFilteredList = [];
let renderedCount = 0;
const BATCH_SIZE = 50;
const sentinel = document.createElement("div");
sentinel.style.cssText = "height:20px;width:100%;";

let imageObserver, scrollObserver;
let currentSource = null;
let currentFilter = "default";
let allGames = [];
let switchTextTimeout;
let isGlobalSearch = false;
let debounceTimer;

const GRADIENT_PALETTE = Array.from({ length: 20 }, (_, i) => {
  const h = Math.floor((360 / 20) * i);
  return `linear-gradient(135deg,hsl(${h},55%,65%),hsl(${(h + 40) % 360},55%,55%))`;
});
const randomBg = () => GRADIENT_PALETTE[Math.floor(Math.random() * GRADIENT_PALETTE.length)];

// ── URL placeholder replacement ───────────────────────────────────────
function resolveUrl(url) {
  if (!url) return "";
  return url
    .replace(/\{COVER_URL\}/g, COVER_URL)
    .replace(/\{HTML_URL\}/g,  HTML_URL);
}

// ── Fetch games from CDN ──────────────────────────────────────────────
async function fetchGames() {
  gridLoading.classList.add("visible");
  try {
    const res  = await fetch(ZONES_URL + "?t=" + Date.now());
    const data = await res.json();

    GAME_LISTS[0].games = data
      .filter(g => g.id !== -1)
      .map(g => ({
        name:       g.name,
        cover:      resolveUrl(g.cover),
        url:        resolveUrl(g.url),
        featured:   !!g.featured,
        special:    g.special || [],
        author:     g.author     || "",
        authorLink: g.authorLink || ""
      }));
  } catch (err) {
    console.error("Failed to fetch zones.json:", err);
    gridLoading.textContent = "FAILED TO LOAD GAMES";
    return;
  }
  gridLoading.classList.remove("visible");
  initSource();
}

// ── Search ────────────────────────────────────────────────────────────
function runSearchDebounced() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(filterSortGames, isGlobalSearch ? 400 : 250);
}

function setPlaceholder() {
  input.placeholder = isGlobalSearch
    ? "Search all sources..."
    : `Search ${currentSource ? currentSource.Name : "games"}...`;
}

function handleScrollMasks() {
  grid.classList.toggle("show-top-mask", grid.scrollTop > 10);
  const atBottom = grid.scrollHeight - grid.scrollTop <= grid.clientHeight + 10;
  grid.classList.toggle("show-bottom-mask", !atBottom && grid.scrollHeight > grid.clientHeight);
}

function performGlobalSearch() {
  const q = input.value.toLowerCase();
  if (!q) { clearGrid(); noResults.style.display = "none"; return; }

  globalStatus.classList.add("visible");
  grid.classList.add("fade-games");

  let combined = [];
  GAME_LISTS.forEach(source => {
    source.games
      .filter(g => g.name.toLowerCase().includes(q))
      .forEach(g => combined.push({ ...g, sourceName: source.Name, sourceIcon: source.Icon }));
  });

  // Dedupe
  const seen = new Set();
  combined = combined.filter(item => {
    const id = `${item.name}-${item.url}`;
    return seen.has(id) ? false : seen.add(id);
  });

  if (currentFilter === "alphabetical") combined.sort((a, b) => a.name.localeCompare(b.name));

  currentFilteredList = combined;
  clearGrid();
  noResults.style.display = combined.length === 0 ? "block" : "none";
  renderNextBatch();
  globalStatus.classList.remove("visible");
  grid.classList.remove("fade-games");
  handleScrollMasks();
}

function clearGrid() {
  renderedCount = 0;
  grid.querySelectorAll(".card, .games-divider, #sentinel-marker").forEach(el => el.remove());
}

function filterSortGames() {
  if (isGlobalSearch) { performGlobalSearch(); return; }

  const q = input.value.toLowerCase();
  let filtered = allGames.filter(g => g.name.toLowerCase().includes(q));

  if (currentFilter === "alphabetical") {
    filtered.sort((a, b) => a.name.localeCompare(b.name));
    currentFilteredList = filtered;
  } else {
    const featured = filtered.filter(g => g.featured);
    const regular  = filtered.filter(g => !g.featured);
    currentFilteredList = [...featured];
    if (featured.length && regular.length) currentFilteredList.push({ isDivider: true });
    currentFilteredList.push(...regular);
  }

  clearGrid();
  noResults.style.display = filtered.length === 0 && q ? "block" : "none";
  renderNextBatch();
  handleScrollMasks();
}

// ── Image Loading ─────────────────────────────────────────────────────
function loadImage(card) {
  if (card.classList.contains("loaded")) return;
  const url = card.dataset.src;
  if (!url) {
    card.style.setProperty("--bg-image", randomBg());
    card.classList.add("no-image-style", "loaded");
    return;
  }
  const img = new Image();
  img.onload  = () => {
    card.style.setProperty("--bg-image", `url('${url}')`);
    card.classList.remove("no-image-style");
    card.classList.add("loaded");
  };
  img.onerror = () => {
    card.style.setProperty("--bg-image", randomBg());
    card.classList.add("no-image-style", "loaded");
  };
  img.src = url;
}

function setupObservers() {
  imageObserver = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) { loadImage(e.target); imageObserver.unobserve(e.target); }
    });
  }, { root: grid, rootMargin: "200px" });

  scrollObserver = new IntersectionObserver(entries => {
    if (entries[0].isIntersecting) renderNextBatch();
  }, { root: grid, rootMargin: "600px" });
}

// ── Card Creation ─────────────────────────────────────────────────────
function getCardTypeLabel(game) {
  if (game.special && game.special.length) {
    return game.special[0].toUpperCase();
  }
  return "GAME";
}

function createCard(game) {
  const card = document.createElement("div");
  card.className = game.featured ? "card featured" : "card";

  const nameEl = document.createElement("div");
  nameEl.className = "card-name";
  nameEl.textContent = game.name;
  card.appendChild(nameEl);

  const info = document.createElement("div");
  info.className = "card-info-container";

  const ico = document.createElement("i");
  ico.className = game.sourceIcon || srcIcon.className;
  info.appendChild(ico);

  const txt = document.createElement("div");
  txt.className = "card-info-text";

  if (isGlobalSearch && game.sourceName) {
    const sl = document.createElement("div");
    sl.className = "card-source-name";
    sl.textContent = game.sourceName;
    txt.appendChild(sl);
  } else {
    const tl = document.createElement("div");
    tl.className = "card-type";
    tl.textContent = getCardTypeLabel(game);
    txt.appendChild(tl);
  }
  info.appendChild(txt);
  card.appendChild(info);

  if (game.cover) card.dataset.src = game.cover;

  card.addEventListener("click", () => playGame(game.url, game.name));
  return card;
}

function renderNextBatch() {
  if (renderedCount >= currentFilteredList.length) return;
  const frag = document.createDocumentFragment();
  currentFilteredList.slice(renderedCount, renderedCount + BATCH_SIZE).forEach(item => {
    if (item.isDivider) {
      const d = document.createElement("div");
      d.className = "games-divider";
      frag.appendChild(d);
    } else {
      const card = createCard(item);
      frag.appendChild(card);
      imageObserver.observe(card);
    }
  });
  sentinel.remove();
  grid.appendChild(frag);
  renderedCount += Math.min(BATCH_SIZE, currentFilteredList.length - renderedCount);
  if (renderedCount < currentFilteredList.length) {
    sentinel.id = "sentinel-marker";
    grid.appendChild(sentinel);
    scrollObserver.observe(sentinel);
  }
}

// ── Source Loading ────────────────────────────────────────────────────
function loadSource(source) {
  currentSource = source;
  srcText.textContent = source.Name;
  srcIcon.className = source.Icon || "ri-file-line";
  input.value = "";
  setPlaceholder();
  listDesc.style.display = source.Description ? "block" : "none";
  if (source.Description) listDesc.innerHTML = source.Description;
  allGames = source.games || [];
  filterSortGames();
}

// ── Game Player ───────────────────────────────────────────────────────
async function playGame(url, gameName) {
  if (!url) return;

  if (url.startsWith("http") && !url.startsWith(HTML_URL)) {
    window.open(url, "_blank");
    return;
  }

  gameOverlay.style.display = "block";
  void gameOverlay.offsetWidth;
  loadingMsg.textContent = "LOADING..";
  loadingMsg.classList.remove("fade-slide-out", "fade-slide-in");
  iframe.src = "about:blank";
  iframe.style.display = "none";
  btnPanel.style.display = "none";
  loadingCont.style.display = "block";
  loadingCont.classList.remove("fade-out");
  requestAnimationFrame(() => {
    browserView.classList.add("view-hidden");
    gameOverlay.classList.add("view-active");
  });

  switchTextTimeout = setTimeout(() => animateText("STILL LOADING.."), 4000);

  try {
    const res  = await fetch(url + "?t=" + Date.now());
    const html = await res.text();
    clearTimeout(switchTextTimeout);
    const doc = iframe.contentDocument || iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    finishLoading();
  } catch (err) {
    clearTimeout(switchTextTimeout);
    switchTextTimeout = setTimeout(() => animateText("STILL LOADING.."), 4000);
    iframe.onload = () => { clearTimeout(switchTextTimeout); finishLoading(); };
    iframe.src = url;
  }
}

function exitGame() {
  gameOverlay.classList.remove("view-active");
  iframe.src = "about:blank";
  iframe.style.display = "none";
  iframe.style.opacity = "0";
  btnPanel.style.display = "none";
  loadingCont.style.display = "none";
  clearTimeout(switchTextTimeout);
  requestAnimationFrame(() => {
    browserView.classList.remove("view-hidden");
    setTimeout(() => { gameOverlay.style.display = "none"; }, 300);
  });
}

function finishLoading() {
  loadingCont.classList.add("fade-out");
  loadingCont.addEventListener("animationend", () => {
    loadingCont.style.display = "none";
    iframe.style.display = "block";
    btnPanel.style.display = "flex";
    iframe.style.opacity = 1;
    iframe.focus();
  }, { once: true });
}

function animateText(text) {
  loadingMsg.classList.remove("fade-slide-in");
  loadingMsg.classList.add("fade-slide-out");
  loadingMsg.addEventListener("animationend", () => {
    loadingMsg.textContent = text;
    loadingMsg.classList.remove("fade-slide-out");
    loadingMsg.classList.add("fade-slide-in");
  }, { once: true });
}

// ── Dropdown Helpers ──────────────────────────────────────────────────
function closeAllDropdowns() {
  dropdowns.forEach(w => {
    w.classList.remove("open");
    const chev = w.querySelector(".ri-arrow-up-s-line");
    if (chev) { chev.classList.replace("ri-arrow-up-s-line", "ri-arrow-down-s-line"); }
  });
  backdrop.classList.remove("active");
}

// ── Init ──────────────────────────────────────────────────────────────
function initSource() {
  srcContainer.innerHTML = "";
  const col = document.createElement("div");
  col.className = "dropdown-column";
  srcContainer.appendChild(col);

  GAME_LISTS.forEach((src, i) => {
    const opt = document.createElement("div");
    opt.className = "option";
    opt.dataset.index = i;
    opt.innerHTML = `<i class="${src.Icon || "ri-file-line"}"></i>${src.Name}`;
    col.appendChild(opt);
  });

  if (GAME_LISTS.length) loadSource(GAME_LISTS[0]);
}

function init() {
  setupObservers();
  gridLoading.classList.add("visible");
  fetchGames();
}

// ── Event Listeners ───────────────────────────────────────────────────
input.addEventListener("input", runSearchDebounced);

globalBtn.addEventListener("click", () => {
  isGlobalSearch = !isGlobalSearch;
  globalBtn.classList.toggle("active", isGlobalSearch);
  srcWrapper.classList.toggle("searching-mode", isGlobalSearch);
  grid.classList.add("fade-games");
  setTimeout(() => {
    clearGrid();
    setPlaceholder();
    if (!isGlobalSearch) loadSource(currentSource);
    input.focus();
    grid.classList.remove("fade-games");
  }, 350);
});

filterIcon.addEventListener("click", e => {
  e.stopPropagation();
  const opening = !filterWrapper.classList.contains("open");
  closeAllDropdowns();
  if (opening) { filterWrapper.classList.add("open"); backdrop.classList.add("active"); }
});

dropdowns.forEach(wrapper => {
  const menu = wrapper.querySelector(".dropdown-menu");
  const opts = wrapper.querySelector(".dropdown-options");

  if (menu) {
    menu.addEventListener("click", e => {
      if (wrapper.classList.contains("searching-mode")) return;
      e.stopPropagation();
      const opening = !wrapper.classList.contains("open");
      closeAllDropdowns();
      if (opening) {
        wrapper.classList.add("open");
        backdrop.classList.add("active");
        const chev = menu.querySelector(".ri-arrow-down-s-line");
        if (chev) chev.classList.replace("ri-arrow-down-s-line", "ri-arrow-up-s-line");
      }
    });
  }

  opts.addEventListener("click", e => {
    const opt = e.target.closest(".option");
    if (!opt) return;
    if (wrapper === srcWrapper) {
      const src = GAME_LISTS[opt.dataset.index];
      if (src && src !== currentSource) loadSource(src);
    } else if (wrapper === filterWrapper) {
      const val = opt.dataset.value;
      if (currentFilter !== val) { currentFilter = val; filterSortGames(); }
    }
    closeAllDropdowns();
  });
});

document.addEventListener("click", e => {
  if (!e.target.closest(".dropdown-wrapper") && !e.target.closest(".search-bar"))
    closeAllDropdowns();
});

document.addEventListener("mousedown", e => {
  if (gameOverlay.classList.contains("view-active") && !e.target.closest("#button-panel"))
    setTimeout(() => iframe.focus(), 10);
});

fullscreenBtn.addEventListener("click", () => {
  if (iframe.requestFullscreen) iframe.requestFullscreen();
  else if (iframe.webkitRequestFullscreen) iframe.webkitRequestFullscreen();
  setTimeout(() => iframe.focus(), 100);
});

backBtn.addEventListener("click", exitGame);
backdrop.addEventListener("click", closeAllDropdowns);
grid.addEventListener("scroll", handleScrollMasks);
new ResizeObserver(handleScrollMasks).observe(grid);

init();
