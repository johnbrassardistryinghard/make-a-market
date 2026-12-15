import './style.css';
import { mountApp } from './ui/app.ts';

const app = document.querySelector<HTMLElement>('#app');
if (app) mountApp(app);
