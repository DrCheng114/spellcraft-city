/** 主线 DOM 视图：不保存任务、货币或库存规则，只渲染 story/main 给出的只读视图。 */
import type { ElementId } from './rules';

export interface ObjectiveView {
  kicker: string;
  title: string;
  goal: string;
  progress?: string;
  trainingHtml?: string;
  canSkip?: boolean;
}

export interface ShopItemView {
  id: string;
  name: string;
  description: string;
  price: number;
  actionLabel: string;
  disabled?: boolean;
}

export interface ShopInventoryView {
  id: string;
  name: string;
  count: number;
  useLabel?: string;
}

export interface ShopView {
  title: string;
  district: string;
  balance: string;
  targetLabel: string;
  inventoryTitle: string;
  repairLabel: string;
  districtLabels: { east: string; north: string; central: string };
  showRepairTargets: boolean;
  items: ShopItemView[];
  inventory: ShopInventoryView[];
  targetLabels: Partial<Record<ElementId, string>>;
}

interface StoryUICallbacks {
  onSkip: () => void;
  onCloseShop: () => void;
  onPurchase: (itemId: string, target: ElementId) => void;
  onUseItem: (itemId: string) => void;
}

function required(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`[story-ui] 缺少 #${id}`);
  return el;
}

export class StoryUI {
  private objective = required('story-objective');
  private dialogue = required('story-dialogue');
  private prompt = required('shop-prompt');
  private panel = required('shop-panel');
  private target = required('shop-target') as HTMLSelectElement;
  private dialogueTimer = 0;

  constructor(private callbacks: StoryUICallbacks) {
    required('story-skip').addEventListener('click', () => this.callbacks.onSkip());
    required('shop-close').addEventListener('click', () => this.callbacks.onCloseShop());
    this.panel.addEventListener('click', (event) => { if (event.target === this.panel) this.callbacks.onCloseShop(); });
  }

  showObjective(view: ObjectiveView | null) {
    this.objective.style.display = view ? 'block' : 'none';
    if (!view) return;
    required('story-kicker').textContent = view.kicker;
    required('story-title').textContent = view.title;
    required('story-goal').textContent = view.goal;
    required('story-progress').textContent = view.progress ?? '';
    required('story-training-strip').innerHTML = view.trainingHtml ?? '';
    required('story-skip').style.display = view.canSkip ? 'block' : 'none';
  }

  showDialogue(speaker: string, lines: string[], durationMs = 14000) {
    window.clearTimeout(this.dialogueTimer);
    this.dialogue.style.display = 'block';
    required('story-speaker').textContent = speaker;
    required('story-lines').textContent = lines.join('\n');
    this.dialogueTimer = window.setTimeout(() => { this.dialogue.style.display = 'none'; }, durationMs);
  }

  setPrompt(text: string | null) {
    this.prompt.style.display = text ? 'block' : 'none';
    if (text) this.prompt.textContent = text;
  }

  get shopOpen(): boolean { return this.panel.classList.contains('open'); }
  get focusElement(): ElementId { return this.target.value as ElementId; }
  get repairDistrict(): 'east' | 'north' | 'central' { return (required('repair-target') as HTMLSelectElement).value as 'east' | 'north' | 'central'; }

  openShop(view: ShopView) {
    this.panel.classList.add('open');
    required('shop-title').textContent = view.title;
    required('shop-district').textContent = view.district;
    required('shop-balance').textContent = view.balance;
    required('shop-target-wrap').firstChild!.textContent = `${view.targetLabel} `;
    required('repair-target-wrap').firstChild!.textContent = `${view.repairLabel} `;
    required('repair-target-wrap').style.display = view.showRepairTargets ? 'block' : 'none';
    required('shop-inventory-title').textContent = view.inventoryTitle;
    for (const option of Array.from(this.target.options)) option.textContent = view.targetLabels[option.value as ElementId] ?? option.value;
    for (const option of Array.from((required('repair-target') as HTMLSelectElement).options)) option.textContent = view.districtLabels[option.value as 'east' | 'north' | 'central'];
    const items = required('shop-items');
    items.innerHTML = '';
    for (const item of view.items) {
      const card = document.createElement('article');
      card.className = 'shop-item';
      const title = document.createElement('h3'); title.textContent = item.name;
      const description = document.createElement('p'); description.textContent = item.description;
      const button = document.createElement('button'); button.type = 'button'; button.disabled = !!item.disabled;
      button.textContent = `${item.actionLabel} · ${item.price}`;
      button.addEventListener('click', () => this.callbacks.onPurchase(item.id, this.focusElement));
      card.append(title, description, button); items.appendChild(card);
    }
    const inventory = required('shop-inventory');
    inventory.innerHTML = '';
    for (const item of view.inventory) {
      const row = document.createElement('div'); row.className = 'shop-inventory-row';
      const label = document.createElement('span'); label.textContent = `${item.name} × ${item.count}`;
      row.appendChild(label);
      if (item.useLabel) {
        const use = document.createElement('button'); use.type = 'button'; use.textContent = item.useLabel;
        use.addEventListener('click', () => this.callbacks.onUseItem(item.id)); row.appendChild(use);
      }
      inventory.appendChild(row);
    }
  }

  closeShop() { this.panel.classList.remove('open'); }
}
