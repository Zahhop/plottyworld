# PlottyWorld

PlottyWorld is an MVP for a marketplace where users can claim sections of a
rotating 3D Earth and eventually customize the land they own.

## Tech Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- Three.js

## Getting Started

Install dependencies:

```bash
npm install
```

Create a local environment file when public client-side config is needed:

```bash
cp .env.example .env.local
```

Run the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Project Shape

- `src/app/page.tsx` contains the MVP homepage composition.
- `src/components/PlanetGlobe.tsx` owns the browser-only Three.js scene.
- Landmasses use Natural Earth coastline data from `world-atlas`, rendered as a
  minimalist land/ocean mask without labels, borders, roads, or map services.
- Land grids are generated as separate line-buffer LOD layers so ownership
  metadata can later be attached without coupling it to the visual shell.

Future integrations for Supabase, Stripe, and land ownership should live behind
dedicated modules instead of being coupled directly to the homepage UI.
