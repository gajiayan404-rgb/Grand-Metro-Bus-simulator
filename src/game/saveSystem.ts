import type { BusId, CareerProgress, GameSettings } from '../types/game';
import { BUS_LIVERIES, BUS_MODELS, DEFAULT_SETTINGS } from './specs';

const PROGRESS_KEY = 'grand_metro_bus_progress_v4';
const PREV_PROGRESS_KEY = 'grand_metro_bus_progress_v3';
const SETTINGS_KEY = 'grand_metro_bus_settings_v3';

export function createDefaultProgress(): CareerProgress {
  return {
    cash: 1000,
    xp: 0,
    level: 1,
    totalDistanceKm: 0,
    totalPassengers: 0,
    completedRoutes: {},
    unlockedLiveries: [
      'o405_goldenbay',
      'saffron_metro',
      'crimson_blaze',
      'coral_lime',
      'alpine_red',
    ],
    selectedBus: 'volgren_translink',
    selectedLivery: 'saffron_metro',
  };
}

export function loadProgress(): CareerProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const prevRaw = raw ?? localStorage.getItem(PREV_PROGRESS_KEY);
    if (!prevRaw) return createDefaultProgress();
    const parsed = JSON.parse(prevRaw) as Partial<CareerProgress>;
    const defaults = createDefaultProgress();
    const validLiveryIds = new Set(BUS_LIVERIES.map((l) => l.id));
    const mergedUnlocked = Array.from(
      new Set(
        [...defaults.unlockedLiveries, ...(parsed.unlockedLiveries ?? [])].filter((id) =>
          validLiveryIds.has(id)
        )
      )
    );
    const isMigratingFromV3 = !raw;
    const candidateBus = parsed.selectedBus as BusId | undefined;
    const selectedBus: BusId =
      !isMigratingFromV3 &&
      candidateBus &&
      Object.prototype.hasOwnProperty.call(BUS_MODELS, candidateBus)
        ? candidateBus
        : defaults.selectedBus;
    const selectedLivery = isMigratingFromV3
      ? defaults.selectedLivery
      : parsed.selectedLivery && mergedUnlocked.includes(parsed.selectedLivery)
        ? parsed.selectedLivery
        : defaults.selectedLivery;
    return {
      ...defaults,
      ...parsed,
      selectedBus,
      unlockedLiveries: mergedUnlocked,
      selectedLivery,
      completedRoutes: parsed.completedRoutes ?? {},
    };
  } catch {
    return createDefaultProgress();
  }
}

export function saveProgress(progress: CareerProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore quota errors
  }
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export function xpForLevel(level: number): number {
  return Math.floor(250 * Math.pow(level, 1.35));
}

export function addCareerXp(progress: CareerProgress, amount: number): boolean {
  progress.xp += Math.max(0, Math.round(amount));
  let leveledUp = false;
  while (progress.xp >= xpForLevel(progress.level)) {
    progress.xp -= xpForLevel(progress.level);
    progress.level++;
    leveledUp = true;
  }
  return leveledUp;
}
