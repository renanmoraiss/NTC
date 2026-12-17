import type {
  ArrayField,
  BlocksField,
  CollectionConfig,
  CollectionSlug,
  Field,
  SelectField,
  SingleRelationshipField,
  TextareaField,
  TextField,
} from 'payload';
import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { validContentSlug, validEditorialSlug, validContentLink } from './editorial-routes.mts';
export {
  validContentSlug,
  validEditorialSlug,
  editorialPath,
  validContentLink,
} from './editorial-routes.mts';

const deny = (): false => false;

function textField(name: string, label: string, required = false, maxLength = 300): TextField {
  return { name, label, type: 'text', required, maxLength };
}

function prose(name: string, label: string, required = false): TextareaField {
  return { name, label, type: 'textarea', required, maxLength: 16000 };
}

function relationship(
  name: string,
  label: string,
  relationTo: CollectionSlug,
  hasMany = false,
  required = false,
): SingleRelationshipField {
  return { name, label, type: 'relationship', relationTo, hasMany, required };
}

function choice(name: string, label: string, options: string[], defaultValue: string): SelectField {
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

function owner(): SingleRelationshipField {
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

function runs(): ArrayField {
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
function body(): BlocksField {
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

function collection<Slug extends CollectionSlug>(
  name: Slug,
  singular: string,
  plural: string,
  fields: Field[],
  title = 'title',
): CollectionConfig<Slug> {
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

function record<Slug extends CollectionSlug>(
  name: Slug,
  singular: string,
  plural: string,
  fields: Field[],
): CollectionConfig<Slug> {
  const common = [slug(), textField('title', 'Título', true)];
  return collection(name, singular, plural, [...common, ...fields]);
}

export function createContentCollections() {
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

// Modelo fechado até a integração de operações reais com MFA/RBAC.
export function createContentBoundary() {
  const boundary = createNativeMfaBoundary();
  const collections: [
    (typeof boundary.collections)[0],
    ...ReturnType<typeof createContentCollections>,
  ] = [...boundary.collections, ...createContentCollections()];
  return { ...boundary, collections };
}
