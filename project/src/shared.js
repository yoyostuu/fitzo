// Shared page bootstrap: styles + self-hosted icon font readiness.
import './styles.css';

const root = document.documentElement;
const ready = () => root.classList.add('icons-ready');
if (document.fonts?.load) {
  document.fonts.load('24px "Material Symbols Outlined"', 'home').then(ready, ready);
  setTimeout(ready, 4000); // never leave icons hidden if the font API misbehaves
} else ready();
