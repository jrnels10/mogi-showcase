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

      // If target matches system preference, clear stored override so OS switching works again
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

  // Keep color scheme synchronized across tabs
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      applyColorScheme(event.newValue);
    }
  });

  // Preview tab switcher & native <dialog> lightbox
  const previewTabs = Array.from(document.querySelectorAll('.preview-tab'));
  const previewTitle = document.getElementById('previewTitle');
  const previewCaption = document.getElementById('previewCaption');
  const openLightboxBtn = document.getElementById('openLightboxBtn');
  const lightbox = document.getElementById('mediaLightbox');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxCaption = document.getElementById('lightboxCaption');
  const lightboxFilename = document.getElementById('lightboxFilename');

  let activeSlide = previewTabs[0] ?? null;

  function selectSlide(tab) {
    activeSlide = tab;
    for (const btn of previewTabs) {
      const isSelected = btn === tab;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    }
    if (previewTitle) previewTitle.textContent = tab.dataset.title ?? '';
    if (previewCaption) previewCaption.textContent = tab.dataset.caption ?? '';
  }

  for (const tab of previewTabs) {
    tab.addEventListener('click', () => selectSlide(tab));
  }

  if (openLightboxBtn && lightbox instanceof HTMLDialogElement) {
    openLightboxBtn.addEventListener('click', () => {
      if (activeSlide) {
        if (lightboxTitle) lightboxTitle.textContent = activeSlide.dataset.title ?? 'Capture Specification';
        if (lightboxCaption) lightboxCaption.textContent = activeSlide.dataset.caption ?? '';
        if (lightboxFilename) {
          lightboxFilename.textContent = `assets/screenshots/${activeSlide.dataset.filename ?? ''}`;
        }
      }
      lightbox.showModal();
    });

    // Mandatory fallback for browsers without native <dialog closedby="any"> support (e.g. Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      lightbox.addEventListener('click', (event) => {
        if (event.target !== lightbox) return;
        const rect = lightbox.getBoundingClientRect();
        const isInside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isInside) {
          lightbox.close();
        }
      });
    }
  }
})();
