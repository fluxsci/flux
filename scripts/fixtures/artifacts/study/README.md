# Stimulus responses (example)

An exploratory-analysis page built to the **Flux Artifact Standard**: open it in Flux (Paper → Files →
Artifacts) and every plot can be read, commented on and judged beside the page. It also opens in
any browser, offline.

| File | What it is | Who writes it |
| --- | --- | --- |
| `index.html` | The layout: sections, and one card per plot. | you |
| `notes.js` | Every word about the plots: title, one-sentence result, what it shows, what you think it means, how it was computed, the numbers. | your build |
| `data.js` | The data the plots draw. | your build |
| `page.js` | Draws the plots; declares the controls and what a unit is. | you |
| `flux-artifact.css`, `flux-artifact.js` | The Flux Artifact kit. Do not edit: `flux artifact-new --update .` replaces them. | Flux |

## Rebuild

Write the command that regenerates `data.js` and `notes.js` here, so the next agent can run it.

## Check

```bash
flux artifact-check .
```

It loads the page headlessly and reports script errors, cards without an id, a result or notes,
empty plots, and notes written before the last rebuild. Fix every problem before handing over.

The standard, in full: `flux artifact-standard`.
