import { ArrowRight, MapPin, MoveUpRight } from "lucide-react";
import { ProjectsButton, PropertySearch } from "./Controls";
import type { Project } from "@/lib/project";
import "./start.css";

export function Brand() {
  return (
    <span className="brand">
      <img src="/favicon.svg" alt="" />
      <span>
        Solar Roof <strong>AI</strong>
      </span>
    </span>
  );
}

const sampleModules = [
  [228, 332, 8],
  [228, 362, 8],
  [228, 392, 8],
] as const;

export function Start({
  open,
  sample,
  resume,
  projects,
}: {
  open: (p: Project) => void;
  sample: () => void;
  resume?: Project;
  projects: () => void;
}) {
  return (
    <div className="start">
      <header className="topbar">
        <Brand />
        <ProjectsButton onClick={projects} />
      </header>
      <main className="start-main">
        <section className="start-hero" aria-labelledby="start-title">
          <div className="start-atmosphere" aria-hidden="true">
            <img src="/solar-horizon.webp" alt="" decoding="async" />
          </div>
          <div className="start-body">
            <h1 id="start-title">
              Plan solar <span>on your roof</span>
            </h1>
            <p>Find a property, trace its roof, and see how many panels fit.</p>
            <PropertySearch open={open} />
            {resume && (
              <button className="resume" onClick={() => open(resume)}>
                <MapPin />
                <span>
                  <small>Continue your project</small>
                  {resume.name}
                </span>
                <ArrowRight />
              </button>
            )}
          </div>
        </section>
        <figure className="sample-pane">
          <div className="sample-image-wrap">
            <img
              src="/sample.webp"
              width="1254"
              height="1254"
              alt="Illustrative aerial image of a roof with a solar array drawn over it"
            />
            <svg
              viewBox="0 0 800 800"
              className="sample-outline"
              aria-hidden="true"
            >
              <defs>
                <pattern
                  id="sample-cells"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="6" height="6" fill="#112b3e" stroke="none" />
                  <path
                    d="M6 0H0V6"
                    stroke="#8eb0bf"
                    fill="none"
                    opacity=".64"
                    strokeWidth=".8"
                  />
                </pattern>
              </defs>
              <path
                className="sample-roof-edge"
                d="M167 306L600 246L635 461L510 479L504 437L191 479Z"
              />
              <g transform="rotate(-8 402 400)" className="sample-modules">
                {sampleModules.flatMap(([left, top, count]) =>
                  Array.from({ length: count }, (_, i) => (
                    <rect
                      key={`${top}-${i}`}
                      x={left + i * 43}
                      y={top}
                      width={40}
                      height={24}
                      rx={0.8}
                    />
                  )),
                )}
              </g>
            </svg>
          </div>
          <figcaption className="sample-footer">
            <div>
              <strong>Oakwood Residence</strong>
              <small>Illustrative imagery · 24 panels</small>
            </div>
            <button className="outline" onClick={sample}>
              Open sample <MoveUpRight />
            </button>
          </figcaption>
        </figure>
      </main>
    </div>
  );
}
