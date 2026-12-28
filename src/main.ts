import './style.css';
import { BusGameEngine } from './game/gameEngine';
import { loadProgress } from './game/saveSystem';
import { preloadBusModel } from './world/busBuilder';

const initialProgress = loadProgress();
preloadBusModel(initialProgress.selectedBus);

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

// Yield 0ms so Chromium flushes preloaded bus HTTP requests onto the network before synchronous WebGL init
setTimeout(() => {
  const engine = new BusGameEngine(canvas, uiRoot, initialProgress);
  (window as unknown as { __busGame?: BusGameEngine }).__busGame = engine;
}, 0);
