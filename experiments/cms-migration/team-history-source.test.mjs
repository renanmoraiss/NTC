import assert from 'node:assert/strict';
import test from 'node:test';
import { isCurrentTeamMember } from '../../web/src/lib/current-team.ts';
import { teamRecords } from '../../web/src/lib/records.ts';
import { formerTeam, formerTeamGroups, formerTeamSummaries } from '../../web/src/lib/team-history.ts';

test('historical team source loads natively without a resolution hook', () => {
  assert.ok(formerTeam.length > 0);
  const groups = new Set(formerTeamGroups.map((group) => group.id));
  assert.equal(groups.size, formerTeamGroups.length);
  assert.ok(formerTeam.every((person) => groups.has(person.group) && !isCurrentTeamMember(person.name)));
  const slugs = formerTeam.flatMap((person) => person.slug ? [person.slug] : []);
  assert.equal(new Set(slugs).size, slugs.length);
});

test('historical source retains every non-current profile and its canonical name', () => {
  for (const profile of teamRecords) {
    const members = formerTeam.filter((person) => person.slug === profile.slug);
    if (isCurrentTeamMember(profile.name)) assert.equal(members.length, 0);
    else {
      assert.equal(members.length, 1);
      assert.equal(members[0].name, profile.name);
    }
  }
  for (const slug of Object.keys(formerTeamSummaries)) {
    assert.ok(teamRecords.some((person) => person.slug === slug));
  }
});
