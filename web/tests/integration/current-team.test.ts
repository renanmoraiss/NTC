import { describe, expect, it } from 'vitest';
import { currentTeam, isCurrentTeamMember } from '@/lib/current-team';
import { teamRecords } from '@/lib/records';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '@/lib/team-history';

describe('cadastro institucional da equipe atual', () => {
  it('preserva as nove pessoas autorizadas sem duplicidade', () => {
    expect(currentTeam).toHaveLength(9);
    expect(new Set(currentTeam.map((member) => member.name)).size).toBe(9);
    expect(new Set(currentTeam.map((member) => member.email)).size).toBe(9);
    expect(currentTeam.filter((member) => member.linkedin)).toHaveLength(6);
    expect(currentTeam.every((member) => member.lattes)).toBe(true);
  });

  it('limita os contatos aos endereços informados e a destinos seguros', () => {
    for (const member of currentTeam) {
      expect(member.name.trim()).toBe(member.name);
      expect(member.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      expect(member.email).not.toMatch(/[\r\n]/);
      const lattes = new URL(member.lattes);
      expect(lattes.protocol).toBe('https:');
      expect(lattes.hostname).toBe('lattes.cnpq.br');
      expect(lattes.pathname).toMatch(/^\/\d{16}$/);
      expect(lattes.search).toBe('');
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
    expect(counts).toEqual([9, 3, 10, 3, 1]);
    expect(counts.reduce((total, count) => total + count, 0)).toBe(26);
    expect(formerTeam.find((member) => member.name === 'Gabriel Bissaro Barban')?.group).toBe(
      'mestrado',
    );
    expect(formerTeam.find((member) => member.name === 'Ricardo Mello Di Benedetto')?.group).toBe(
      'pos-doutorado',
    );
    expect(formerTeam.find((member) => member.name === 'Daniel Consoli Silveira')?.group).toBe(
      'outros',
    );
  });

  it('apresenta resumos objetivos, curtos e sustentados por registros biográficos', () => {
    const entries = Object.entries(formerTeamSummaries);
    expect(entries).toHaveLength(9);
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
    expect(formerTeam).toHaveLength(26);
    expect(new Set(formerTeam.map((person) => person.name)).size).toBe(formerTeam.length);
    expect(formerTeam.filter((person) => person.slug)).toHaveLength(13);
    expect(formerTeam.filter((person) => !person.slug)).toHaveLength(13);
    expect(formerTeam.every((person) => !isCurrentTeamMember(person.name))).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Bruno Antonieto')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Loïc R. Le Bourlegat')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Carlos Brito')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Daniel Consoli Silveira')).toBe(true);
    expect(formerTeam.some((person) => person.name === 'Diego Morais Junqueira')).toBe(false);
    expect(isCurrentTeamMember('DIEGO MORAIS JUNQUEIRA')).toBe(true);
    expect(teamRecords).toHaveLength(14);
    for (const person of formerTeam) {
      if (person.slug) expect(teamRecords.some((record) => record.slug === person.slug)).toBe(true);
    }
    expect(teamRecords.some((person) => person.slug === 'diego-morais-junqueira')).toBe(true);
  });
});
