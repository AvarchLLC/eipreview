# Contributing to `/featured` on EIP Review

`https://eipreview.com/featured` showcases platforms, publications, directories, podcasts, events, and ecosystem tools where **EIP Review** is featured or integrated.

Entries are maintained in a single structured JSON file ([`src/data/featured.json`](../src/data/featured.json)) so anyone can submit an addition via a Pull Request.

---

## Quick Start (3 Steps)

1. **Add your logo** (optional, strongly recommended) to `public/featured/<id>.svg` (or `.png`).
2. **Append your entry** to the `"entries"` array in [`src/data/featured.json`](../src/data/featured.json).
3. **Verify & open a Pull Request** to `main` with the title format:
   ```text
   feat(featured): add <Platform Name>
   ```

---

## Entry Format & Schema

All entries are validated against [`src/data/featured.schema.json`](../src/data/featured.schema.json).

```json
{
  "id": "example-platform",
  "name": "Example Platform",
  "url": "https://example.com/eipreview",
  "category": "Directories",
  "description": "One-line summary of the listing, article, or integration.",
  "logo": "/featured/example-platform.svg",
  "featured": false,
  "addedAt": "2026-12-11"
}
```

### Field Reference

| Field | Type | Required | Rules |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Yes | Unique lowercase kebab-case slug (`^[a-z0-9-]+$`), e.g. `eipsinsight` |
| `name` | `string` | Yes | Display name of the platform, publication, or event (`1–80` chars) |
| `url` | `string` | Yes | Canonical `https://` link to the feature, listing, or site |
| `category` | `string` | Yes | Must be one of the allowed categories below |
| `description` | `string` | Yes | Concise one-line description (`10–180` chars) |
| `logo` | `string` | No | Local path `/featured/<id>.svg` (preferred) or `https://` image URL |
| `featured` | `boolean` | No | Set `true` for core ecosystem partners (defaults to `false`) |
| `addedAt` | `string` | No | ISO date (`YYYY-MM-DD`) |

### Allowed Categories

* `Ecosystem Tooling`
* `Publications & Media`
* `Directories`
* `Podcasts & Videos`
* `Events & Conferences`
* `Community`

---

## Logo Guidelines

* **Format:** SVG preferred (`/featured/<id>.svg`); crisp transparent PNG/WebP also accepted.
* **Aspect ratio:** Horizontal wordmarks or square icons work best (rendered inside a centered `112px` card stage with `object-contain`).
* **Theme compatibility:** Avoid dark-only text without a container or light-only white logos without contrast; SVGs using `currentColor` adapt automatically to light and dark mode.

---

## Local Verification

Before opening your PR, run:

```bash
npm run typecheck && npm run build
```

Then preview `/featured` locally with `npm run preview` to confirm your logo and card render cleanly in both light and dark themes.
