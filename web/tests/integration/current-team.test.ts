import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { currentTeam, isCurrentTeamMember } from '@/lib/current-team';
import { teamRecords } from '@/lib/records';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '@/lib/team-history';

describe('cadastro institucional da equipe atual', () => {
  it('preserva as doze pessoas da equipe atual sem duplicidade', () => {
    expect(currentTeam).toHaveLength(12);
    expect(new Set(currentTeam.map((member) => member.name)).size).toBe(12);
    const emails = currentTeam.flatMap((member) => (member.email ? [member.email] : []));
    expect(emails).toHaveLength(11);
    expect(new Set(emails).size).toBe(11);
    expect(currentTeam.filter((member) => member.linkedin)).toHaveLength(9);
    expect(currentTeam.filter((member) => member.lattes)).toHaveLength(11);
    expect(
      currentTeam.find((member) => member.slug === 'luis-gustavo-da-palma-fernandes')?.lattes,
    ).toBeUndefined();
  });

  it('mantém as fotos corretas e a ordem institucional solicitada', () => {
    expect(currentTeam.map((member) => member.name)).toEqual([
      'Antonio Carlos Ancelotti Junior',
      'Thiago de Freitas Silvano',
      'Diego Morais Junqueira',
      'Gustavo Henrique Maia dos Santos',
      'Kleber Roberto da Silva Santos',
      'Eduardo Ribeiro Ancelotti',
      'Felipe Eduardo Ribeiro Silva',
      'Renan de Souza Stockler Morais',
      'José Claudio Isaias',
      'Luis Gustavo Da Palma Fernandes',
      'Giovanni Rodrigues Pereira',
      'Rubens Augusto Carvalho Rafanhim',
    ]);
    expect(new Set(currentTeam.map((member) => member.slug)).size).toBe(12);
    expect(
      new Set(currentTeam.flatMap((member) => (member.photo ? [member.photo] : []))).size,
    ).toBe(12);
    expect(currentTeam.filter((member) => member.photo === null)).toHaveLength(0);

    for (const member of currentTeam) {
      expect(member.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(member.photo).not.toBeNull();
      if (!member.photo) continue;
      expect(member.photo).toBe(`/images/team/current/${member.slug}.webp`);
      const asset = new URL(`../../public${member.photo}`, import.meta.url);
      expect(existsSync(asset), member.name).toBe(true);
      const bytes = readFileSync(asset);
      expect(bytes.length, member.name).toBeGreaterThan(1000);
      expect(bytes.toString('ascii', 0, 4), member.name).toBe('RIFF');
      expect(bytes.toString('ascii', 8, 12), member.name).toBe('WEBP');
    }
  });

  it('mantém exatamente os contatos fornecidos para Luis e Giovanni', () => {
    const luis = currentTeam.find((member) => member.slug === 'luis-gustavo-da-palma-fernandes');
    const giovanni = currentTeam.find((member) => member.slug === 'giovanni-rodrigues-pereira');
    expect(luis).toMatchObject({
      name: 'Luis Gustavo Da Palma Fernandes',
      email: 'luis.gdpf337@gmail.com',
      linkedin: 'https://www.linkedin.com/in/luis-gustavo-fernandes-291979380/',
      photo: '/images/team/current/luis-gustavo-da-palma-fernandes.webp',
    });
    expect(luis?.lattes).toBeUndefined();
    expect(giovanni).toMatchObject({
      name: 'Giovanni Rodrigues Pereira',
      email: 'giovanni.proxy@gmail.com',
      linkedin: 'https://www.linkedin.com/in/giovanni-rodrigues-pereira-19511551/',
      lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/4286213522867808',
      photo: '/images/team/current/giovanni-rodrigues-pereira.webp',
    });
  });

  it('inclui Rubens na equipe atual com os perfis fornecidos e sem inventar e-mail', () => {
    const rubens = currentTeam.find((member) => member.slug === 'rubens-augusto-carvalho-rafanhim');
    expect(rubens).toMatchObject({
      name: 'Rubens Augusto Carvalho Rafanhim',
      photo: '/images/team/current/rubens-augusto-carvalho-rafanhim.webp',
      linkedin: 'https://www.linkedin.com/in/rubens-augusto-b742ba101',
      lattes: 'https://busca-cv-lattes.cnpq.br/curriculo/0699437141025896',
    });
    expect(rubens?.email).toBeUndefined();
    expect(isCurrentTeamMember('Rubens Augusto Carvalho Rafanhim')).toBe(true);
    expect(formerTeam.some((member) => member.slug === rubens?.slug)).toBe(false);
    expect(teamRecords.some((member) => member.slug === rubens?.slug)).toBe(true);
  });

  it('mantém foco dos retratos sem bordas vazias', () => {
    for (const member of currentTeam) {
      const { x, y, zoom } = member.portrait;
      const horizontalCoverage = zoom * Math.min(x, 100 - x);
      const verticalCoverage = zoom * Math.min(y, 100 - y);

      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(100);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(100);
      expect(zoom).toBeGreaterThanOrEqual(1);
      expect(horizontalCoverage).toBeGreaterThanOrEqual(50);
      expect(verticalCoverage).toBeGreaterThanOrEqual(50);
    }
  });

  it('limita os contatos aos endereços informados e a destinos seguros', () => {
    for (const member of currentTeam) {
      expect(member.name.trim()).toBe(member.name);
      if (member.email) {
        expect(member.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
        expect(member.email).not.toMatch(/[\r\n]/);
      }
      if (member.lattes) {
        const lattes = new URL(member.lattes);
        expect(lattes.protocol).toBe('https:');
        expect(lattes.hostname).toBe('busca-cv-lattes.cnpq.br');
        expect(lattes.pathname).toMatch(/^\/curriculo\/\d{16}$/);
        expect(lattes.search).toBe('');
      }
      if (!member.linkedin) continue;
      const linkedin = new URL(member.linkedin);
      expect(linkedin.protocol).toBe('https:');
      expect(linkedin.hostname).toBe('www.linkedin.com');
      expect(linkedin.pathname).toMatch(/^\/in\/[A-Za-z0-9-]+\/?$/);
      expect(linkedin.search).toBe('');
    }
  });

  it('preserva os agrupamentos acadêmicos da relação institucional', () => {
    expect(formerTeamGroups.map((group) => group.label)).toEqual([
      'Graduação',
      'Mestrado',
      'Doutorado',
      'Pós-doutorado',
      'Outros integrantes',
    ]);
    const counts = formerTeamGroups.map(
      (group) => formerTeam.filter((member) => member.group === group.id).length,
    );
    expect(counts).toEqual([8, 3, 11, 3, 0]);
    expect(counts.reduce((total, count) => total + count, 0)).toBe(25);
    expect(formerTeam.find((member) => member.name === 'Gabriel Bissaro Barban')?.group).toBe(
      'mestrado',
    );
    expect(formerTeam.find((member) => member.name === 'Ricardo Mello Di Benedetto')?.group).toBe(
      'pos-doutorado',
    );
    expect(formerTeam.find((member) => member.name === 'Daniel Consoli Silveira')?.group).toBe(
      'doutorado',
    );
  });

  it('apresenta resumos objetivos, curtos e sustentados por registros biográficos', () => {
    const entries = Object.entries(formerTeamSummaries);
    expect(entries).toHaveLength(8);
    for (const [slug, summary] of entries) {
      expect(formerTeam.some((person) => person.slug === slug)).toBe(true);
      expect(teamRecords.find((person) => person.slug === slug)?.text).toBeTruthy();
      expect(summary.length).toBeGreaterThan(50);
      expect(summary.length).toBeLessThan(220);
      expect(summary).not.toMatch(
        /(?:o perfil|a apresenta[cç][aã]o|a publica[cç][aã]o|as not[ií]cias|o curr[ií]culo|o arquivo) (?:registra|descreve|apresenta|destaca)/i,
      );
    }
    expect(formerTeamSummaries['diego-morais-junqueira']).toBeUndefined();
    expect(formerTeamSummaries['paloma-de-souza-leite']).toBeUndefined();
  });

  it('unifica todos os integrantes anteriores e preserva páginas individuais', () => {
    expect(formerTeam).toHaveLength(25);
    expect(new Set(formerTeam.map((person) => person.name)).size).toBe(formerTeam.length);
    expect(formerTeam.filter((person) => person.slug)).toHaveLength(12);
    expect(formerTeam.filter((person) => !person.slug)).toHaveLength(13);
    expect(formerTeam.every((person) => !isCurrentTeamMember(person.name))).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Bruno Antonieto')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Loïc R. Le Bourlegat')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Carlos Brito')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Daniel Consoli Silveira')).toBe(true);
    expect(formerTeam.filter((person) => person.group === 'outros')).toHaveLength(0);
    expect(formerTeam.some((person) => person.name === 'Diego Morais Junqueira')).toBe(false);
    expect(isCurrentTeamMember('DIEGO MORAIS JUNQUEIRA')).toBe(true);
    expect(teamRecords).toHaveLength(14);
    for (const person of formerTeam) {
      if (person.slug) expect(teamRecords.some((record) => record.slug === person.slug)).toBe(true);
    }
    expect(teamRecords.some((person) => person.slug === 'diego-morais-junqueira')).toBe(true);
  });
});
