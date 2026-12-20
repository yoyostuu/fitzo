// FITZA landing page behaviour
import './shared.js';

const menuBtn = document.getElementById('btn-mobile-menu');
const menu = document.getElementById('mobile-menu');

if (menuBtn && menu) {
  const setOpen = (open) => {
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.querySelector('.material-symbols-outlined').textContent = open ? 'close' : 'menu';
  };
  menuBtn.addEventListener('click', () => setOpen(menu.hidden));
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
  window.addEventListener('resize', () => { if (window.innerWidth >= 768) setOpen(false); });
}
