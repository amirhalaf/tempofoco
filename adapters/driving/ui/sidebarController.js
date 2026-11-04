// Views sem entrada própria no menu → entrada pela qual o usuário chega nelas.
// O Cronograma e o assistente saíram do menu e são abertos por Configurações,
// então é "Configurações" que fica destacado enquanto eles estão abertos.
const NAV_PARENT = { cronograma: 'config', assistente: 'config' };

export function createSidebarController() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');

  overlay.addEventListener('click', _close);

  function _close() {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
  }

  return {
    setActive(view) {
      document.querySelectorAll('.nav-item').forEach(el => {
        el.classList.remove('active');
        el.removeAttribute('aria-current');
      });
      const target = document.querySelector(`.nav-item[data-view="${NAV_PARENT[view] || view}"]`);
      if (target) {
        target.classList.add('active');
        target.setAttribute('aria-current', 'page');
      }
    },
    toggle() {
      const isOpen = sidebar.classList.contains('open');
      sidebar.classList.toggle('open', !isOpen);
      overlay.classList.toggle('open', !isOpen);
    },
    close: _close,
  };
}
