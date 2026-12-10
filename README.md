<div align="center">
  <img src="./logo.png" alt="Solar Roof AI logo" width="120">
  <h1>Solar Roof AI Planner</h1>
  <p><strong>Map a roof, fit a solar array, and estimate what it could produce and save.</strong></p>
  <p>
    <a href="https://solar-roof-ai-frontend.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-Open_the_Planner-1D5F99?style=for-the-badge&amp;logo=vercel&amp;logoColor=white" alt="Open the live planner on Vercel"></a>
  </p>
  <p>
    <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-18.2-172E49?style=for-the-badge&amp;logo=react" alt="React 18.2"></a>
    <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-6.4-172E49?style=for-the-badge&amp;logo=vite" alt="Vite 6.4"></a>
    <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.6-172E49?style=for-the-badge&amp;logo=typescript" alt="TypeScript 5.6"></a>
    <a href="https://leafletjs.com/"><img src="https://img.shields.io/badge/Mapping-Leaflet-172E49?style=for-the-badge&amp;logo=leaflet" alt="Leaflet mapping"></a>
    <a href="https://fastapi.tiangolo.com/"><img src="https://img.shields.io/badge/Detection-FastAPI-172E49?style=for-the-badge&amp;logo=fastapi" alt="FastAPI roof detection"></a>
  </p>
</div>

---

## 💡 Why this project exists

A roof outline, a panel count, and an electricity bill tell different parts of the same story. Solar Roof AI brings them together in one workspace. Start with an address or the editable sample, compare designs on the map, and export the result when you’re ready.

## 📸 See it in action

<p align="center">
  <strong>Satellite workspace and panel layout</strong><br>
  <img src="./docs/screenshots/planner.jpg" width="900" alt="Dark solar planner showing panels fitted inside a traced rooftop">
</p>

<p align="center">
  <strong>Blueprint view</strong><br>
  <img src="./docs/screenshots/blueprint.jpg" width="900" alt="Blueprint view showing the roof perimeter, setback, and panel grid">
</p>

<p align="center">
  <strong>Production and savings estimate</strong><br>
  <img src="./docs/screenshots/estimate.jpg" width="900" alt="Savings estimate with installation cost, payback, and editable electricity rates">
</p>

---

## ⚡ Core features

| | Feature | What you can do |
| --- | --- | --- |
| 🔍 | **Property search** | Open a street address or coordinates. Switch between satellite, street, and blueprint views. |
| 📐 | **Roof and exclusions** | Trace or box the roof. Edit shapes, draw interior lines, and mark areas to keep clear. |
| 🛰️ | **Roof scan** | Send a selected crop to the detection service. Review the proposed footprint, interior lines, and visible obstacles before applying. |
| ☀️ | **Panel layout** | Place panels automatically or by hand. Change the module, orientation, and setback, and compare relative solar exposure. |
| 💵 | **Estimates** | Review annual production, installation cost, payback, and 20-year savings. Adjust the bill, rates, yield, and incentives. |
| 📤 | **Projects and export** | Save designs in the current browser. Download a PDF estimate, SVG blueprint, or GeoJSON geometry. |

## 🎯 End-to-end workflow

1. **Property** · Search for an address or open the sample.
2. **Roof** · Center the building and trace it on the map or box it for a scan. Review suggested features and apply the roof.
3. **Layout** · Choose a panel model and placement mode. Use the setback and panel count to refine the design.
4. **Estimate** · Adjust your electricity bill and local assumptions, then export the layout and estimate.

## 🏗️ Architecture

- **Frontend** uses React, Vite, and TypeScript. Leaflet and Turf.js handle mapping and geometry. A web worker calculates the automatic layout.
- **Detection** runs through the same-origin FastAPI endpoint on Vercel. The hosted service uses OpenCV. A separately hosted or local backend can load a YOLO segmentation checkpoint and combine adjacent roof faces before refining the footprint.
- **Imagery and search** use Esri World Imagery and OpenStreetMap services. The bundled sample uses illustrative imagery and coordinates. Projects are stored in the current browser and are specific to the site origin.

## 🚀 Getting started

Use Node.js 20 or later.

~~~sh
git clone https://github.com/amarnath3003/Solar-Roof-AI.git
cd Solar-Roof-AI
npm ci
npm run dev
~~~

Open [localhost:5173](http://localhost:5173/) to trace a roof, build a layout, or explore the sample. To scan roofs locally, start the [FastAPI detection service](./backend/README.md) on port 8000.

### 🌐 Deploy to Vercel

Deploy from the repository root. [Vercel configuration](./vercel.json) builds the frontend and serves the detector alongside it. To use a separately deployed detector, set `VITE_BACKEND_URL` as a build environment variable and add the frontend origin to the backend’s `CORS_ORIGINS`.

### ✅ Verify locally

~~~sh
npm run typecheck -w frontend
npm test -w frontend
npm run build
~~~

Run `python -m pytest` from `backend` after installing the [dev requirements](./backend/requirements-dev.txt).

## 📏 Planning assumptions

Roof measurements use plan-view area. Scan quality depends on imagery and zoom, so check the outline and any interior features against the map before applying them. The financial model uses USD and annual energy offset. It excludes export credits, financing, fixed charges, and maintenance. Confirm roof structure, setbacks, and local costs before choosing an installation.

## 🤝 Contributing

Report bugs or discuss improvements in [GitHub Issues](https://github.com/amarnath3003/Solar-Roof-AI/issues). The [design notes](./frontend/DESIGN.md) explain the visual style and map colors.

## 📄 License

[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
