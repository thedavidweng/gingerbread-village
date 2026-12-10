# Biscuit Hollow

A procedural alpine patisserie diorama built with Three.js (WebGL2), TypeScript, and Vite.
Textures, geometry, and sound are generated locally in code. There are no external
assets, and the experience works offline.

## Prerequisites

- [mise](https://mise.jdx.dev), which installs the pinned Bun and hk versions from `mise.toml` (`mise install`) and runs the verification gate.
- [Bun](https://bun.sh), used as the package manager, test runner, and script runner.

## Development

```sh
mise install
bun install
bun run dev
```

Open the local address printed by Vite.

## Verification and build

```sh
mise run gate
```

`bun run build` produces a static site in `dist/` that can be hosted on any static
file server. There is no service worker: "offline" means all assets are generated
in the browser, not that the site is cached for offline reloads.

## Explore

Drag to orbit and scroll to zoom. Use the bottom dock to change the lighting mood,
visit a landmark, or shake the snow. Clicking the Clocktower Bakery, the moving
Cinnamon Express train, the Skating Pond, or the Village Square cottages glides the
camera closer and sets off a small celebration. Procedural sound starts muted.

| Key | Action |
| --- | --- |
| `1`–`4` | Cozy Twilight, Golden Morning, Northern Lights, Oven-Fresh Midnight |
| `Space` | Shake Snow |
| `T` | Director Tour |
| `H` | Hide the title and dock for a photo, or restore them |
| `M` | Toggle procedural sound |
| `R` | Return to the overview |

In Photo Mode, the subtle **Show controls** corner button also restores the HUD.

## Architecture

`src/main.ts` wires everything together: renderer, scene modules, state subscription,
keyboard shortcuts, the animation loop, and disposal of owned GPU resources and
listeners on hot-module teardown.

- `src/state/`: pure state container (`villageState.ts`: moods, landmarks, tour,
  photo mode, audio, blizzard energy) and mood definitions (`moodPresets.ts`).
- `src/math/`: pure layout math (`villageLayout.ts`) placing the village while
  preserving the open front-center sightline.
- `src/materials/`: procedural texture and material generation
  (`patisserieMaterials.ts`), shared across scene modules.
- `src/scene/`: Three.js scene modules: diorama base, clocktower bakery, cottages,
  candy props, skating pond, cinnamon express train, snow system, lighting moods,
  plus static-mesh merging helpers.
- `src/interaction/`: camera director (orbit, focus flights, tour), landmark
  raycaster picking, and the procedural Web Audio soundscape.
- `src/ui/`: the DOM HUD dock (`hud.ts`) for moods, landmarks, and toggles.

The [state and layout boundary tests](tests/pureModules.test.ts) check that those modules build without browser globals or renderer dependencies.
