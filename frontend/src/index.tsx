import React from "react";
import ReactDOM from "react-dom/client";
import L from "leaflet";
import App from "./App";

const rootElement = document.getElementById("root")!;
const root = ReactDOM.createRoot(rootElement);

// Leaflet.draw reads the browser global when its legacy bundle evaluates.
Object.assign(window, { L });
void import("leaflet-draw").then(
  () => {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  },
  () => {
    root.render(
      <p role="alert">Unable to load the map tools. Reload to try again.</p>,
    );
  },
);
