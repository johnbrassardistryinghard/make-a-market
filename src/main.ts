import './style.css';

const app = document.querySelector<HTMLElement>('#app');
if (app) {
  app.innerHTML = `
    <h1>Make a Market</h1>
    <p>Quote a bid and an ask on an uncertain outcome. Earn the spread from noise traders, and don't get picked off by the informed ones.</p>
    <p class="soon">The game engine is being built. A playable version is coming soon.</p>
  `;
}
