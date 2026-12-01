# Taha El Ghadi — portfolio

A single-page personal site: biology student who builds things for health.

Plain HTML, CSS and JavaScript. No build step, no npm packages. Hosts free on GitHub Pages at **https://tahaelghadi.com/** (custom domain set by the `CNAME` file; keep it). The zoom at the top of the page uses Three.js and GSAP, loaded from a CDN only when the animation runs.

---

## Preview locally

The zoom is loaded as JavaScript modules, and a browser will not load those from a file opened off the disk. Double-clicking `index.html` still shows the page, with the still drawings instead of the animation. To see the animation, serve the folder:

```powershell
node tools/serve.mjs
```

Then open http://localhost:8770/ . Add `--lan` to reach it from a phone on the same Wi-Fi. `python -m http.server 8765 --bind 127.0.0.1` works too.

On your own computer you will see a yellow bar listing unfinished placeholders and empty picture slots. Visitors never see that bar. Add `?live` to the address to hide it; add `?slots` to force it on. Add `?motion=off` or `?motion=on` to force the still drawings or the animation for one visit.

---

## Deploy on GitHub Pages

You need the [GitHub CLI](https://cli.github.com/) (`gh`) logged in as `2talltooha`, or you can do the same steps on github.com.

### 1. Create the repo (once)

The repo **must** be named exactly `2talltooha.github.io` for the site to live at the root URL.

```powershell
cd path\to\portfolio
git add .
git commit -m "Initial portfolio site"
gh repo create 2talltooha.github.io --public --source=. --remote=origin --push
```

If the repo already exists empty on GitHub:

```powershell
git remote add origin https://github.com/2talltooha/2talltooha.github.io.git
git push -u origin main
```

### 2. Turn on Pages

1. Open https://github.com/2talltooha/2talltooha.github.io/settings/pages
2. Under **Source**, choose **Deploy from a branch**
3. Branch: `main`, folder: `/ (root)`
4. Save. The site is usually live within a minute at https://2talltooha.github.io/

### 3. Update later

```powershell
git add .
git commit -m "Describe the change"
git push
```

No build. Push and wait for Pages to refresh.

---

## Edit content

### Projects (easy)

All featured projects and the smaller-tools grid live in **`data/projects.js`**.

1. Open that file.
2. Copy one whole `{ ... }` block inside `featured`.
3. Paste it where you want it (order in the file = order on the page).
4. Change `id` (lowercase letters, numbers, hyphens only). That becomes the deep link: `yoursite/#your-id`
5. Fill in title, hook, role, tags, links, case study.
6. Save and refresh.

Leave a link’s `url` as `""` to hide that button. Unfinished bits can be wrapped so they stay highlighted until you replace them.

Site-wide links at the top of the same file:

| Field | What it does |
| --- | --- |
| `site.resume` | Path to your PDF, e.g. `"assets/Taha-El-Ghadi-Resume.pdf"` |
| `site.devpost` | Your Devpost profile URL |
| `site.photo.src` | About photo, e.g. `"assets/img/about/taha.jpg"` |

### Experience, research, about, hackathons

Those sections are written in **`index.html`**. Search for the section id (`research`, `experience`, `hackathons`, `about`, `contact`) and edit the text. Yellow highlighted notes show what still needs a real answer.

Optional rows that are switched off (Emergency Department volunteer, TreeHacks 2027) sit inside HTML comments labelled `SWITCH`. Delete the two `SWITCH` lines around a row to show it.

### Pictures

| Slot | Size | Where |
| --- | --- | --- |
| Project card / gallery | 1600 × 1000 px (16:10), JPG or WebP under ~300 KB | `assets/img/projects/` then set `image.src` / `gallery` in `data/projects.js` |
| About photo | 800 × 1000 px (4:5), under ~200 KB | `assets/img/about/taha.jpg` then set `site.photo.src` |
| Link preview (Open Graph) | 1200 × 630 px | `assets/img/og-image.png` (regenerate with `node tools/make-icons.mjs`) |

Demo GIFs and short `.mp4` / `.webm` clips work in gallery slots (keep GIFs under ~3 MB).

### Résumé PDF

1. Export a PDF **without your phone number** (the site is public).
2. Save it as `assets/Taha-El-Ghadi-Resume.pdf`.
3. In `data/projects.js`, set `site.resume` to `"assets/Taha-El-Ghadi-Resume.pdf"`.

---

## Folder map

```
.
├── index.html          # page structure + static sections
├── 404.html
├── favicon.ico
├── robots.txt
├── sitemap.xml
├── .nojekyll           # tell GitHub Pages not to run Jekyll
├── css/style.css
├── js/main.js          # renders projects, case studies, the Motion switch
├── js/journey/         # the zoom animation (only downloaded when it runs)
├── data/projects.js    # ← edit this to add projects
├── assets/
│   ├── favicon.svg
│   ├── apple-touch-icon.png
│   ├── fonts/          # Source Serif 4 + IBM Plex Mono (OFL)
│   └── img/
│       ├── og-image.png
│       ├── projects/   # drop project photos here
│       ├── about/      # drop the optional portrait here
│       └── stills/     # still drawings for the zoom, written by tools/make-stills.mjs
└── tools/
    ├── make-trace.mjs  # regenerates the breathing-trace paths
    ├── make-stills.mjs # regenerates the zoom's still drawings
    ├── make-icons.mjs  # regenerates favicon + OG image
    ├── serve.mjs       # local preview server
    ├── shoot.mjs       # headless screenshots, for checking the zoom
    └── og-image.html
```

---

## The zoom

Scrolling the top of the page pushes the camera from a line drawing of a hand into the muscle and nerve, then into one neuron, the nucleus, and a DNA helix. The text, cards and links are ordinary HTML on top of one fixed canvas. Nothing about the projects is drawn into the picture.

- **Motion off.** The animation is on by default. The header has a Motion switch once the animation can run. "Reduce motion", or a phone that cannot keep the frame rate up, gets the still drawings instead, and the 3D libraries are not downloaded. The switch's choice is remembered on this browser (under `portfolio-motion-v2`; choices saved before motion became the default are ignored).
- **Stills.** `node tools/make-stills.mjs` rewrites `assets/img/stills/` from `js/journey/shapes.js`. Run it after changing a drawing. It prints the palm position the CSS needs (`--palm-x` and `--palm-y` in `css/style.css`).
- **Libraries.** Three.js 0.187.0 (`three.module.js` and `three.core.js`) and GSAP 3.15.1 (`gsap.min.js` and `ScrollTrigger.min.js`), pinned in `index.html` and `js/journey/boot.js`. Each file has a sha384 fingerprint, so a file that arrives changed is refused and the still drawings stay. To move to a newer version: change the version in those two places, download the files, recompute `sha384` (base64), and replace the fingerprints. There is no build step.

## Design notes

- Palette: paper `#060A0D`, ink `#E8F1F2`, muted `#93A4A8`, accent `#4FE3D4`.
- Type: Source Serif 4 for text, IBM Plex Mono for labels and tags (self-hosted, SIL Open Font License; licence texts sit in `assets/fonts/`).
- Case studies open in a panel with a shareable hash, e.g. `https://tahaelghadi.com/#stillwave`.
- The hand, the muscle and the breathing trace are illustrative, not to scale and not recorded data. The page says so.

---

## Licence

Site content © Taha El Ghadi. Fonts: SIL Open Font License (see `assets/fonts/`).
