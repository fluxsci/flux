<script lang="ts">
  import type { Element } from "./types";
  import { assetData } from "./assets";
  import { assetDisplay } from "./figure/imageDisplay";
  import { project } from "./store";
  import { assetDisplaySize } from "./ops";
  import { lineRender, elementBBox, dashAttr, channelOpacity } from "./geometry";
  import { pathRender } from "./path";
  import { elementPaints } from "./color/gradient";
  import { blockLayout, letterSpacing } from "./text";
  import { segmentAttrs, haloAttrs } from "./export";
  import PlotElement from "./PlotElement.svelte";
  import Model3dElement from "./Model3dElement.svelte";
  import FluximgElement from "./FluximgElement.svelte";

  export let element: Element;
  export let modelPartOpacity: Record<string, number> | undefined = undefined;
  /** An image's objects at a slide step (part id → opacity; 0 = not drawn). */
  export let fluximgPartOpacity: Record<string, number> | undefined = undefined;
  /** WP 4.2: the background this element is drawn on (its figure's / slide's): a text halo without its own colour takes it */
  export let haloBackground: string | undefined = undefined;

  // solid colours, or url(#…) gradients when a colormap is set (color/gradient.ts)
  $: paints = elementPaints(element);
  // Only a cropped image reads `$project` (its asset's display size), and it
  // does so inside its own branch below. A `$:` statement here would subscribe
  // EVERY mounted element to the project store: each edit would then re-run
  // every element's reactive statements (legacy_pre_effect_reset re-reads all
  // their dependencies), which is O(mounted objects) per keystroke.
  // FIG-2: rotate/flip about the element's true bbox centre. Lines/arrows carry
  // width/height 0 (their geometry is x1/y1→x2/y2), so `element.x + width/2` put the pivot on
  // endpoint 1 — a rotated/flipped line swung about its end, wrong on screen AND in export.
  // The model mutates in place. Keep the derived center as scalar values so
  // unchanged elements do not publish fresh reactive objects on every edit.
  let cx = 0, cy = 0;
  $: {
    const box = elementBBox(element);
    cx = box.x + box.w / 2;
    cy = box.y + box.h / 2;
  }
  $: transform = buildTransform(element, cx, cy);

  // Rotation + flip about the element centre, as an SVG transform list. Flip is
  // a scale(±1) sandwiched between translate-to-centre and back.
  function buildTransform(el: Element, ox: number, oy: number): string | undefined {
    const parts: string[] = [];
    if (el.rotation) parts.push(`rotate(${el.rotation} ${ox} ${oy})`);
    const sx = el.flipX ? -1 : 1;
    const sy = el.flipY ? -1 : 1;
    if (sx !== 1 || sy !== 1)
      parts.push(`translate(${ox} ${oy}) scale(${sx} ${sy}) translate(${-ox} ${-oy})`);
    return parts.length ? parts.join(" ") : undefined;
  }
</script>

<g {transform} opacity={element.opacity ?? 1}>
  {#each paints.defs as d (d.id)}
    <linearGradient id={d.id} x1={d.x1} y1={d.y1} x2={d.x2} y2={d.y2} gradientUnits={d.units}>
      {#each d.stops as st, i (i)}<stop offset={st.offset} stop-color={st.color} />{/each}
    </linearGradient>
  {/each}
  {#if element.type === "plot"}
    <PlotElement element={element} />
  {:else if element.type === "model3d"}
    <Model3dElement element={element} partOpacity={modelPartOpacity} />
  {:else if element.type === "fluximg"}
    <FluximgElement element={element} partOpacity={fluximgPartOpacity} />
  {:else if element.type === "video"}
    <!-- Authoring uses the prepared still: selection and direct manipulation
         never start a decoder, playback or audio. The shared player owns that. -->
    {#if $assetData[element.posterAssetId]}
      <image x={element.x} y={element.y} width={element.width} height={element.height}
        preserveAspectRatio="none" href={$assetData[element.posterAssetId]} />
    {:else}
      <rect x={element.x} y={element.y} width={element.width} height={element.height} fill="#202020" stroke="#777" />
      <text x={element.x + element.width / 2} y={element.y + element.height / 2} text-anchor="middle" dominant-baseline="middle"
        fill="#ddd" font-size={Math.max(10, Math.min(18, element.width / 15))}>Video preview unavailable</text>
    {/if}
  {:else if element.type === "image"}
    <!-- What the editor paints is a display TIER (figure/imageTiers.ts): a bounded copy at screen
         resolution, never the original's bytes. `pending` = a large image whose first tier is on its
         way (the placeholder shows; the 27 MB original stays out of the DOM). No entry = a small
         image, Slide mode, or an image that cannot be tiered: its own bytes, as before. -->
    {@const display = $assetDisplay[element.assetId]}
    {@const href = display?.tier?.href ?? (display?.pending ? undefined : $assetData[element.assetId])}
    {@const detail = display?.detail}
    {#if href}
      <!-- Crop rendering for `<image>`-backed rasters (P5): the crop window lives in
           intrinsic content px (assetDisplaySize units), shown via a nested-svg
           viewport — viewBox = the window, the image drawn at full display size
           inside it. Falls back to the uncropped image when the asset is unsized. -->
      {@const imgDisp = element.crop ? assetDisplaySize($project, element.assetId) : null}
      {#if element.crop && imgDisp}
        <svg
          x={element.x}
          y={element.y}
          width={element.width}
          height={element.height}
          viewBox={`${element.crop.x} ${element.crop.y} ${element.crop.width} ${element.crop.height}`}
          preserveAspectRatio="none"
          style="overflow:hidden"
        >
          <image
            x="0"
            y="0"
            width={imgDisp.width}
            height={imgDisp.height}
            preserveAspectRatio="none"
            {href}
          />
          {#if detail && display}
            <!-- The visible part at screen density, over the tier; never in a scene capture. -->
            <image class="image-detail" preserveAspectRatio="none" href={detail.href}
              x={detail.source.x / display.natural.width * imgDisp.width} y={detail.source.y / display.natural.height * imgDisp.height}
              width={detail.source.width / display.natural.width * imgDisp.width} height={detail.source.height / display.natural.height * imgDisp.height} />
          {/if}
        </svg>
      {:else}
        <image
          x={element.x}
          y={element.y}
          width={element.width}
          height={element.height}
          preserveAspectRatio="none"
          {href}
        />
        {#if detail && display}
          <image class="image-detail" preserveAspectRatio="none" href={detail.href}
            x={element.x + detail.source.x / display.natural.width * element.width} y={element.y + detail.source.y / display.natural.height * element.height}
            width={detail.source.width / display.natural.width * element.width} height={detail.source.height / display.natural.height * element.height} />
        {/if}
      {/if}
    {:else if display?.pending}
      <!-- A tier is on its way: draw NOTHING (the figure's picture, kept behind a warming figure, shows
           through) but stay hittable. Never the grey "no bytes" box: that would flash over the picture. -->
      <rect x={element.x} y={element.y} width={element.width} height={element.height} fill="transparent" stroke="none" />
    {:else}
      <rect
        x={element.x}
        y={element.y}
        width={element.width}
        height={element.height}
        fill="#eee"
        stroke="#bbb"
      />
    {/if}
  {:else if element.type === "rect"}
    <rect
      x={element.x}
      y={element.y}
      width={element.width}
      height={element.height}
      rx={element.cornerRadius}
      fill={paints.fill}
      stroke={paints.stroke}
      stroke-width={element.strokeWidth}
      stroke-dasharray={dashAttr(element)}
      fill-opacity={channelOpacity(element.fillOpacity)}
      stroke-opacity={channelOpacity(element.strokeOpacity)}
    />
  {:else if element.type === "ellipse"}
    <ellipse
      cx={element.x + element.width / 2}
      cy={element.y + element.height / 2}
      rx={element.width / 2}
      ry={element.height / 2}
      fill={paints.fill}
      stroke={paints.stroke}
      stroke-width={element.strokeWidth}
      stroke-dasharray={dashAttr(element)}
      fill-opacity={channelOpacity(element.fillOpacity)}
      stroke-opacity={channelOpacity(element.strokeOpacity)}
    />
  {:else if element.type === "line"}
    {@const lr = lineRender(element)}
    <!-- wide invisible hit area for easy selection (full model endpoints) -->
    <line
      x1={element.x + element.x1}
      y1={element.y + element.y1}
      x2={element.x + element.x2}
      y2={element.y + element.y2}
      stroke="transparent"
      stroke-width={Math.max(12, element.strokeWidth + 8)}
    />
    <line
      x1={element.x + lr.x1}
      y1={element.y + lr.y1}
      x2={element.x + lr.x2}
      y2={element.y + lr.y2}
      stroke={paints.stroke}
      stroke-width={lr.sw}
      stroke-linecap={lr.cap}
      stroke-dasharray={dashAttr(element)}
      stroke-opacity={channelOpacity(element.strokeOpacity)}
    />
    {#each lr.polys as tri}
      <polygon
        points={tri.map(([px, py]) => `${element.x + px},${element.y + py}`).join(" ")}
        fill={paints.heads}
        fill-opacity={channelOpacity(element.strokeOpacity)}
      />
    {/each}
    {#each lr.vees as v}
      <polyline
        points={v.map(([px, py]) => `${element.x + px},${element.y + py}`).join(" ")}
        fill="none"
        stroke={paints.heads}
        stroke-opacity={channelOpacity(element.strokeOpacity)}
        stroke-width={lr.sw}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    {/each}
  {:else if element.type === "path"}
    {@const pr = pathRender(element)}
    <!-- wide invisible hit stroke (same trick as lines) so hovering/selecting a
         path doesn't demand pixel-perfect aim; the interior of closed shapes
         hits via the visible path's own fill -->
    <path
      d={element.d}
      transform={`translate(${element.x} ${element.y})`}
      fill="none"
      stroke="transparent"
      stroke-width={Math.max(12, element.strokeWidth + 8)}
      stroke-linecap={element.width === 1 && element.height === 1 && element.cap === "round" ? "round" : undefined}
    />
    <path
      d={pr.d}
      transform={`translate(${element.x} ${element.y})`}
      fill={paints.fill}
      stroke={paints.stroke}
      stroke-width={element.strokeWidth}
      stroke-linejoin="round"
      stroke-linecap={element.cap ?? "round"}
      stroke-dasharray={dashAttr(element)}
      fill-opacity={channelOpacity(element.fillOpacity)}
      stroke-opacity={channelOpacity(element.strokeOpacity)}
    />
    {#each pr.polys as tri}
      <polygon
        points={tri.map(([px, py]) => `${element.x + px},${element.y + py}`).join(" ")}
        fill={paints.heads}
        fill-opacity={channelOpacity(element.strokeOpacity)}
      />
    {/each}
    {#each pr.vees as v}
      <polyline
        points={v.map(([px, py]) => `${element.x + px},${element.y + py}`).join(" ")}
        fill="none"
        stroke={paints.heads}
        stroke-opacity={channelOpacity(element.strokeOpacity)}
        stroke-width={element.strokeWidth}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    {/each}
  {:else if element.type === "text"}
    <!-- text.ts blockLayout is the ONE arrangement source (shared with export.ts
         and so with every headless render): the wrap cache when present else the
         hard lines, anchored by align, dropped by valign, advanced by line height
         plus paragraph spacing, and stretched to textLength where justified. -->
    {@const L = blockLayout(element)}
    <text
      x={L.x}
      y={L.baselineY}
      font-family={element.fontFamily}
      font-size={element.fontSize}
      font-weight={element.fontWeight}
      font-style={element.fontStyle}
      text-decoration={element.underline ? "underline" : undefined}
      letter-spacing={letterSpacing(element) || undefined}
      fill={paints.fill}
      text-anchor={L.anchor}
      {...haloAttrs(element, haloBackground)}
      style="white-space:pre"
    >
      {#each L.lines as ln}
        <tspan
          x={L.x}
          dy={ln.dy}
          textLength={ln.justifyWidth}
          lengthAdjust={ln.justifyWidth != null ? "spacing" : undefined}
          >{#if ln.segments}{#each ln.segments as seg}{@const a = segmentAttrs(element, seg)}<tspan
                dx={seg.dx}
                dy={seg.dy}
                font-size={a["font-size"]}
                font-weight={a["font-weight"]}
                font-style={a["font-style"]}
                text-decoration={a["text-decoration"]}
                fill={a.fill}>{seg.text}</tspan
              >{/each}{:else}{ln.text}{/if}</tspan
        >
      {/each}
    </text>
  {/if}
</g>
