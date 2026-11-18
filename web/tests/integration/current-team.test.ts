import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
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
    ]);
    expect(new Set(currentTeam.map((member) => member.slug)).size).toBe(9);
    expect(new Set(currentTeam.map((member) => member.photo)).size).toBe(9);

    for (const member of currentTeam) {
      expect(member.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(member.photo).toBe(`/images/team/current/${member.slug}.webp`);
      const asset = new URL(`../../public${member.photo}`, import.meta.url);
      expect(existsSync(asset), member.name).toBe(true);
      const bytes = readFileSync(asset);
      expect(bytes.length, member.name).toBeGreaterThan(1000);
      expect(bytes.toString('ascii', 0, 4), member.name).toBe('RIFF');
      expect(bytes.toString('ascii', 8, 12), member.name).toBe('WEBP');
    }
  });

  it('mantém enquadramento individual sem áreas vazias ao aproximar os rostos', () => {
    for (const member of currentTeam) {
      const { x, y, zoom } = member.portrait;
      expect(x, member.name).toBeGreaterThan(0);
      expect(x, member.name).toBeLessThan(100);
      expect(y, member.name).toBeGreaterThan(0);
      expect(y, member.name).toBeLessThan(100);
      expect(zoom, member.name).toBeGreaterThanOrEqual(1);
      expect(zoom * Math.min(x, 100 - x), member.name).toBeGreaterThanOrEqual(50);
      expect(zoom * Math.min(y, 100 - y), member.name).toBeGreaterThanOrEqual(50);
    }
    expect(
      currentTeam.find((member) => member.slug === 'eduardo-ribeiro-ancelotti')?.portrait.zoom,
    ).toBeGreaterThan(3);
    expect(
      currentTeam.find((member) => member.slug === 'gustavo-henrique-maia-dos-santos')?.portrait.zoom,
    ).toBeGreaterThan(2);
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
