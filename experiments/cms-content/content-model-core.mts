import { validContentSlug, validEditorialSlug, validContentLink } from './editorial-routes.mts';

type Deny = () => false;
type CommonField = { name: string; label?: string; required?: boolean };
type TextField = CommonField & {
  maxLength: number;
  unique?: boolean;
  index?: boolean;
  access?: { create: Deny; update: Deny };
  validate?: (value: unknown) => true | string;
} & ({ type: 'text' } | { type: 'textarea' });
type Relationship = CommonField & {
  type: 'relationship';
  relationTo: string;
  required: boolean;
  index?: boolean;
  access?: { create: Deny; update: Deny };
} & ({ hasMany: true } | { hasMany: false });
type Choice = CommonField & { type: 'select'; options: string[]; defaultValue: string };
type Block = { slug: string; labels: { singular: string; plural: string }; fields: Field[] };
type Field =
  | TextField
  | Relationship
  | Choice
  | (CommonField & ({ type: 'date' } | { type: 'email' }))
  | (CommonField & { type: 'number'; min: number; max: number })
  | (CommonField & { type: 'upload'; relationTo: 'media' })
  | (CommonField & { type: 'array'; minRows: number; maxRows: number; fields: Field[] })
  | (CommonField & { type: 'blocks'; maxRows: number; blocks: Block[] });
export type ContentCollection = {
  slug: string;
  labels: { singular: string; plural: string };
  endpoints: false;
  admin: { useAsTitle: string };
  access: Record<'create' | 'read' | 'update' | 'delete' | 'readVersions', Deny>;
  versions: { drafts: true; maxPerDoc: number };
  fields: Field[];
  upload?: {
    staticDir: string;
    mimeTypes: string[];
    pasteURL: false;
    bulkUpload: false;
    filesRequiredOnCreate: true;
    disableLocalStorage: true;
  };
};

const deny = (): false => false;

function textField(name: string, label: string, required = false, maxLength = 300) {
  return { name, label, type: 'text' as const, required, maxLength };
}

function prose(name: string, label: string, required = false) {
  return { name, label, type: 'textarea' as const, required, maxLength: 16000 };
}

function relationship(
  name: string,
  label: string,
  relationTo: string,
  hasMany = false,
  required = false,
): Relationship {
  return {
    name,
    label,
    type: 'relationship',
    relationTo,
    ...(hasMany ? { hasMany: true as const } : { hasMany: false as const }),
    required,
  };
}

function choice(name: string, label: string, options: string[], defaultValue: string): Choice {
  return { name, label, type: 'select', options, required: true, defaultValue };
}

function link(name: string, label: string): TextField {
  return {
    ...textField(name, label, false, 2048),
    validate: (value: unknown) =>
      value === undefined ||
      value === null ||
      value === '' ||
      validContentLink(value) ||
      'Use caminho local ou HTTPS válido.',
  };
}

function owner(): Relationship {
  return {
    ...relationship('owner', 'Responsável editorial', 'users', false, true),
    index: true,
    access: { create: deny, update: deny },
  };
}

function slug(editorial = false): TextField {
  return {
    ...textField('slug', 'Identificador estável', true, 160),
    unique: true,
    index: true,
    access: { create: deny, update: deny },
    validate: (value: unknown) =>
      (editorial ? validEditorialSlug(value) : validContentSlug(value)) ||
      'Identificador inválido ou reservado.',
  };
}

function runs(): Field {
  return {
    name: 'runs',
    label: 'Trechos',
    type: 'array',
    required: true,
    minRows: 1,
    maxRows: 80,
    fields: [
      prose('text', 'Texto', true),
      choice('format', 'Ênfase', ['plain', 'strong', 'emphasis', 'both'], 'plain'),
      link('href', 'Destino opcional'),
    ],
  };
}

// Apenas semântica de conteúdo. Nenhum HTML, CSS, script ou layout arbitrário.
function body(): Field {
  return {
    name: 'body',
    label: 'Conteúdo',
    type: 'blocks',
    maxRows: 200,
    blocks: [
      {
        slug: 'paragraph',
        labels: { singular: 'Parágrafo', plural: 'Parágrafos' },
        fields: [runs()],
      },
      {
        slug: 'heading',
        labels: { singular: 'Título de seção', plural: 'Títulos de seção' },
        fields: [
          textField('text', 'Título', true),
          choice('level', 'Nível', ['h2', 'h3', 'h4'], 'h2'),
        ],
      },
      {
        slug: 'list',
        labels: { singular: 'Lista', plural: 'Listas' },
        fields: [
          choice('style', 'Tipo', ['unordered', 'ordered'], 'unordered'),
          {
            name: 'items',
            type: 'array',
            required: true,
            minRows: 1,
            maxRows: 100,
            fields: [runs()],
          },
        ],
      },
      {
        slug: 'image',
        labels: { singular: 'Imagem', plural: 'Imagens' },
        fields: [
          { name: 'media', type: 'upload', relationTo: 'media', required: true },
          textField('alt', 'Alternativa no contexto', true, 500),
          textField('caption', 'Legenda', false, 1000),
        ],
      },
    ],
  };
}

function collection(
  name: string,
  singular: string,
  plural: string,
  fields: Field[],
  title = 'title',
): ContentCollection {
  return {
    slug: name,
    labels: { singular, plural },
    endpoints: false,
    admin: { useAsTitle: title },
    access: {
      create: deny,
      read: deny,
      update: deny,
      delete: deny,
      readVersions: deny,
    },
    versions: { drafts: true, maxPerDoc: 10 },
    fields: [owner(), ...fields],
  };
}

function record(name: string, singular: string, plural: string, fields: Field[]): ContentCollection {
  const common = [slug(), textField('title', 'Título', true)];
  return collection(name, singular, plural, [...common, ...fields]);
}

export function createContentCollections(): ContentCollection[] {
  const entries = collection('entries', 'Página ou notícia', 'Páginas e notícias', [
    slug(true),
    textField('title', 'Título', true),
    choice('kind', 'Tipo', ['page', 'post'], 'page'),
    textField('summary', 'Resumo', false, 600),
    { name: 'publicationDate', type: 'date' },
    textField('sourceDate', 'Data original', false, 40),
    textField('sourceModified', 'Alteração original', false, 40),
    relationship('categories', 'Categorias', 'categories', true),
    { name: 'cover', type: 'upload', relationTo: 'media' },
    body(),
  ]);

  const media = collection('media', 'Mídia', 'Mídias', [
    textField('title', 'Título', true),
    textField('alt', 'Texto alternativo', true, 500),
    textField('credit', 'Crédito', false, 500),
    textField('source', 'Referência de origem', false, 1000),
    textField('sourcePath', 'Caminho original no catálogo', false, 500),
    textField('sourceDigest', 'Digest original do manifesto', false, 128),
    choice('rights', 'Direitos de uso', ['unverified', 'authorized', 'restricted'], 'unverified'),
  ]);
  media.upload = {
    staticDir: 'private-model-media',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    pasteURL: false,
    bulkUpload: false,
    filesRequiredOnCreate: true,
    disableLocalStorage: true,
  };

  return [
    entries,
    record('categories', 'Categoria', 'Categorias', []),
    record('laboratories', 'Laboratório', 'Laboratórios', [
      textField('code', 'Sigla', true, 80),
      textField('area', 'Área informada', false, 80),
      prose('description', 'Descrição'),
      prose('installations', 'Instalações'),
      link('registryUrl', 'Cadastro institucional'),
      textField('source', 'Referência documental', false, 1000),
      relationship('services', 'Áreas técnicas', 'services', true),
      relationship('photos', 'Fotografias', 'media', true),
    ]),
    record('equipment', 'Equipamento', 'Equipamentos', [
      relationship('laboratory', 'Laboratório', 'laboratories'),
      choice('kind', 'Tipo', ['equipment', 'resource', 'software'], 'equipment'),
      textField('brand', 'Fabricante'),
      textField('model', 'Modelo'),
      { name: 'year', type: 'number', min: 1800, max: 2100 },
      prose('description', 'Descrição'),
      textField('source', 'Referência documental', false, 1000),
      { name: 'photo', type: 'upload', relationTo: 'media' },
    ]),
    record('people', 'Pessoa', 'Equipe e pesquisadores', [
      textField('position', 'Função ou vínculo'),
      choice('membership', 'Vínculo', ['current', 'former', 'unverified'], 'unverified'),
      prose('biography', 'Biografia'),
      link('profileUrl', 'Perfil institucional'),
      link('lattesUrl', 'Currículo Lattes'),
      link('linkedinUrl', 'LinkedIn'),
      { name: 'publicEmail', type: 'email', label: 'E-mail autorizado para publicação' },
      textField('trainingGroup', 'Grupo de formação registrado'),
      textField('source', 'Referência documental', false, 1000),
      { name: 'portrait', type: 'upload', relationTo: 'media' },
    ]),
    record('publications', 'Publicação', 'Publicações', [
      textField('citation', 'Referência bibliográfica', false, 2000),
      { name: 'year', type: 'number', min: 1800, max: 2100 },
      relationship('people', 'Pessoas do NTC', 'people', true),
      link('publicationUrl', 'Página da publicação'),
      textField('doi', 'DOI'),
    ]),
    record('partners', 'Parceiro', 'Parceiros', [
      prose('description', 'Descrição'),
      link('website', 'Site institucional'),
      { name: 'logo', type: 'upload', relationTo: 'media' },
    ]),
    record('projects', 'Projeto', 'Projetos', [
      prose('description', 'Descrição'),
      relationship('people', 'Equipe', 'people', true),
      relationship('partners', 'Parceiros', 'partners', true),
      relationship('laboratories', 'Laboratórios', 'laboratories', true),
      textField('source', 'Referência documental', false, 1000),
    ]),
    record('services', 'Serviço ou técnica', 'Serviços e técnicas', [
      prose('description', 'Descrição'),
      relationship('page', 'Página editorial', 'entries'),
      body(),
    ]),
    media,
  ];
}
