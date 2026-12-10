import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  MapPin,
  Search,
  X,
  LocateFixed,
  Check,
  ChevronRight,
  FolderOpen,
  Plus,
  Trash2,
} from "lucide-react";
import {
  newProject,
  parseCoordinates,
  type Library,
  type Project,
} from "@/lib/project";
import type { NominatimResult } from "@/types";
export function ProjectsButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="projects-button" onClick={onClick} disabled={disabled}>
      <FolderOpen /> Projects
    </button>
  );
}

export function Modal({
  title,
  icon,
  close,
  children,
}: {
  title: string;
  icon: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="studio-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <header className="dialog-heading">
          <span className="dialog-emblem" aria-hidden="true">
            {icon}
          </span>
          <h2 id={titleId}>{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={close}>
            <X />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </section>
    </dialog>
  );
}
export function PropertySearch({ open }: { open: (p: Project) => void }) {
  const [q, set] = useState(""),
    [results, show] = useState<NominatimResult[]>([]),
    [status, say] = useState("");
  const active = useRef<AbortController>();
  const locating = useRef(false);
  useEffect(
    () => () => {
      active.current?.abort();
      locating.current = false;
    },
    [],
  );
  async function search() {
    locating.current = false;
    active.current?.abort();
    show([]);
    const coords = parseCoordinates(q);
    if (coords) {
      open(newProject(q.trim(), coords));
      return;
    }
    if (!q.trim()) return;
    if (/^[+.-]?[0-9.]+\s*,\s*[+.-]?[0-9.]+$/.test(q.trim())) {
      say("Enter latitude from −85 to 85 and longitude from −180 to 180.");
      return;
    }
    const ctl = new AbortController();
    active.current = ctl;
    say("Searching…");
    try {
      const response = await fetch(
        "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=" +
          encodeURIComponent(q.trim()),
        { signal: ctl.signal },
      );
      if (!response.ok) throw Error();
      const items: NominatimResult[] = await response.json();
      if (ctl.signal.aborted) return;
      show(items);
      say(
        items.length
          ? ""
          : "No matches. Add a city or enter latitude, longitude.",
      );
    } catch {
      if (!ctl.signal.aborted)
        say(
          "Address lookup is unavailable. You can still enter latitude, longitude.",
        );
    }
  }
  return (
    <div className="property-search">
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <span className="search-emblem" aria-hidden="true">
          <Search />
        </span>
        <label className="search-entry">
          <span>Find a property</span>
          <input
            aria-label="Address or coordinates"
            placeholder="Address or coordinates"
            value={q}
            onChange={(e) => {
              active.current?.abort();
              locating.current = false;
              set(e.target.value);
              show([]);
              say("");
            }}
          />
        </label>
        <button className="primary" aria-label="Search" disabled={!q.trim()}>
          <span>Search</span>
          <ArrowRight />
        </button>
      </form>
      {status && (
        <p className="search-status" role="status">
          {status}
        </p>
      )}
      <div className="search-results">
        {results.map((r) => (
          <button
            className="list-item"
            key={r.lat + r.lon + r.display_name}
            onClick={() =>
              open(newProject(r.display_name, { lat: +r.lat, lng: +r.lon }))
            }
          >
            <MapPin />
            {r.display_name}
          </button>
        ))}
      </div>
      <button
        className="text-action locate-action"
        onClick={() => {
          active.current?.abort();
          locating.current = true;
          say("Locating…");
          if (!navigator.geolocation) return say("Location is unavailable.");
          navigator.geolocation.getCurrentPosition(
            ({ coords: c }) =>
              locating.current &&
              open(
                newProject("My location", {
                  lat: c.latitude,
                  lng: c.longitude,
                }),
              ),
            () =>
              locating.current &&
              say("Location unavailable. Enter an address instead."),
            { timeout: 10000 },
          );
        }}
      >
        <LocateFixed />
        Use my location
      </button>
      {results.length > 0 && (
        <small>Address search © OpenStreetMap contributors</small>
      )}
    </div>
  );
}
export function Projects({
  library,
  p,
  close,
  select,
  rename,
  create,
  remove,
}: {
  library: Library;
  p?: Project;
  close: () => void;
  select: (p: Project) => void;
  rename?: (name: string) => void;
  create: () => void;
  remove?: () => void;
}) {
  const [name, set] = useState(p?.name ?? ""),
    [confirm, ask] = useState(false);
  return (
    <Modal title="Projects" icon={<FolderOpen />} close={close}>
      <p>Designs are saved in this browser on this device.</p>
      <button className="primary wide" onClick={create}>
        <Plus />
        New project
      </button>
      <div className="project-list">
        {library.projects.map((item) => (
          <button
            key={item.id}
            className="list-item dialog-item"
            onClick={() => select(item)}
          >
            <span className="item-emblem">
              <MapPin />
            </span>
            <span className="item-label">
              <strong>{item.name}</strong>
              {item.demo && <small>Sample project</small>}
              {!item.demo && item.id === p?.id && (
                <small>Current project</small>
              )}
            </span>
            {item.id === p?.id ? <Check /> : <ChevronRight />}
          </button>
        ))}
      </div>
      {p && (
        <div className="project-settings">
          <label className="rename-field">
            Current project name
            <input
              value={name}
              maxLength={80}
              onKeyDown={(e) => {
                if (e.key === "Enter" && name.trim()) rename?.(name.trim());
              }}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <div className="row">
            <button
              className="outline"
              disabled={!name.trim() || name.trim() === p.name}
              onClick={() => rename?.(name.trim())}
            >
              Rename
            </button>
            {!p.demo && remove && (
              <button
                className="danger"
                onClick={() => (confirm ? remove() : ask(true))}
              >
                <Trash2 />
                {confirm ? "Confirm deletion" : "Delete project"}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
export function Field({
  label,
  value,
  min = 0,
  max = 1000000,
  step = "any",
  unit,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number | "any";
  unit: string;
  change: (v: number) => void;
}) {
  const [draft, set] = useState(String(value));
  useEffect(() => set(String(value)), [value]);
  return (
    <label className="field number-field">
      <span className="field-name">{label}</span>
      <span className="field-value">
        <input
          type="number"
          aria-label={label + " (" + unit + ")"}
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={() => {
            const n = Number(draft);
            const next =
              draft.trim() && Number.isFinite(n)
                ? Math.max(min, Math.min(max, n))
                : value;
            set(String(next));
            if (next !== value) change(next);
          }}
        />
        <span className="field-unit" aria-hidden="true">
          {unit}
        </span>
      </span>
    </label>
  );
}
