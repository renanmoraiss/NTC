/** Verifica que o projeto é independente e só utiliza dados e mídias locais. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { isArray, isRecord, readJson } from './catalog-check-input.mts';

const forbidden = [
  {
    label: 'URL de API/asset do WordPress',
    test: /https?:\/\/(?:www\.)?ntc\.eng\.br\/(?:wp-json|wp-content|wp-admin|wp-includes|xmlrpc\.php)(?:\/|\b)/i,
  },
  {
    label: 'endpoint ou script do CMS',
    test: /(?:\/wp-json\/|\/wp-admin\/|\/wp-includes\/|xmlrpc\.php|wp-embed(?:\.min)?\.js)/i,
  },
  {
    label: 'recurso externo WordPress',
    test: /(?:src|href)\s*=\s*[{\s]*['"`]https?:\/\/[^'"`]*?(?:wp-content|wp-includes|wordpress\.org)/i,
  },
  {
    label: 'requisição HTTP ao CMS de origem',
    test: /(?:fetch|axios\.(?:get|post|request)|new\s+WebSocket)\s*\(\s*['"`]https?:\/\/(?:www\.)?ntc\.eng\.br\b/i,
  },
];

function imageFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const pathname = join(directory, item.name);
    return item.isDirectory() ? imageFiles(pathname) : [pathname];
  });
}

export function checkSiteIndependence(root: string) {
  const errors: string[] = [];
  const files: string[] = [];
  function collect(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = join(directory, entry.name);
      if (entry.isDirectory()) collect(filename);
      else if (/\.(?:tsx?|jsx?|css|mjs)$/.test(entry.name)) files.push(filename);
    }
  }
  collect(resolve(root, 'web/src'));
  files.push(resolve(root, 'web/next.config.ts'));

  for (const filename of files) {
    const code = readFileSync(filename, 'utf8');
    const path = relative(root, filename).replaceAll('\\', '/');
    for (const rule of forbidden) {
      if (rule.test.test(code)) errors.push(`${path}: ${rule.label}`);
    }
    if (/https?:\/\/(?:www\.)?ntc\.eng\.br(?:\/|\b)/i.test(code)) {
      errors.push(`${path}: referência direta ao endereço do site substituído`);
    }
  }

  const config = readFileSync(resolve(root, 'web/next.config.ts'), 'utf8');
  const proxy = readFileSync(resolve(root, 'web/src/proxy.ts'), 'utf8');
  if (!/remotePatterns:\s*\[\s*\]/.test(config)) {
    errors.push('Next Image permite origem remota sem aprovação explícita.');
  }
  for (const directive of ["img-src 'self'", "connect-src 'self'"]) {
    if (!proxy.includes(directive)) errors.push(`CSP sem restrição: ${directive}`);
  }

  const rootPackage = readJson(root, 'package.json');
  if (!isRecord(rootPackage) || !isRecord(rootPackage.scripts)) {
    throw new Error('Scripts do pacote inválidos.');
  }
  for (const obsoleteCommand of ['audit:public', 'capture:content']) {
    if (obsoleteCommand in rootPackage.scripts) {
      errors.push(`Atalho de recaptura do CMS ainda disponível: ${obsoleteCommand}`);
    }
  }
  for (const obsolete of [
    'scripts/audit-public.mjs',
    'scripts/audit-public-matrix.mjs',
    'scripts/capture-local-content.mjs',
  ]) {
    if (existsSync(resolve(root, obsolete))) errors.push(`Captura remota proibida: ${obsolete}`);
  }
  for (const oldPath of ['web/src/data/local-content.json', 'web/src/data/asset-lookup.json']) {
    if (existsSync(resolve(root, oldPath))) {
      errors.push(`Arquivo de migração ainda dentro do código de produção: ${oldPath}`);
    }
  }

  const contentLoader = readFileSync(resolve(root, 'web/src/data/local-content.ts'), 'utf8');
  if (!contentLoader.includes("from './site-content.json'")) {
    errors.push('Frontend não está conectado ao conteúdo editorial independente.');
  }
  for (const filename of files) {
    const code = readFileSync(filename, 'utf8');
    const relativeName = relative(root, filename).replaceAll('\\', '/');
    if (/from\s+['"][^'"]*(?:asset-lookup\.json|local-content\.json)['"]/.test(code)) {
      errors.push(`Importação histórica no runtime: ${relativeName}`);
    }
  }
  const siteData = readJson(root, 'web/src/data/site-content.json');
  if (!isRecord(siteData)) throw new Error('Catálogo editorial inválido.');
  if (!isArray(siteData.pages) || siteData.pages.length !== 32) {
    errors.push('Catálogo editorial local está incompleto.');
  }
  const oldContentPattern =
    /(?:ntc\.eng\.br|wp-(?:content|json|admin|includes)|wordpress|related posts|deixe um comentário|cancelar resposta|categories?:)/i;
  if (oldContentPattern.test(JSON.stringify(siteData))) {
    errors.push('Conteúdo publicado contém resíduo da plataforma legada.');
  }
  let imageReferences = 0;
  function walkNodes(nodes: unknown, slug: string): void {
    if (nodes == null) return;
    if (!isArray(nodes)) throw new Error('Nós de conteúdo inválidos: ' + slug);
    for (const node of nodes) {
      if (!isRecord(node)) throw new Error('Nó de conteúdo inválido: ' + slug);
      if (node.type !== 'element') continue;
      const attrs = node.attrs;
      if (attrs != null && !isRecord(attrs)) throw new Error('Atributos inválidos: ' + slug);
      const src = attrs?.src;
      if (src != null && typeof src !== 'string') throw new Error('Imagem inválida: ' + slug);
      if (src) {
        imageReferences += 1;
        if (!/^\/images\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|gif|webp|avif)$/.test(src)) {
          errors.push(`Imagem não local: ${slug}: ${src}`);
        } else if (!existsSync(resolve(root, `web/public${src}`))) {
          errors.push(`Imagem ausente do site: ${slug}: ${src}`);
        }
      }
      walkNodes(node.children, slug);
    }
  }
  if (isArray(siteData.pages)) {
    for (const page of siteData.pages) {
      if (!isRecord(page) || typeof page.slug !== 'string') {
        throw new Error('Registro de página inválido.');
      }
      walkNodes(page.nodes, page.slug);
    }
  }
  if (imageReferences === 0) errors.push('Catálogo editorial sem imagens para conferir.');

  const routes = readJson(root, 'web/tests/fixtures/route-paths.json');
  if (
    !isArray(routes) ||
    routes.length !== 82 ||
    new Set(routes).size !== routes.length ||
    routes.some((path) => typeof path !== 'string' || !/^\/(?!\/)/.test(path))
  ) {
    errors.push('Inventário de rotas não pertence integralmente à aplicação.');
  }
  const assets = readJson(root, 'web/tests/fixtures/asset-manifest.json');
  if (!isArray(assets)) throw new Error('Manifesto de mídia inválido.');
  const manifested = new Set<string>();
  if (
    assets.length < 100 ||
    assets.some(
      (item) =>
        !isRecord(item) ||
        typeof item.filename !== 'string' ||
        !/^web\/public\/images\/[a-zA-Z0-9_./-]+$/.test(item.filename) ||
        Object.hasOwn(item, 'sourceUrl') ||
        !existsSync(resolve(root, item.filename)),
    )
  ) {
    errors.push('Manifesto de mídia possui endereço externo ou arquivo ausente.');
  }
  for (const item of assets) {
    if (isRecord(item) && typeof item.filename === 'string') manifested.add(item.filename);
  }
  const images = imageFiles(resolve(root, 'web/public/images'));
  for (const pathname of images) {
    const relativePath = relative(root, pathname).replaceAll('\\', '/');
    if (!manifested.has(relativePath)) {
      errors.push(`Imagem sem registro de integridade: ${relativePath}`);
    }
  }
  if (manifested.size !== images.length) {
    errors.push('Manifesto de mídia não corresponde a todos os arquivos locais.');
  }

  const pkg = readJson(root, 'web/package.json');
  if (!isRecord(pkg)) throw new Error('Pacote frontend inválido.');
  const dependencies = Object.keys({
    ...(isRecord(pkg.dependencies) ? pkg.dependencies : {}),
    ...(isRecord(pkg.devDependencies) ? pkg.devDependencies : {}),
  });
  if (dependencies.some((name) => /(?:^|\/)(?:wordpress|wp-)/i.test(name))) {
    errors.push('Pacote do WordPress encontrado no frontend.');
  }
  return { files: files.length, errors };
}

export function runSiteIndependence(): void {
  const { files, errors } = checkSiteIndependence(resolve(import.meta.dirname, '..'));
  console.log(
    `Desacoplamento CMS: ${files} arquivos de aplicação inspecionados, ${errors.length} ocorrências proibidas.`,
  );
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
