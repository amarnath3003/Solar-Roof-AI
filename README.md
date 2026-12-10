# Solar Roof AI

Design a rooftop solar array from aerial imagery or a traced outline. Start by searching for a property or open the editable sample. The sample includes bundled imagery and supports manual selection without a detection backend.

[Open the live planner](https://solar-roof-ai-frontend.vercel.app/)

## Run locally

With Node.js 20 or later:

```sh
npm ci
npm run dev
```

Open http://localhost:5173. Search by street address or coordinates. You can also open the sample or resume a saved project from the start screen.

1. Center the rooftop. Use **Trace roof** or **Box roof** on the map to draw a manual outline. Choose **Select area to scan** in the inspector for AI detection.
2. Review the outline, interior lines, and obstacle footprints. Apply or reject the result. Edit the outline or mark obstacles with the map tools.
3. Choose Automatic or Manual placement in **Layout**, adjust your design, then check the estimate and choose an export format.

Use the map layers menu to switch views or inspect solar exposure. Undo and redo are available in the header and through the usual keyboard shortcuts.

| Step | What you can do |
| --- | --- |
| Roof | Trace one roof section, add exclusions and obstacle pins, edit shapes, or review AI suggestions. |
| Layout | Choose a module size and orientation, set the roof-edge clearance, and pack the layout automatically or place panels yourself. |
| Estimate | Adjust electricity use, local yield, rates, and costs. Review annual production and a 20-year cost comparison. |
| Export | Download a PDF estimate, an SVG blueprint, or a GeoJSON feature collection. |

Street tiles and address search use OpenStreetMap services. Satellite imagery uses Esri World Imagery. The sample's generated aerial image and coordinates are illustrative. Projects are stored locally and are specific to the browser and site origin.

## Roof detection

Start the [FastAPI detection service](backend/README.md) on port 8000, or set `VITE_BACKEND_URL` in `frontend/.env.local` to an existing service. Add the deployed frontend origin to the backend's `CORS_ORIGINS` when the frontend and API run on different hosts. The browser sends only the selected image crop and its map bounds after you confirm detection.

The service combines supported adjacent segmentation masks, refines the footprint against image edges, and proposes roof lines and obstacle footprints. The OpenCV fallback can also propose interior details. Review these proposals before applying them, particularly when two buildings touch or the imagery is blurry.

## Deploy

The Vercel project builds from the repository root using `vercel.json`. It serves the frontend and the FastAPI detection endpoint on the same origin. The hosted detector uses OpenCV. To use a trained checkpoint in production, deploy the full backend separately and set `VITE_BACKEND_URL` to its public URL before building the frontend.

## Model assumptions

Roof area is plan-view area. The layout represents one roof section and uses a configurable edge setback. The exposure overlay compares estimated sunlight across points on that section. It guides panel placement while the financial model uses the entered annual yield and performance ratio. The cost model uses USD, assumes annual energy offset, and excludes export credits, financing, fixed charges, and maintenance. Confirm imagery, setbacks, structure, and local costs before using estimates for an installation.

## Verify

```sh
npm run typecheck -w frontend
npm test -w frontend
npm run build
```

Run `python -m pytest` from `backend` after installing the dev requirements.
