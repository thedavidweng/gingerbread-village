# Biscuit Hollow

A procedural alpine patisserie diorama built with Three.js, TypeScript, and Vite.
Textures and geometry are generated locally, with no external assets.

## Development

```sh
bun install
bun run dev
```

Open the local address printed by Vite. Drag to orbit and scroll to zoom.

```sh
bun run typecheck
bun test
bun run build
```

The foundation includes a sculpted snow island, walnut plinth, brass trim,
sugared cobble paths, a shared PBR material palette, and pure state and layout
modules. Village architecture, lighting moods, and interactions are added separately.
