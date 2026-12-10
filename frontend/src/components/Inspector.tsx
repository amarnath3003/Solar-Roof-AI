import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  Minus,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Zap,
} from "lucide-react";
import { useId, type CSSProperties, type ReactNode } from "react";
import { Field } from "./Controls";
import type { Tool } from "@/hooks/useLeafletDraw";
import type { SolarFinancialResults } from "@/hooks/useSolarFinancials";
import { PANEL_TYPES } from "@/lib/panelLayout";
import { defaults, money, number, type Project } from "@/lib/project";
import type { PanelTypeId, RoofAreaSummary } from "@/types";

export type Tab = "Roof" | "Panels" | "Financials";
type Props = {
  p: Project;
  change: (patch: Partial<Project>) => void;
  tab: Tab;
  go: (t: Tab) => void;
  area: RoofAreaSummary | null;
  capacity?: number;
  f: SolarFinancialResults;
  tool: Tool;
  draw: (t: Tool) => void;
  manual: () => void;
  detect: ReactNode;
  reviewActions?: ReactNode;
  exportPlan: () => void;
  busy: boolean;
  locked: boolean;
  selecting: boolean;
};

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Projection({ f }: { f: SolarFinancialResults }) {
  const gradientId = useId();
  const max = Math.max(
    1,
    f.costWithoutSolarTwentyYear,
    f.costWithSolarTwentyYear,
  );
  const points = (solar: boolean) =>
    [
      solar ? f.netInstallationCost : 0,
      ...f.financialProjection.map((y) =>
        solar ? y.costWithSolar : y.costWithoutSolar,
      ),
    ]
      .map((value, i) => i * 14 + "," + (102 - (96 * value) / max))
      .join(" ");
  const solarPoints = points(true);
  return (
    <section className="projection">
      <h3>20-year cost comparison</h3>
      <div className="chart-axis">
        <small>{money(max)}</small>
      </div>
      <svg
        viewBox="0 0 280 108"
        role="img"
        aria-label={`Year 20 costs ${money(f.costWithSolarTwentyYear)} with solar and ${money(f.costWithoutSolarTwentyYear)} without solar`}
      >
        <defs>
          <linearGradient id={gradientId} x2="0" y2="100%">
            <stop stopColor="#6dbfff" stopOpacity=".38" />
            <stop offset="1" stopColor="#6dbfff" stopOpacity=".025" />
          </linearGradient>
        </defs>
        {[6, 30, 54, 78, 102].map((y) => (
          <path key={y} d={`M0 ${y}h280`} stroke="var(--line)" />
        ))}
        <polygon
          points={solarPoints + " 280,102 0,102"}
          fill={"url(#" + gradientId + ")"}
        />
        <polyline
          points={points(false)}
          fill="none"
          stroke="var(--muted)"
          strokeWidth="1.6"
          strokeDasharray="4 4"
        />
        <polyline
          points={solarPoints}
          fill="none"
          stroke="var(--ice-bright)"
          strokeWidth="2.45"
        />
      </svg>
      <div className="row">
        <small>Today</small>
        <small>Year 10</small>
        <small>Year 20</small>
      </div>
      <div className="chart-legend">
        <Stat label="With solar" value={money(f.costWithSolarTwentyYear)} />
        <Stat
          label="Without solar"
          value={money(f.costWithoutSolarTwentyYear)}
        />
      </div>
    </section>
  );
}

export function Inspector({
  p,
  change,
  tab,
  go,
  area,
  capacity,
  f,
  tool,
  draw,
  manual,
  detect,
  reviewActions,
  exportPlan,
  busy,
  locked,
  selecting,
}: Props) {
  const count = f.activePanelCount;
  const cap = capacity ?? 0;
  const model = PANEL_TYPES[p.model];
  const update = (key: keyof Project["inputs"], value: number) =>
    change({ inputs: { ...p.inputs, [key]: value } });
  const setback = (value: number) =>
    change({
      setback: Math.round(Math.max(0, Math.min(5, value)) * 100) / 100,
    });
  const sqMeters = (sqFt: number) => number(sqFt / 10.76391, 1) + " m²";
  const interaction = tool === "place" || tool === "erase";
  return (
    <aside className="inspector" aria-label="Current step">
      <div className="inspector-content" key={tab}>
        {tab === "Roof" && (
          <>
            <h1 tabIndex={-1}>
              {selecting ? (
                <>
                  Confirm the <em>roof</em>
                </>
              ) : area ? (
                <>
                  Roof <em>outline</em>
                </>
              ) : (
                <>
                  Select the <em>roof</em>
                </>
              )}
            </h1>
            {!selecting && tool !== "box" && (
              <p className="intro">
                {area
                  ? "Check the outline against the imagery before placing panels."
                  : "Scan the imagery or use the drawing tools on the map."}
              </p>
            )}
            {!locked && area && (
              <div className="area-line">
                <span className="status-mark">
                  <Check />
                </span>
                <span>
                  <strong>Roof applied</strong>
                  <small>Usable area</small>
                </span>
                <output>{sqMeters(area.netSqFt)}</output>
              </div>
            )}
            {detect}
          </>
        )}
        {tab === "Panels" && (
          <>
            <h1 tabIndex={-1}>
              Fit your <em>panels</em>
            </h1>
            <div className="panel-spec">
              <span
                className={"module-swatch" + (p.landscape ? " landscape" : "")}
                aria-hidden="true"
              >
                <span />
              </span>
              <div className="model-settings">
                <label htmlFor="panel-model">Panel model</label>
                <div className="select-shell">
                  <select
                    id="panel-model"
                    aria-label="Panel model"
                    value={p.model}
                    onChange={(e) =>
                      change({ model: e.target.value as PanelTypeId })
                    }
                  >
                    <option value="standard-residential">
                      400 W residential
                    </option>
                    <option value="large-commercial">450 W commercial</option>
                  </select>
                  <ChevronDown aria-hidden="true" />
                </div>
                <small>
                  {model.heightM} × {model.widthM} m per panel
                </small>
              </div>
            </div>
            <div className="placement-control">
              <span>Placement</span>
              <div className="segment" aria-label="Placement mode">
                <button
                  aria-pressed={!p.manual}
                  onClick={() => {
                    draw("pan");
                    change({ manual: null });
                  }}
                >
                  Automatic
                </button>
                <button
                  aria-pressed={!!p.manual}
                  disabled={busy}
                  onClick={manual}
                >
                  Manual
                </button>
              </div>
            </div>
            {busy ? (
              <p role="status" className="inline-status">
                Calculating what fits on this roof…
              </p>
            ) : !p.manual ? (
              <div className="panel-count">
                <div className="row">
                  <label htmlFor="panel-count">Panel count</label>
                  <div className="stepper">
                    <button
                      aria-label="Remove one panel"
                      disabled={count === 0}
                      onClick={() => change({ target: count - 1 })}
                    >
                      <Minus />
                    </button>
                    <output htmlFor="panel-count">{count}</output>
                    <button
                      aria-label="Add one panel"
                      disabled={count >= cap}
                      onClick={() => change({ target: count + 1 })}
                    >
                      <Plus />
                    </button>
                  </div>
                </div>
                <input
                  id="panel-count"
                  type="range"
                  min="0"
                  max={cap || 1}
                  value={count}
                  disabled={!cap}
                  style={
                    {
                      "--fill": `${(100 * count) / (cap || 1)}%`,
                    } as CSSProperties
                  }
                  onChange={(e) => change({ target: +e.target.value })}
                />
                <div className="row">
                  <small>0 panels</small>
                  <small>{cap} fit with these settings</small>
                </div>
                {cap > 0 && (
                  <div className="layout-shortcuts">
                    <button
                      className="text-action"
                      disabled={p.target === null}
                      onClick={() => change({ target: null })}
                    >
                      Suggested ({f.recommendedPanelCount})
                    </button>
                    <button
                      className="text-action"
                      disabled={count === cap}
                      onClick={() => change({ target: cap })}
                    >
                      Fill roof ({cap})
                    </button>
                  </div>
                )}
                {!cap && (
                  <p role="status">
                    No panels fit with these settings. Try a smaller setback,
                    rotate the panels, or refine the roof.
                  </p>
                )}
              </div>
            ) : (
              <div className="panel-count">
                <div className="row">
                  <h3>Manual layout</h3>
                  <strong>{count} placed</strong>
                </div>
                {!interaction && (
                  <p>Choose Place panel or Remove panel on the map.</p>
                )}
                {interaction && (
                  <p>
                    {tool === "erase"
                      ? "Select a panel on the map to remove it."
                      : "Select a clear spot inside the roof to place a panel."}
                  </p>
                )}
                {p.manual.length > count && (
                  <p role="status">
                    {p.manual.length - count} placements are outside the usable
                    area and excluded from the estimate.
                  </p>
                )}
                {p.manual.length > 0 && (
                  <button
                    className="text-action"
                    onClick={() => {
                      if (interaction) draw("pan");
                      change({ manual: [] });
                    }}
                  >
                    Clear panels
                  </button>
                )}
              </div>
            )}
            <div className="capacity-stats" aria-label="Layout results">
              <div>
                <span>
                  <Zap /> System size
                </span>
                <strong>
                  {busy ? "—" : number(f.installationSizeKw, 2)}{" "}
                  <small>kW</small>
                </strong>
              </div>
              <div>
                <span>
                  <Sun /> Annual production
                </span>
                <strong>
                  {busy ? "—" : number(f.yearlyEnergyKwh)} <small>kWh</small>
                </strong>
              </div>
            </div>
            <section className="panel-geometry">
              <h3>
                <SlidersHorizontal /> Fit settings
              </h3>
              <div className="field">
                <span>
                  {p.manual ? "New panel orientation" : "Orientation"}
                </span>
                <div className="stepper">
                  <button
                    title="Portrait"
                    aria-label="Portrait"
                    aria-pressed={!p.landscape}
                    onClick={() => change({ landscape: false })}
                  >
                    <RectangleVertical />
                  </button>
                  <button
                    title="Landscape"
                    aria-label="Landscape"
                    aria-pressed={p.landscape}
                    onClick={() => change({ landscape: true })}
                  >
                    <RectangleHorizontal />
                  </button>
                </div>
              </div>
              <div className="field">
                <span>Roof edge setback</span>
                <div className="stepper">
                  <button
                    aria-label="Decrease setback"
                    disabled={p.setback <= 0}
                    onClick={() => setback(p.setback - 0.1)}
                  >
                    <Minus />
                  </button>
                  <output>{number(p.setback, 2)} m</output>
                  <button
                    aria-label="Increase setback"
                    disabled={p.setback >= 5}
                    onClick={() => setback(p.setback + 0.1)}
                  >
                    <Plus />
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
        {tab === "Financials" && (
          <>
            <h1 tabIndex={-1}>
              Review your <em>estimate</em>
            </h1>
            <div className="estimate-top">
              <span>20-year net savings</span>
              <strong>{busy ? "—" : money(f.totalTwentyYearSavings)}</strong>
              <small>
                {count} panels · {number(f.energyCoveredDisplayPercent)}% of
                annual usage offset
              </small>
            </div>
            <div className="estimate-metrics">
              <Stat
                label="Net installation cost"
                value={busy ? "—" : money(f.netInstallationCost)}
              />
              <Stat
                label="Estimated payback"
                value={
                  busy || count === 0
                    ? "—"
                    : f.breakEvenYear
                      ? `${f.breakEvenYear} years`
                      : "Beyond 20 years"
                }
              />
            </div>
            {!busy && count === 0 && (
              <p role="status">
                This roof has no placed panels. Go back to the layout to
                calculate solar savings.
              </p>
            )}
            <section className="assumptions">
              <div className="row">
                <h3>
                  <SlidersHorizontal /> Bill and rates
                </h3>
                <button
                  className="icon-button"
                  aria-label="Reset estimate assumptions"
                  title="Reset estimate assumptions"
                  onClick={() => change({ inputs: { ...defaults } })}
                >
                  <RotateCcw />
                </button>
              </div>
              <p>Edits apply when you leave a field or press Enter.</p>
              <div className="rate-fields">
                <Field
                  label="Monthly bill"
                  unit="USD"
                  value={p.inputs.monthlyBill}
                  change={(v) => update("monthlyBill", v)}
                />
                <Field
                  label="Electricity rate"
                  min={0.01}
                  unit="$/kWh"
                  value={p.inputs.energyCostPerKwh}
                  change={(v) => update("energyCostPerKwh", v)}
                />
                <Field
                  label="Installed price"
                  unit="$/W"
                  value={p.inputs.costPerWatt}
                  change={(v) => update("costPerWatt", v)}
                />
              </div>
              <details className="disclosure">
                <summary>
                  Incentives and production assumptions <ChevronDown />
                </summary>
                <Field
                  label="Incentives"
                  unit="USD"
                  value={p.inputs.solarIncentiveAmount}
                  change={(v) => update("solarIncentiveAmount", v)}
                />
                <Field
                  label="Annual yield before losses"
                  unit="kWh/kW"
                  min={1}
                  max={8760}
                  value={p.inputs.annualYield ?? defaults.annualYield!}
                  change={(v) => update("annualYield", v)}
                />
                <Field
                  label="Performance ratio"
                  unit="%"
                  min={60}
                  max={95}
                  value={Math.round(
                    (p.inputs.performanceRatio ?? defaults.performanceRatio!) *
                      100,
                  )}
                  change={(v) => update("performanceRatio", v / 100)}
                />
                <p>
                  Rates rise 3% a year and panel output falls 0.5% a year in
                  this model. The estimate excludes export income, financing and
                  maintenance.
                </p>
              </details>
            </section>
            {!busy && count > 0 && <Projection f={f} />}
          </>
        )}
      </div>
      {reviewActions && (
        <footer className="step-actions scan-footer">{reviewActions}</footer>
      )}
      {!reviewActions && area && !locked && !interaction && (
        <footer className="step-actions">
          {tab !== "Roof" && (
            <button
              className="outline"
              onClick={() => go(tab === "Panels" ? "Roof" : "Panels")}
            >
              <ArrowLeft /> Back
            </button>
          )}
          <button
            className="primary"
            disabled={tab !== "Roof" && busy}
            onClick={() =>
              tab === "Financials"
                ? exportPlan()
                : go(tab === "Roof" ? "Panels" : "Financials")
            }
          >
            {tab === "Roof"
              ? "Continue to layout"
              : tab === "Panels"
                ? "Review estimate"
                : "Export design"}
            {tab === "Financials" ? <Download /> : <ArrowRight />}
          </button>
        </footer>
      )}
    </aside>
  );
}
