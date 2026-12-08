import {
  createVillageState,
  LANDMARK_IDS,
  MOOD_IDS,
  type LandmarkId,
  type MoodId,
} from '../state/villageState';
import { MOOD_PRESETS } from '../state/moodPresets';

type VillageSnapshot = ReturnType<ReturnType<typeof createVillageState>['getState']>;

const LANDMARK_NAMES: Record<LandmarkId, string> = {
  overview: 'Overview',
  bakery: 'Clocktower Bakery',
  train: 'Cinnamon Express',
  pond: 'Skating Pond',
  square: 'Village Square',
};

export function createHud(
  container: HTMLElement,
  actions: {
    setMood(id: MoodId): void;
    focusLandmark(id: LandmarkId): void;
    triggerBlizzard(): void;
    toggleTour(): void;
    toggleAudio(): void;
    togglePhotoMode(): void;
  },
) {
  const root = document.createElement('div');
  root.className = 'hud';
  root.innerHTML = `
    <header class="hud-header">
      <p class="hud-kicker">A LITTLE WORLD BAKED BY HAND</p>
      <h1 class="hud-title">Biscuit Hollow</h1>
    </header>
    <div class="hud-dock" role="group" aria-label="Village controls">
      <details class="hud-menu" data-menu="moods">
        <summary class="hud-control hud-summary" aria-expanded="false">Moods</summary>
        <div class="hud-menu-list" role="group" aria-label="Moods">
          ${MOOD_IDS.map((id) => `<button type="button" data-mood="${id}" aria-pressed="${id === 'twilight'}">${MOOD_PRESETS[id].name}</button>`).join('')}
        </div>
      </details>
      <details class="hud-menu" data-menu="landmarks">
        <summary class="hud-control hud-summary" aria-expanded="false">Landmarks</summary>
        <div class="hud-menu-list" role="group" aria-label="Landmarks">
          ${LANDMARK_IDS.map((id) => `<button type="button" data-landmark="${id}" aria-pressed="${id === 'overview'}">${LANDMARK_NAMES[id]}</button>`).join('')}
        </div>
      </details>
      <button type="button" class="hud-control" data-action="blizzard">Shake Snow</button>
      <button type="button" class="hud-control" data-action="tour" aria-pressed="false">Director Tour</button>
      <button type="button" class="hud-control" data-action="audio" aria-pressed="false">Sound off</button>
      <button type="button" class="hud-control" data-action="photo" aria-pressed="false" aria-keyshortcuts="h">Photo Mode <kbd aria-hidden="true">H</kbd></button>
    </div>
    <p class="hud-caption">Drag to wander · Scroll to explore</p>
    <button type="button" class="hud-restore" data-action="photo" aria-label="Exit Photo Mode" aria-keyshortcuts="h" hidden>Show controls <kbd aria-hidden="true">H</kbd></button>`;
  container.append(root);

  const moodButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-mood]')];
  const landmarkButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-landmark]')];
  const tourButton = root.querySelector<HTMLButtonElement>('[data-action="tour"]')!;
  const audioButton = root.querySelector<HTMLButtonElement>('[data-action="audio"]')!;
  const photoButton = root.querySelector<HTMLButtonElement>('[data-action="photo"]')!;
  const restoreButton = root.querySelector<HTMLButtonElement>('.hud-restore')!;

  function closeMenu(button: HTMLButtonElement) {
    const menu = button.closest('details');
    if (menu) (menu as HTMLDetailsElement).open = false;
  }

  function onClick(event: MouseEvent) {
    event.stopPropagation();
    if (!(event.target instanceof Element)) return;
    const summary = event.target.closest('summary');
    if (summary) {
      root.querySelectorAll('details').forEach(menu => {
        if (menu !== summary.parentElement) menu.open = false;
      });
      return;
    }
    const button = event.target.closest<HTMLButtonElement>('button[data-mood], button[data-landmark], button[data-action]');
    if (!button) return;

    const mood = button.dataset.mood;
    if (mood && (MOOD_IDS as readonly string[]).includes(mood)) {
      actions.setMood(mood as MoodId);
      closeMenu(button);
      return;
    }

    const landmark = button.dataset.landmark;
    if (landmark && (LANDMARK_IDS as readonly string[]).includes(landmark)) {
      actions.focusLandmark(landmark as LandmarkId);
      closeMenu(button);
      return;
    }

    if (button.dataset.action === 'blizzard') actions.triggerBlizzard();
    else if (button.dataset.action === 'tour') actions.toggleTour();
    else if (button.dataset.action === 'audio') actions.toggleAudio();
    else if (button.dataset.action === 'photo') actions.togglePhotoMode();
  }

  function onToggle(event: Event) {
    if (!(event.target instanceof HTMLDetailsElement)) return;
    event.target.querySelector('summary')?.setAttribute('aria-expanded', String(event.target.open));
  }

  function update(snapshot: VillageSnapshot): void {
    root.classList.toggle('hud-photo-mode', snapshot.photoMode);
    restoreButton.hidden = !snapshot.photoMode;
    root.dataset.mood = snapshot.mood;
    if (snapshot.photoMode) root.querySelectorAll('details').forEach(menu => { menu.open = false; });

    for (const button of moodButtons) {
      const active = button.dataset.mood === snapshot.mood;
      button.setAttribute('aria-pressed', String(active));
    }

    for (const button of landmarkButtons) {
      const active = button.dataset.landmark === snapshot.activeLandmark;
      button.setAttribute('aria-pressed', String(active));
    }

    tourButton.setAttribute('aria-pressed', String(snapshot.tourActive));
    audioButton.setAttribute('aria-pressed', String(snapshot.audioEnabled));
    audioButton.textContent = snapshot.audioEnabled ? 'Sound on' : 'Sound off';
    photoButton.setAttribute('aria-pressed', String(snapshot.photoMode));
  }

  function dispose(): void {
    root.removeEventListener('click', onClick);
    root.removeEventListener('toggle', onToggle, true);
    restoreButton.removeEventListener('pointerdown', stopPointer);
    restoreButton.removeEventListener('pointerup', stopPointer);
    root.remove();
  }

  root.addEventListener('click', onClick);
  root.addEventListener('toggle', onToggle, true);
  function stopPointer(event: Event) { event.stopPropagation(); }
  restoreButton.addEventListener('pointerdown', stopPointer);
  restoreButton.addEventListener('pointerup', stopPointer);

  return { update, dispose };
}
