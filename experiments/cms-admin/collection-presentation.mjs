// Somente apresentação. Não registra coleções nem concede acesso ao painel.
const groups = {
  entries: ['Conteúdo editorial', ['title', 'kind', 'updatedAt']],
  categories: ['Conteúdo editorial', ['title', 'slug', 'updatedAt']],
  laboratories: ['Pesquisa e infraestrutura', ['title', 'code', 'updatedAt']],
  equipment: ['Pesquisa e infraestrutura', ['title', 'kind', 'laboratory']],
  publications: ['Pesquisa e infraestrutura', ['title', 'year', 'updatedAt']],
  projects: ['Pesquisa e infraestrutura', ['title', 'updatedAt']],
  services: ['Pesquisa e infraestrutura', ['title', 'updatedAt']],
  people: ['Institucional', ['title', 'membership', 'position']],
  partners: ['Institucional', ['title', 'updatedAt']],
  media: ['Conteúdo editorial', ['title', 'rights', 'updatedAt']],
  users: ['Administração', ['email', 'role', 'status']],
};

export function withAdminCollectionPresentation(collection) {
  if (!Object.hasOwn(groups, collection.slug)) return collection;

  const [group, defaultColumns] = groups[collection.slug];
  return {
    ...collection,
    admin: {
      ...collection.admin,
      group,
      defaultColumns: [...defaultColumns],
    },
  };
}

// Projeção de metadados, nunca um grant de acesso ou uma URL de operação.
// O chamador deve decidir a visibilidade após autorização transacional.
export function listAdminCollectionPresentation(includeUsers = false) {
  return Object.entries(groups)
    .filter(([slug]) => slug !== 'users' || includeUsers === true)
    .map(([slug, [group, columns]]) => ({ slug, group, columns: [...columns] }));
}
