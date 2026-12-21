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

  const ride = document.getElementById('ride');
  const play = document.getElementById('playRide');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const start = () => {
    if (!ride.src) ride.src = './ride.mp4';
    ride.play().catch(() => { ride.controls = true; });
  };
  ride.addEventListener('play', () => { play.textContent = 'Pause map demo'; });
  ride.addEventListener('pause', () => { play.textContent = 'Play map demo'; });
  play.addEventListener('click', () => {
    if (ride.paused) {
      start();
      if (window.innerWidth < 981) ride.scrollIntoView({block: 'center'});
    } else ride.pause();
  });
  if (!motion.matches && !navigator.connection?.saveData) start();
  motion.addEventListener('change', () => { if (motion.matches) ride.pause(); });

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

