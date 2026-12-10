# Solar Roof AI frontend

Install from the repository root with `npm ci` and start the workspace with `npm run dev`. See the [project README](../README.md) for the planning workflow, model assumptions, and optional FastAPI setup.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run the local workspace |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Run planner regression tests |
| `npm run build` | Build into `dist` |
| `npm run preview` | Preview the production build |

Set `VITE_BACKEND_URL` in `.env.local` to enable detection against a different service. Vite embeds this public URL into the build. Restart Vite after changing the setting.
