# Biscuit Hollow

- Keep state and layout modules pure, with no DOM or Three.js imports.
- Generate textures, geometry, and audio locally. The experience must work offline.
- Use a single root `AGENTS.md`. Do not add other agent configuration files.
- Preserve the open front-center sightline when placing scenery.
- Dispose owned GPU resources and remove listeners when tearing down a scene.
- Before committing, run `bun run typecheck`, `bun test`, and `bun run build`.
- Check rendering changes in a real WebGL2 browser, not only unit tests.
