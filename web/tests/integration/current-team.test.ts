import { describe, expect, it } from 'vitest';
import { currentTeam, isCurrentTeamMember } from '@/lib/current-team';
import { teamRecords } from '@/lib/records';

describe('cadastro institucional da equipe atual', () => {
  it('preserva as nove pessoas autorizadas sem duplicidade', () => {
    expect(currentTeam).toHaveLength(9);
    expect(new Set(currentTeam.map((member) => member.name))).toHaveLength(9);
    expect(new Set(currentTeam.map((member) => member.email))).toHaveLength(9);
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

  it('não classifica integrante vigente como membro anterior', () => {
    const former = teamRecords.filter((person) => !isCurrentTeamMember(person.name));
    expect(former).toHaveLength(13);
    expect(former.every((person) => !isCurrentTeamMember(person.name))).toBe(true);
    expect(isCurrentTeamMember('Diego Morais Junqueira')).toBe(true);
    expect(isCurrentTeamMember('DIEGO MORAIS JUNQUEIRA')).toBe(true);
    expect(former.some((person) => person.name === 'Diego Morais Junqueira')).toBe(false);
    expect(teamRecords.some((person) => person.slug === 'diego-morais-junqueira')).toBe(true);
  });
});
