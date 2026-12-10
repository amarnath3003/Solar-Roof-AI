# Solar Roof design language

The theme adapts the near-black navy, ice-blue light, and centered typography of [Roobinium’s B2B Website Design for QA Testing](https://dribbble.com/shots/27963399-B2B-Website-Design-for-QA-Testing). The start screen uses an original solar horizon, a centered property search, and a small sample project preview.

| Role                           | Treatment                                                    |
| ------------------------------ | ------------------------------------------------------------ |
| App background                 | Midnight navy `#060a15`                                      |
| Inspector and dialogs          | Raised navy `#0d1423` with borders at `#293951`              |
| Text                           | Cool white `#f1f7ff` with muted blue-gray `#aabbcf`          |
| Primary action and active step | Ice blue `#daedfc` with dark ink `#0a1729`                   |
| Roof perimeter                 | Solid ice-blue line `#a6d9ff` and white corner handles       |
| Pending outline                | Dashed pale-blue line while reviewing a trace or a detection |
| Interior lines and obstacles   | Dashed teal for interior lines and warm orange for obstacles |
| Modules                        | Deep blue cells with a pale frame and fine cell grid         |

Use Geist, two-tone step headings, a thin blue rim on raised surfaces, and capsule-shaped actions. The ice-white Projects button defines the primary action style. Blue inset capsules indicate an active step or selected mode. Dark input wells carry a visible focus ring and keep units beside their values.

- **Property** pairs the horizon with a labeled address field, a search button, and a location shortcut.
- **Roof** keeps drawing, editing, layers, and zoom on the map. The inspector shows usable area and an illustrated scan with the same outline, line, and obstacle colors as the map. Apply and Reject stay visible during detection review.
- **Layout** shows a panel model preview with its dimensions, automatic and manual placement, panel count, system size, and fit settings. The preview follows the chosen orientation.
- **Estimate** gives 20-year savings the strongest emphasis. Installation cost and payback sit above editable bills and rates, followed by a two-line cost projection.
- **Projects and export** repeat the horizon in their headers and use icon-led rows. Escape closes the dialog and returns focus to its opening control.

On a phone the map and inspector stack, and the active step's actions stay anchored below the inspector. Map tools stay on the imagery when the map is expanded.

## Solar horizon artwork

The built-in ImageGen tool created `public/solar-horizon.webp` using this prompt.

> Generate an original wide 3:2 cinematic photographic background for a solar rooftop planner, evoking the blue hour before sunrise from the edge of space. The frame is almost black midnight navy (#050817). A single broad gently curved atmospheric horizon extends edge to edge, cresting near the lower third, traced by finely layered electric sky blue and pale icy blue light that softly scatters downward. Give the planet below the arc near black texture with very faint distant cloud bands and an asymmetrical silver-blue bloom just to the right of center. Keep the entire upper 55 percent a steady quiet dark navy negative space intended to carry a white headline and address input, including at the sides, with no bright objects or stars there. Keep the actual lower corners black and the blue alive in the lower middle. Premium restrained optical photography, fine atmospheric falloff and subtle film grain, rich black level, no purple, no orange. No visible sun disk, no people, no roofs, no text, no letters, no logo, no UI, no frame. This should be usable as a full-bleed responsive hero backdrop with a safe center crop.
