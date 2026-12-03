(() => {
  const STORAGE_KEY = 'color-scheme';
  const metaColorScheme = document.querySelector('meta[name="color-scheme"]');
  const themeToggle = document.getElementById('themeToggle');
  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function getStoredScheme() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function applyColorScheme(value) {
    if (!metaColorScheme) return;
    metaColorScheme.content = value === 'light' || value === 'dark' ? value : 'light dark';
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const systemScheme = systemDarkQuery.matches ? 'dark' : 'light';
      const currentRendered = getStoredScheme() ?? systemScheme;
      const targetScheme = currentRendered === 'dark' ? 'light' : 'dark';

      if (targetScheme === systemScheme) {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {}
        applyColorScheme(null);
      } else {
        try {
          localStorage.setItem(STORAGE_KEY, targetScheme);
        } catch {}
        applyColorScheme(targetScheme);
      }
    });
  }

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      applyColorScheme(event.newValue);
    }
  });

  // Interactive 2D Topo / 3D Terrain preview toggle
  const mapPreview = document.getElementById('mapModePreview');
  const mapCaption = document.getElementById('mapModeCaption');
  const mapModeBtns = Array.from(document.querySelectorAll('[data-map-mode]'));

  for (const btn of mapModeBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mapMode === '3d' ? '3d' : '2d';
      if (mapPreview) {
        mapPreview.dataset.mode = mode;
      }
      if (mapCaption) {
        mapCaption.textContent =
          mode === '3d'
            ? 'Pitched 3D terrain relief & hillshade · Mapbox DEM'
            : 'Standard & Satellite · Mapbox Terrain v2 contours in ft or m';
      }
      for (const other of mapModeBtns) {
        const active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-selected', String(active));
      }
    });
  }

  // Interactive Safety Check-In status preview
  const statusButtons = Array.from(document.querySelectorAll('[data-status-pick]'));
  const statusBadge = document.getElementById('statusBadgePreview');

  for (const btn of statusButtons) {
    btn.addEventListener('click', () => {
      for (const other of statusButtons) {
        other.classList.toggle('is-selected', other === btn);
      }
      if (statusBadge) {
        statusBadge.dataset.status = btn.dataset.statusPick ?? 'OK';
        statusBadge.textContent = `Status: ${btn.dataset.statusLabel ?? 'All Good'}`;
      }
    });
  }
})();
