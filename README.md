# Paint as you want

Thick, wet acrylic and a flat bristle brush, in the browser. Plain HTML, CSS and
JavaScript (Canvas 2D), with no libraries and no build step.

**Run it:** open `index.html`, or turn on GitHub Pages (Settings → Pages → Deploy from a
branch → `main`, `/ (root)`).

**Tools:** flat, round and fan brushes, a palette knife, a blender and an eyedropper.
The knife is clean when you pick it up and scrapes wet paint off; pick a colour and it
spreads thick, buttery slabs (`knifeBody` in `SETTINGS` sets how thick). Paint you scrape up
stays on the knife, so your next stroke spreads it until it runs out. Press Knife again to wipe it clean. **Let it dry** fixes the painting so
new paint covers it. On the **mixing palette**, put paints down and stir: the brush takes up
the mix, and colours you have used stay as dabs under it.

**Oil pastels:** the switch on the left changes between oil paints and oil pastels, on the same
picture. The pastel is thick, matt and creamy (`pastelGrain` makes it rougher, `pastelSoftness` softens its light): it skips here and there so the colour underneath shows, and leaves lips of wax at its edges.
Use the tip, the side of the stick for broad strokes, the paper stump to smudge and the knife,
which scrapes and spreads just as it does with the oils, but in thick matt wax (`pastelBody` and `waxBody` in `SETTINGS` set how heavy and how thick it is).

**Tune it:** canvas texture (`canvasTexture`), how colourful mixtures are (`vividMix`), brush width, how long the paint lasts (endless by default), thickness, shine and
pigment mixing are all in `SETTINGS` at the top of `paint.js`.

| Key | Does |
| --- | --- |
| `Esc` | Put the brush down |
| `F` `R` `G` `K` | Flat brush, round brush, fan brush, palette knife |
| `B` | Blender on / back to your last tool |
| `O` | Linseed oil: smooths out brush marks without mixing the colours |
| `P` | Switch between oil paints and oil pastels |
| `T` `S` | Pastel tip, pastel side |
| `N` | Finger: pushes thick wet paint around |
| `I` | Eyedropper |
| `D` | Dark mode on / off (the picture saves on the surface colour you see) |
| `M` | Show or hide the mixing palette |
| `[` / `]` | Smaller / larger brush |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl + Y` | Redo |
| `Ctrl/Cmd + S` | Save as PNG |

## Scratch, paper, tape and zoom

- **Scratch** (`X`, oil pastels): cuts through the top colour to the one below. Going over the line again reaches the paper.
- **Paper**: plain, cream, kraft, blue, grey or black. It can be changed at any time and is saved with the picture.
- **Masking tape** (`A`): drag to lay a strip, paint over it, then press *Peel off tape*.
- **Zoom**: pinch with two fingers, use the magnifier, Ctrl/Cmd + scroll, or `+` `-` `0`. Hold Space and drag to move around. `maxZoom` in `SETTINGS` sets the limit.

## Metal, glitter and sound

- **Metals and glitter**: gold, silver and copper leaf, and gold, rose, ice and violet glitter, in both oil paint and pastel. `metal` and `glitter` in `SETTINGS` set how bright they are.
- **Sounds** (`Q`): made in the browser from noise and tones, with no audio files. `volume` sets the loudness.

**Minimise** (`H`): folds the paint box and the tools into two small tabs. Tap a tab to bring one back.

**Finger** (`N`): drags wet paint or pastel, marbles colours and leaves a groove with raised sides. It adds no paint, and dried paint stays put. `finger` in `SETTINGS` sets how far it drags.

**The oil paint:** flat-brush strokes are smooth and buttery, with a raised lip at the sides and end, and their edges melt into wet paint. In `SETTINGS`, `brushMarks` sets how much the bristles show, `softEdges` how much strokes melt into the wet paint they cross and `thickness` how high the paint stands.
