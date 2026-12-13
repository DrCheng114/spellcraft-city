import { describe, expect, it } from 'vitest';
import { CityIncidents } from '../src/spellcraft/incidents';

describe('city incidents and overload response', () => {
  it('requires two same-element off-target casts and schedules light response at thirty seconds', () => {
    const incidents = new CityIncidents();
    expect(incidents.considerOverload('fire', 10, 20, 1000)).toBeNull();
    expect(incidents.considerOverload('frost', 10, 20, 1500)).toBeNull();
    expect(incidents.considerOverload('fire', 10, 20, 2000)).toBeNull();
    const overload = incidents.considerOverload('fire', 10, 20, 3000);
    expect(overload).toMatchObject({ element: 'fire', severe: false, dispatchAt: 33000 });
    expect(incidents.considerOverload('fire', 10, 20, 4000)).toBeNull();
  });

  it('uses a sixty-to-one-hundred-twenty-second heavy response window', () => {
    const incidents = new CityIncidents();
    incidents.considerOverload('life', 0, 0, 0, true);
    const overload = incidents.considerOverload('life', 0, 0, 100, true)!;
    expect(overload.severe).toBe(true);
    expect(overload.dispatchAt).toBeGreaterThanOrEqual(60000);
    expect(overload.dispatchAt).toBeLessThanOrEqual(120000);
  });

  it('collects nearby coin drops once and expires old drops', () => {
    const incidents = new CityIncidents();
    incidents.addDrop('a', 1, 1, 12, 0);
    incidents.addDrop('b', 20, 20, 8, 0);
    expect(incidents.collectDrops(0, 0, 100).map((drop) => drop.id)).toEqual(['a']);
    expect(incidents.collectDrops(0, 0, 100)).toEqual([]);
    expect(incidents.drops).toHaveLength(1);
    incidents.collectDrops(0, 0, 120001);
    expect(incidents.drops).toHaveLength(0);
  });

  it('dispatches each required profession independently and fines only once', () => {
    const incidents = new CityIncidents();
    incidents.considerOverload('fire', 5, 5, 0, true);
    const incident = incidents.considerOverload('fire', 5, 5, 100, true)!;
    const due = incidents.dueDispatches(incident.dispatchAt);
    expect(due.map((item) => item.kind).sort()).toEqual(['fire', 'medic', 'police']);
    incidents.markDispatched(incident, 'fire');
    expect(incidents.dueDispatches(incident.dispatchAt).map((item) => item.kind).sort()).toEqual(['medic', 'police']);
    incidents.markDispatched(incident, 'police');
    expect(incidents.policeArrived(5, 5, incident.dispatchAt + 1000)).toBe(incident);
    expect(incidents.policeArrived(5, 5, incident.dispatchAt + 2000)).toBeNull();
    expect(incidents.activeRoadblocks(incident.dispatchAt + 1500)).toHaveLength(1);
  });
});
