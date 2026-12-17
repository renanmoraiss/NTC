// Projeção de revisão, não um payload pronto para persistência.
type Row = Record<string, unknown>;
type SourceNode =
  | { type?: unknown; text?: unknown; tag?: unknown; attrs?: unknown; children?: unknown }
  | null
  | undefined;
type ElementNode = { type: 'element'; tag?: unknown; attrs: Row; children: SourceNode[] };
type Page = {
  slug?: unknown;
  title?: unknown;
  kind?: unknown;
  date?: unknown;
  modified?: unknown;
  forms?: unknown;
  nodes?: unknown;
};
type LinkStatus = 'compatible' | 'incompatible' | 'https-unverified';
type Format = 'plain' | 'strong' | 'emphasis' | 'both';
type Run = { text: string; format: Format; href?: string };
type Flags = { strong: boolean; emphasis: boolean; href: string | null; anchor: boolean };
type Issue = { code: string; source: string; detail: unknown };
type ImageEvidence = {
  source: string;
  original: unknown;
  inManifest: boolean;
  validAlt: boolean;
  supportedMime: boolean;
};
type BlockData =
  | { blockType: 'paragraph'; runs: Run[] }
  | { blockType: 'heading'; level: 'h2' | 'h3' | 'h4'; text: string }
  | { blockType: 'list'; style: 'unordered' | 'ordered'; items: { runs: Run[] }[] }
  | { blockType: 'image'; alt: string };
type Block = { source: string; data: BlockData; textSources: string[]; mediaRef?: string };

export function classifyLink(value: unknown): LinkStatus {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    /[\s\\]/u.test(value) ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return 'incompatible';
  if (value.startsWith('/')) {
    const local = /^\/(?:[a-zA-Z0-9_-]+\/)*(?:[a-zA-Z0-9_-]+\/?)?(?:#[a-zA-Z0-9_-]+)?$/.test(value);
    return local && !value.startsWith('//') ? 'compatible' : 'incompatible';
  }
  if (!/^https:\/\/[^/]/.test(value)) return 'incompatible';
  if (typeof URL !== 'function') return 'https-unverified';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !!url.hostname
      ? 'compatible'
      : 'incompatible';
  } catch {
    return 'incompatible';
  }
}

export function transformEditorial(page: Page, manifest: readonly { filename: string }[]) {
  const issues: Issue[] = [];
  const blocks: Block[] = [];
  const links: { source: string; original: unknown; status: LinkStatus }[] = [];
  const images: ImageEvidence[] = [];
  const leaves: { source: string; whitespace: boolean }[] = [];
  const mapped = new Set<string>();
  const assets = new Set(manifest.map((item) => item.filename));
  const issue = (code: string, source: string, detail: unknown = null) => issues.push({ code, source, detail });
  const element = (node: SourceNode): node is ElementNode =>
    node?.type === 'element' &&
    Array.isArray(node.children) &&
    node.attrs !== null &&
    typeof node.attrs === 'object' &&
    !Array.isArray(node.attrs);
  const blank = (node: SourceNode): boolean =>
    node?.type === 'text' && typeof node.text === 'string' && !node.text.trim();
  const scan = (node: SourceNode, source: string): void => {
    if (node?.type === 'text' && typeof node.text === 'string') {
      leaves.push({ source, whitespace: !node.text.trim() });
      return;
    }
    if (!element(node)) {
      issue('unsupported-node', source, node?.type ?? null);
      return;
    }
    const attrs = node.attrs;
    if (Object.hasOwn(attrs, 'href')) {
      const status = classifyLink(attrs.href);
      links.push({ source: source + '/attrs/href', original: attrs.href, status });
      if (status !== 'compatible') issue('link-review', source, status);
    }
    if (node.tag === 'img') {
      const src = attrs.src;
      const inManifest =
        typeof src === 'string' && src.startsWith('/images/') && assets.has('web/public' + src);
      const validAlt =
        typeof attrs.alt === 'string' &&
        !!attrs.alt.trim() &&
        attrs.alt.trim().toLowerCase() !== 'null' &&
        attrs.alt.length <= 500;
      const supportedMime = typeof src === 'string' && /\.(?:jpe?g|png|webp)$/i.test(src);
      images.push({ source, original: src ?? null, inManifest, validAlt, supportedMime });
      issue('media-resolution-required', source);
      if (!inManifest) issue('media-not-in-manifest', source);
      if (!validAlt) issue('media-alt-review', source);
      if (!supportedMime) issue('media-format-review', source);
    }
    for (const key of Object.keys(attrs)) {
      const represented =
        (node.tag === 'a' && key === 'href') ||
        (node.tag === 'img' && ['src', 'alt'].includes(key));
      if (!represented) issue('attribute-review', source + '/attrs/' + key, key);
    }
    node.children.forEach((child, index) => scan(child, `${source}/children/${index}`));
  };
  const initial: Flags = { strong: false, emphasis: false, href: null, anchor: false };
  const inlineTags = ['span', 'b', 'strong', 'em', 'i', 'a', 'time'];
  const applyFlags = (node: ElementNode, state: Flags, source: string): Flags | null => {
    const next = { ...state };
    if (node.tag === 'strong' || node.tag === 'b') next.strong = true;
    if (node.tag === 'em' || node.tag === 'i') next.emphasis = true;
    if (node.tag === 'a') {
      if (state.anchor) return null;
      next.anchor = true;
      const href = node.attrs.href;
      next.href = typeof href === 'string' && classifyLink(href) === 'compatible' ? href : null;
    }
    if (node.tag === 'time') issue('time-semantics-review', source);
    return next;
  };
  const inline = (nodes: readonly SourceNode[], parent: string, flags: Flags = initial) => {
    const runs: Run[] = [];
    const paths: string[] = [];
    const read = (node: SourceNode, source: string, state: Flags): boolean => {
      if (node?.type === 'text' && typeof node.text === 'string') {
        if (node.text.length > 16000) return false;
        if (node.text.length) {
          const format: Format =
            state.strong && state.emphasis
              ? 'both'
              : state.strong
                ? 'strong'
                : state.emphasis
                  ? 'emphasis'
                  : 'plain';
          const last = runs.at(-1);
          if (
            last &&
            last.format === format &&
            last.href === (state.href ?? undefined) &&
            last.text.length + node.text.length <= 16000
          )
            last.text += node.text;
          else runs.push({ text: node.text, format, ...(state.href ? { href: state.href } : {}) });
          paths.push(source);
        }
        return true;
      }
      if (!element(node) || typeof node.tag !== 'string' || !inlineTags.includes(node.tag)) return false;
      const next = applyFlags(node, state, source);
      return (
        !!next &&
        node.children.every((child, index) => read(child, `${source}/children/${index}`, next))
      );
    };
    if (!nodes.every((node, index) => read(node, `${parent}/${index}`, flags))) return null;
    if (runs.length > 80 || runs.some((run) => !run.text.trim())) return null;
    return { runs, paths };
  };
  const emit = (
    source: string,
    data: BlockData,
    paths: string[] = [],
    mediaRef: string | null = null,
  ) => {
    for (const path of paths) mapped.add(path);
    blocks.push({ source, data, textSources: paths, ...(mediaRef ? { mediaRef } : {}) });
  };
  const paragraph = (node: ElementNode, source: string, flags: Flags | null = initial) => {
    const value = flags ? inline(node.children, source + '/children', flags) : null;
    if (!value) issue('paragraph-review', source);
    else if (value.runs.length)
      emit(source, { blockType: 'paragraph', runs: value.runs }, value.paths);
    else if (node.children.some((child) => !blank(child))) issue('empty-paragraph-review', source);
  };
  const walk = (node: SourceNode, source: string): void => {
    if (blank(node)) return;
    if (node?.type === 'text' && typeof node.text === 'string') {
      if (node.text.length <= 16000)
        emit(source, { blockType: 'paragraph', runs: [{ text: node.text, format: 'plain' }] }, [
          source,
        ]);
      else issue('text-limit-review', source);
      return;
    }
    if (!element(node)) return;
    if (typeof node.tag === 'string' && ['div', 'section', 'article', 'figure'].includes(node.tag)) {
      if (node.tag === 'figure') issue('figure-layout-review', source);
      node.children.forEach((child, index) => walk(child, `${source}/children/${index}`));
      return;
    }
    if (node.tag === 'p') {
      paragraph(node, source);
      return;
    }
    if (node.tag === 'h2' || node.tag === 'h3' || node.tag === 'h4') {
      const value = inline(node.children, source + '/children');
      const text = value?.runs.map((run) => run.text).join('');
      if (!value || !text || !text.trim() || text.length > 300) issue('heading-review', source);
      else {
        if (value.runs.some((run) => run.format !== 'plain' || run.href))
          issue('heading-inline-review', source);
        emit(source, { blockType: 'heading', level: node.tag, text }, value.paths);
      }
      return;
    }
    if (node.tag === 'ul' || node.tag === 'ol') {
      const items: { runs: Run[] }[] = [];
      const paths: string[] = [];
      let valid = true;
      for (const [index, child] of node.children.entries()) {
        if (blank(child)) continue;
        if (!element(child) || child.tag !== 'li') {
          valid = false;
          break;
        }
        const value = inline(child.children, `${source}/children/${index}/children`);
        if (!value || !value.runs.length) {
          valid = false;
          break;
        }
        items.push({ runs: value.runs });
        paths.push(...value.paths);
      }
      if (!valid || !items.length || items.length > 100) issue('list-review', source);
      else
        emit(
          source,
          { blockType: 'list', style: node.tag === 'ul' ? 'unordered' : 'ordered', items },
          paths,
        );
      return;
    }
    if (node.tag === 'img') {
      const ref = images.find((item) => item.source === source);
      if (
        ref?.inManifest &&
        ref.supportedMime &&
        ref.validAlt &&
        typeof ref.original === 'string' &&
        typeof node.attrs.alt === 'string' &&
        !node.children.some((child) => !blank(child))
      ) {
        emit(source, { blockType: 'image', alt: node.attrs.alt }, [], ref.original);
      } else issue('image-block-review', source);
      return;
    }
    if (typeof node.tag === 'string' && inlineTags.includes(node.tag)) {
      paragraph(node, source, applyFlags(node, initial, source));
      return;
    }
    issue('unsupported-block', source, node.tag);
  };
  if (!Array.isArray(page.nodes)) issue('invalid-nodes', 'nodes');
  else {
    page.nodes.forEach((node, index) => scan(node, `nodes/${index}`));
    page.nodes.forEach((node, index) => walk(node, `nodes/${index}`));
  }
  if (blocks.length > 200) issue('block-limit-review', 'nodes', blocks.length);
  if (!Array.isArray(page.forms) || page.forms.length) issue('forms-review', 'forms');
  if (typeof page.title !== 'string' || !page.title.trim() || page.title.length > 300)
    issue('title-review', 'title');
  const coverage = leaves.map((leaf) => ({
    source: leaf.source,
    status: mapped.has(leaf.source)
      ? 'mapped'
      : leaf.whitespace
        ? 'structural-whitespace'
        : 'deferred',
  }));
  if (coverage.some((leaf) => leaf.status === 'deferred')) issue('deferred-text-review', 'nodes');
  return {
    readyForImport: false as const,
    slug: page.slug,
    title: page.title,
    kind: page.kind,
    sourceDate: page.date,
    sourceModified: page.modified,
    blocks,
    links,
    images,
    coverage,
    issues,
  };
}
