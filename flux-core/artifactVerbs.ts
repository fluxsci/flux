import { z } from 'zod';
import type { VerbDef } from './registry';
import { text } from './registry';
import { artifactCheck, artifactNew, artifactStandard, formatArtifactCheck, listProjectArtifacts, type ArtifactCheck, type ArtifactListing, type ArtifactNewResult } from './artifactStandard';

// Paper's artifacts for agents: the pages of exploratory analysis a reader goes through in Flux
// with the reading margin beside them. The standard those pages are built to is the Flux Artifact Standard
// (resources/flux-context/ARTIFACTS.md); these verbs start a page, check one, and list a
// project's. Flux never writes into an artifact after it is started: the agent owns the folder.
const NEXT = 'Next: replace the example in index.html, page.js, data.js and notes.js with the analysis (ARTIFACTS.md is the standard), then run artifact-check on the folder.';
const listed = (r: ArtifactListing): string => {
  const where = [`project folder: ${r.projectDir}`, r.linkedDir ? `linked folder: ${r.linkedDir}` : 'linked folder: none (the reader links one in Settings → Paper → Artifacts)'];
  if (!r.artifacts.length) return `No artifacts yet.\n${where.join('\n')}\nStart one with artifact-new <folder> inside either.`;
  return [...where, '', ...r.artifacts.map(a => `${a.standard ? '◆' : '·'} ${a.title}\n    ${a.ref}${a.pages.length > 1 ? `  (+${a.pages.length - 1} more ${a.pages.length === 2 ? 'page' : 'pages'})` : ''}  ·  ${a.modified.slice(0, 16).replace('T', ' ')}${a.standard ? '' : '  ·  not built to the standard'}`)].join('\n');
};

export const ARTIFACT_VERBS: VerbDef[] = [
  {
    name: 'list_artifacts', cli: 'artifacts', aliases: ['list-artifacts'], cliRoot: 'flags', scope: 'project', readOnly: true,
    summary: "List the project's artifacts (analysis pages). They are the HTML pages of exploratory analysis the reader goes through in Paper (Files → Artifacts), in <project>/artifacts and in the folder linked to the project on this machine. Each has its title, its path (a comment on it names this path), when it changed, and whether it is built to the Flux Artifact Standard (◆). Read ARTIFACTS.md before making or changing one.",
    params: {},
    cliArgs: [],
    handler: ctx => listProjectArtifacts(ctx.root),
    render: {
      human: r => ({ out: listed(r as ArtifactListing) }),
      mcp: r => text(listed(r as ArtifactListing)),
    },
  },
  {
    name: 'create_artifact', cli: 'artifact-new', aliases: ['new-artifact'], cliRoot: 'flags', scope: 'file',
    summary: 'Start an artifact from the template of the Flux Artifact Standard. Give a new or empty folder (put it in <project>/artifacts or in the linked folder: see list_artifacts). Writes a small worked example to replace (index.html = layout, page.js = plots and controls, data.js = data, notes.js = every word about the plots) and the kit (flux-artifact.css, flux-artifact.js: never edit these). update: replace only the kit files of an existing page with the ones this Flux ships. plotly: also copy a plotly.min.js in (a path, or true to take one from a neighbouring artifact); without it the example draws plain SVG. Read ARTIFACTS.md first; run check_artifact before handing a page over.',
    params: { dir: z.string(), title: z.string().optional(), update: z.boolean().optional(), force: z.boolean().optional(), plotly: z.union([z.string(), z.boolean()]).optional() },
    pathParams: { dir: 'path' },
    notAPath: {},
    cliArgs: [{ kind: 'pos', at: 0, into: 'dir', required: true }, { kind: 'flag', at: 'title', into: 'title' }, { kind: 'flag', at: 'update', into: 'update', as: 'boolean' },
      { kind: 'flag', at: 'force', into: 'force', as: 'boolean' }, { kind: 'flag', at: 'plotly', into: 'plotly' }],
    handler: (ctx, a) => artifactNew(String(a.dir), {
      title: a.title as string | undefined, update: a.update === true, force: a.force === true,
      plotly: a.plotly === undefined || a.plotly === false ? undefined : a.plotly === true || a.plotly === 'true' ? '' : ctx.cwd && !/^([a-zA-Z]:)?[\\/]/.test(String(a.plotly)) ? `${ctx.cwd}/${a.plotly}` : String(a.plotly),
    }),
    render: {
      human: r => { const v = r as ArtifactNewResult; return { out: v.dir, err: v.updated ? `✓ kit ${v.kit} written to ${v.dir} (${v.wrote.join(', ')})` : `✓ started a page built to the standard (kit ${v.kit}) in ${v.dir}: ${v.wrote.join(', ')}\n${NEXT}` }; },
      mcp: r => { const v = r as ArtifactNewResult; return text(v.updated ? `kit ${v.kit} written to ${v.dir} (${v.wrote.join(', ')})` : `started a page built to the standard (kit ${v.kit}) in ${v.dir}: ${v.wrote.join(', ')}\n${NEXT}`); },
    },
  },
  {
    name: 'check_artifact', cli: 'artifact-check', aliases: ['check-artifact'], cliRoot: 'flags', scope: 'file',
    summary: "Check an artifact against the Flux Artifact Standard. Loads it headlessly, exactly as Flux serves it (its own files, no network), and reports what is wrong: script errors, a page that never finishes loading, cards without an id, a title, a result sentence or a \"what it shows\" note, empty plots, links to cards that do not exist, notes written before the last rebuild. target is the artifact's folder or one of its .html pages. view: an address tail to check a state (\"?state=asleep#c-gain\"). shot: write a PNG of the whole page there to LOOK at what you made (card: only that card; compact: results only). Needs Chrome or Chromium (FLUX_CHROME names one). Run it after every rebuild and fix every problem before telling the reader the page is ready.",
    params: { target: z.string(), view: z.string().optional(), shot: z.string().optional(), card: z.string().optional(), compact: z.boolean().optional(), width: z.number().finite().positive().optional(), timeoutMs: z.number().finite().positive().optional(), json: z.boolean().optional() },
    pathParams: { target: 'path', shot: 'path' },
    cliArgs: [{ kind: 'pos', at: 0, into: 'target', required: true }, { kind: 'flag', at: 'view', into: 'view' }, { kind: 'flag', at: 'shot', into: 'shot' }, { kind: 'flag', at: 'card', into: 'card' },
      { kind: 'flag', at: 'compact', into: 'compact', as: 'boolean' }, { kind: 'flag', at: 'width', into: 'width', as: 'number' }, { kind: 'flag', at: 'timeout', into: 'timeoutMs', as: 'number' }, { kind: 'flag', at: 'json', into: 'json', as: 'boolean' }],
    handler: (_ctx, a) => artifactCheck(String(a.target), { view: a.view as string | undefined, shot: a.shot as string | undefined, card: a.card as string | undefined, compact: a.compact === true, width: a.width as number | undefined, timeoutMs: a.timeoutMs as number | undefined }),
    render: {
      human: (r, a) => { const c = r as ArtifactCheck; return a.json ? { out: JSON.stringify(c, null, 2), exit: c.ok ? 0 : 1 } : { out: formatArtifactCheck(c), exit: c.ok ? 0 : 1 }; },
      mcp: (r, a) => { const c = r as ArtifactCheck; return { content: [{ type: 'text', text: a.json ? JSON.stringify(c, null, 2) : formatArtifactCheck(c) }], isError: !c.ok }; },
    },
  },
  {
    name: 'get_artifact_standard', cli: 'artifact-standard', cliRoot: 'flags', scope: 'machine', readOnly: true,
    summary: 'Print the Flux Artifact Standard (ARTIFACTS.md). It says how an artifact is laid out, what every plot must say about itself (what it shows, what you think it means, how it was computed), the kit\'s classes and calls, and how to answer the reader\'s comments in place. Read it before making or changing an artifact.',
    params: {},
    cliArgs: [],
    handler: () => artifactStandard(),
    render: { human: r => ({ out: String(r) }), mcp: r => text(String(r)) },
  },
];
