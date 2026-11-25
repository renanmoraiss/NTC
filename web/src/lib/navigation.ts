import { laboratoryHref, laboratoryTitle, physicalLaboratories } from './report-infrastructure';

export type NavigationDestination = Readonly<{
  label: string;
  href: string;
}>;

export type NavigationGroup = Readonly<{
  id: string;
  label: string;
  sections: readonly Readonly<{
    label?: string;
    items: readonly NavigationDestination[];
  }>[];
}>;

// Navegação institucional com rotas internas da aplicação.
export const navigationGroups: readonly NavigationGroup[] = [
  {
    id: 'about',
    label: 'Sobre o NTC',
    sections: [
      {
        items: [
          { label: 'Quem Somos', href: '/quem-somos/' },
          { label: 'Equipamentos', href: '/equipamentos/' },
        ],
      },
      {
        label: 'Laboratórios',
        items: physicalLaboratories.map((lab) => ({
          label: laboratoryTitle(lab),
          href: laboratoryHref(lab),
        })),
      },
      {
        label: 'Áreas técnicas',
        items: [
          { label: 'Análise Térmica', href: '/analise-termica/' },
          {
            label: 'Processamento e Fabricação',
            href: '/processamento-e-fabricacao/',
          },
          { label: 'Ensaios Mecânicos', href: '/ensaios-mecanicos/' },
          {
            label: 'Ensaios Não Destrutivos',
            href: '/ensaios-nao-destrutivos/',
          },
        ],
      },
    ],
  },
  {
    id: 'news',
    label: 'Notícias',
    sections: [
      {
        items: [
          { label: 'Últimas Notícias', href: '/ultimas-noticias/' },
          { label: 'Eventos', href: '/eventos/' },
        ],
      },
    ],
  },
  {
    id: 'services',
    label: 'Serviços',
    sections: [
      {
        items: [
          {
            label: 'Caracterização de Materiais',
            href: '/caracterizacao-de-materiais/',
          },
          { label: 'Cursos', href: '/cursos/' },
          { label: 'P&D', href: '/projeto-de-p-e-d/' },
          { label: 'Como Solicitar Serviços', href: '/como-solicitar-servicos/' },
          { label: 'Gestão da Qualidade', href: '/gestao-da-qualidade/' },
        ],
      },
    ],
  },
];

export const navigationLinks: readonly NavigationDestination[] = [
  { label: 'Publicações', href: '/publicacoes/' },
  { label: 'Projetos', href: '/projetos/' },
  { label: 'Parceiros', href: '/parceiros/' },
];

export const navigationDestinations: readonly NavigationDestination[] = [
  { label: 'Home', href: '/' },
  ...navigationGroups.flatMap((group) => group.sections.flatMap((section) => section.items)),
  ...navigationLinks,
  { label: 'Contato', href: '/contato/' },
];
