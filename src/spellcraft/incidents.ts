/** 过载事件、金币掉落与职业到场节奏；坐标规则与 DOM / Three 无关。 */
import type { ElementId } from './rules';
import type { ProfessionKind } from './city-life';

export type OverloadElement = 'frost' | 'fire' | 'life';
export interface CoinDrop { id: string; x: number; z: number; amount: number; born: number }
export interface OverloadIncident {
  id: string;
  element: OverloadElement;
  x: number;
  z: number;
  severe: boolean;
  dispatchAt: number;
  dispatched: ProfessionKind[];
  fined: boolean;
  roadblockUntil: number;
}

const OVERLOAD_ELEMENTS = new Set<ElementId>(['frost', 'fire', 'life']);

export class CityIncidents {
  drops: CoinDrop[] = [];
  incidents: OverloadIncident[] = [];
  private previousOffTarget: { element: OverloadElement; at: number } | null = null;
  private cooldownUntil = 0;
  private serial = 0;

  /** 同元素连续两次脱离有效目标才算刻意过载，避免惩罚正常的共鸣铺垫。 */
  considerOverload(element: ElementId, x: number, z: number, now: number, severe = false): OverloadIncident | null {
    if (!OVERLOAD_ELEMENTS.has(element) || now < this.cooldownUntil) return null;
    const overload = element as OverloadElement;
    const repeated = this.previousOffTarget?.element === overload && now - this.previousOffTarget.at <= 4000;
    this.previousOffTarget = { element: overload, at: now };
    if (!repeated) return null;
    this.previousOffTarget = null;
    this.cooldownUntil = now + 8000;
    const serial = ++this.serial;
    const delay = severe ? 60_000 + (serial * 17_000) % 60_001 : 30_000;
    const incident: OverloadIncident = {
      id: `overload-${serial}`, element: overload, x, z, severe,
      dispatchAt: now + delay, dispatched: [], fined: false, roadblockUntil: 0,
    };
    this.incidents.push(incident);
    return incident;
  }

  addDrop(id: string, x: number, z: number, amount: number, now: number) {
    this.drops.push({ id, x, z, amount: Math.max(0, Math.round(amount)), born: now });
  }

  collectDrops(x: number, z: number, now: number, radius = 2.4): CoinDrop[] {
    const collected = this.drops.filter((drop) => Math.hypot(drop.x - x, drop.z - z) <= radius);
    if (collected.length) {
      const ids = new Set(collected.map((drop) => drop.id));
      this.drops = this.drops.filter((drop) => !ids.has(drop.id));
    }
    this.drops = this.drops.filter((drop) => now - drop.born < 120_000);
    return collected;
  }

  dueDispatches(now: number): { incident: OverloadIncident; kind: ProfessionKind }[] {
    const due: { incident: OverloadIncident; kind: ProfessionKind }[] = [];
    for (const incident of this.incidents) {
      if (now < incident.dispatchAt) continue;
      const kinds: ProfessionKind[] = ['police'];
      if (incident.element === 'fire') kinds.push('fire');
      if (incident.element !== 'fire' || incident.severe) kinds.push('medic');
      for (const kind of kinds) if (!incident.dispatched.includes(kind)) due.push({ incident, kind });
    }
    return due;
  }

  markDispatched(incident: OverloadIncident, kind: ProfessionKind) {
    if (!incident.dispatched.includes(kind)) incident.dispatched.push(kind);
  }

  /** 巡守抵达对应现场：只返回一次，调用方据此罚款并显示封路。 */
  policeArrived(x: number, z: number, now: number): OverloadIncident | null {
    const incident = this.incidents.find((item) => item.dispatched.includes('police') && !item.fined && Math.hypot(item.x - x, item.z - z) <= 9);
    if (!incident) return null;
    incident.fined = true;
    incident.roadblockUntil = now + 20_000;
    return incident;
  }

  activeRoadblocks(now: number): { id: string; x: number; z: number }[] {
    return this.incidents.filter((item) => item.roadblockUntil > now).map((item) => ({ id: `roadblock-${item.id}`, x: item.x, z: item.z }));
  }
}
