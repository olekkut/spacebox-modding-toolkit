// Mod IDE Ships Configuration Panel (ships.json — Spacebox 0.1.6 ShipPhysicsSettings inspector)
// with ? field-help tooltips, field context menus, custom parameters, Undo, Reset, and Raw JSON.

import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { parseLooseJson } from '../../core/gameset';
import {
  DEFAULT_SHIP_PHYSICS,
  SHIP_PHYSICS_FIELDS,
  SHIP_PHYSICS_KNOWN_KEYS,
  createDefaultShipPhysics,
  parseShipPhysicsJson,
  serializeShipPhysicsJson,
  validateShipPhysics,
  type ShipPhysicsFieldKey,
  type ShipPhysicsGroup,
} from '../../core/ships-config';
import { escapeHtml } from '../../core/syntax-highlight';
import { compareVersions, getVersionProfile } from '../../schema/versions';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { attachFieldMenu } from '../components/field-menu';
import { installFieldTooltips } from '../components/field-help-tooltip';
import { iconSvg, ribbonIconSvg } from '../components/icons';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { attachCollapsibleBoxes, attachNumericScrubbing } from '../components/splitter';

type ShipPhysicsCapableStore = StudioStore & {
  setShipPhysics?: (data: Record<string, unknown> | null) => void;
  entities: StudioStore['entities'] & {
    shipPhysics?: Record<string, unknown> | null;
  };
  workspace: StudioStore['workspace'] & {
    shipPhysics?: Record<string, unknown> | null;
  };
};

const SHIP_GROUPS: readonly ShipPhysicsGroup[] = [
  'Translation & Velocity',
  'Rotation & Angular Dynamics',
  'Collision, Stepping & Boarding',
  'Propulsion Fuel Economy',
];

export class ShipsConfigPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private dynamicParams: DynamicParamsEditor | null = null;
  private rawJsonModal: RawJsonEditorComponent | null = null;
  private fallbackUndoStack: Array<Record<string, unknown> | null> = [];
  private isRendering = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'workspace' || kind === 'meta' || kind === 'file' || kind === 'saved') {
        if (this.container.dataset?.hubHidden === '1') return;
        this.render();
      }
    });
  }

  public mount(): void {
    this.render();
  }

  public hasShipsConfig(): boolean {
    return this.readRawShipPhysics() !== null;
  }

  private readRawShipPhysics(): Record<string, unknown> | null {
    const s = this.store as ShipPhysicsCapableStore;
    if (s.entities.shipPhysics !== undefined) {
      return s.entities.shipPhysics;
    }
    if (s.workspace.shipPhysics !== undefined) {
      return s.workspace.shipPhysics;
    }

    const rawBytes =
      this.store.entities.rawFiles.get('ships.json') ??
      (this.store.workspace.extraFiles instanceof Map
        ? this.store.workspace.extraFiles.get('ships.json')
        : this.store.workspace.extraFiles?.['ships.json']);
    if (!rawBytes || rawBytes.byteLength === 0) return null;
    try {
      const parsed = parseLooseJson<unknown>(new TextDecoder().decode(rawBytes));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* ignore invalid JSON */
    }
    return null;
  }

  private commitShipPhysics(
    nextData: Record<string, unknown> | null,
    description: string,
  ): void {
    const s = this.store as ShipPhysicsCapableStore;
    const prev = this.readRawShipPhysics();
    const prevSnap = prev ? (JSON.parse(JSON.stringify(prev)) as Record<string, unknown>) : null;
    const serialized = nextData ? serializeShipPhysicsJson(nextData) : null;

    if (typeof s.setShipPhysics === 'function') {
      s.setShipPhysics(serialized);
    } else {
      this.fallbackUndoStack.push(prevSnap);
      if ('shipPhysics' in s.entities) s.entities.shipPhysics = serialized;
      if ('shipPhysics' in s.workspace) s.workspace.shipPhysics = serialized;
      if (serialized === null) {
        this.store.deleteRawFile('ships.json', 'meta');
      } else {
        const bytes = new TextEncoder().encode(JSON.stringify(serialized, null, 2));
        this.store.setRawFile('ships.json', bytes, { notifyKind: 'meta', markDirty: true });
      }
    }
    this.callbacks?.onStatus(description);
  }

  private undoShipPhysics(): boolean {
    const s = this.store as ShipPhysicsCapableStore;
    if (typeof s.setShipPhysics === 'function') {
      return this.store.undo();
    }
    if (this.fallbackUndoStack.length === 0) {
      return this.store.undo();
    }
    const prev = this.fallbackUndoStack.pop() ?? null;
    if ('shipPhysics' in s.entities) s.entities.shipPhysics = prev;
    if ('shipPhysics' in s.workspace) s.workspace.shipPhysics = prev;
    if (prev === null) {
      this.store.deleteRawFile('ships.json', 'meta');
    } else {
      const bytes = new TextEncoder().encode(JSON.stringify(prev, null, 2));
      this.store.setRawFile('ships.json', bytes, { notifyKind: 'meta', markDirty: true });
    }
    return true;
  }

  public render(): void {
    if (this.isRendering) return;
    this.isRendering = true;
    try {
      this.renderInner();
    } finally {
      this.isRendering = false;
    }
  }

  private renderInner(): void {
    if (this.dynamicParams) {
      this.dynamicParams.destroy();
      this.dynamicParams = null;
    }

    const raw = this.readRawShipPhysics();
    if (!raw) {
      this.container.innerHTML = `
        <div class="ships-config-empty" style="display:flex;align-items:center;justify-content:center;height:100%;padding:24px;background:var(--bg);color:var(--text);">
          <div style="max-width:480px;width:100%;padding:20px 22px;background:var(--panel);border:1px solid var(--line2);border-radius:8px;display:flex;flex-direction:column;gap:12px;">
            <div style="display:flex;align-items:center;gap:8px;">
              ${ribbonIconSvg('ship', 18)}
              <strong style="font-size:13.5px;">Ship Physics Settings (ships.json)</strong>
            </div>
            <div style="font-size:12px;color:var(--dim);line-height:1.5;">
              This workspace does not define a root <code>ships.json</code> override yet, so ships inherit base GameSet flight dynamics (<code>MaxSpeed: 40</code>, <code>MaxAngularSpeed: 1.5</code>). Create a <code>ships.json</code> profile to customize Spacebox 0.1.6 vessel physics, damping, boarding range, and fuel burn.
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" id="ships-cfg-create-btn" class="primary" style="padding:5px 12px;font-size:11.5px;">
                ${iconSvg('plus', 11)} <span>Create ships.json (0.1.6 Defaults)</span>
              </button>
              ${
                this.fallbackUndoStack.length > 0 || this.store.canUndo()
                  ? `<button type="button" id="ships-cfg-undo-empty-btn" class="dcc-icon-btn" style="padding:5px 10px;font-size:11.5px;">
                      ${iconSvg('undo', 11)} <span>Undo</span>
                    </button>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;

      this.container.querySelector('#ships-cfg-create-btn')?.addEventListener('click', () => {
        this.commitShipPhysics(createDefaultShipPhysics(), 'Created ships.json with Spacebox 0.1.6 defaults');
        this.render();
      });
      this.container.querySelector('#ships-cfg-undo-empty-btn')?.addEventListener('click', () => {
        if (this.undoShipPhysics()) {
          this.callbacks?.onStatus('Undid ships.json change');
          this.render();
        }
      });
      return;
    }

    const cfg = parseShipPhysicsJson(raw);
    const issues = validateShipPhysics(cfg);
    const maxDegPerSec = (cfg.MaxAngularSpeed * (180 / Math.PI)).toFixed(1);
    const thrustBurnPerMin = (cfg.FuelPerThrust * 60).toFixed(3);
    const torqueBurnPerMin = (cfg.FuelPerTorque * 60).toFixed(4);
    // ships.json only exists from Spacebox 0.1.6; older targets ignore it.
    const targetIgnoresShips = compareVersions(this.store.targetVersion, '0.1.6') < 0;

    this.container.innerHTML = `
      <div id="ships-cfg-root" style="display:grid;grid-template-columns:280px minmax(0, 1fr);height:100%;width:100%;min-height:0;overflow:hidden;background:var(--bg);color:var(--text);">
        <!-- LEFT PANE: Derived Flight Telemetry & Actions -->
        <aside class="dcc-pane" style="border-right:1px solid var(--line);overflow-y:auto;">
          <div class="dcc-pane-hdr">
            <span>Ship Flight Summary</span>
            <span class="badge ${issues.length ? 'warn' : 'ok'}" id="ships-cfg-valid-badge">
              ${issues.length ? `${issues.length} warn` : 'Clean'}
            </span>
          </div>

          <div class="dcc-sec-hdr">
            <span>Derived Telemetry</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body dcc-prop-grid" id="ships-cfg-telemetry">
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Cruise Velocity</span>
              <div class="dcc-prop-val" style="justify-content:flex-end;">
                <strong class="mono" id="ships-tel-speed">${escapeHtml(cfg.MaxSpeed)} m/s</strong>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Peak Turn Rate</span>
              <div class="dcc-prop-val" style="justify-content:flex-end;">
                <strong class="mono" id="ships-tel-turn">${maxDegPerSec} deg/s</strong>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label" title="FuelPerThrust × 60: fuel used by one newton of thrust held for a minute">Thrust fuel per minute</span>
              <div class="dcc-prop-val" style="justify-content:flex-end;">
                <strong class="mono">${thrustBurnPerMin} per N</strong>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label" title="FuelPerTorque × 60: fuel used by one newton-metre of torque held for a minute">Torque fuel per minute</span>
              <div class="dcc-prop-val" style="justify-content:flex-end;">
                <strong class="mono">${torqueBurnPerMin} per Nm</strong>
              </div>
            </div>
            <div class="dcc-prop-row">
              <span class="dcc-prop-label">Boarding Envelope</span>
              <div class="dcc-prop-val" style="justify-content:flex-end;">
                <strong class="mono">${escapeHtml(cfg.BoardDistance)}m .. ${escapeHtml(cfg.LeaveDistance)}m</strong>
              </div>
            </div>
          </div>

          ${
            issues.length > 0
              ? `<div class="dcc-sec-hdr"><span>Validation Warnings</span><span class="chev">▾</span></div>
                 <div class="dcc-sec-body" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px;font-size:11px;">
                   ${issues.map((msg) => `<div style="border-left:2px solid var(--warn);padding:3px 6px;background:var(--panel2);color:var(--text);">${escapeHtml(msg)}</div>`).join('')}
                 </div>`
              : ''
          }

          <div class="dcc-sec-hdr">
            <span>Profile Actions</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:8px;display:flex;flex-direction:column;gap:6px;">
            ${targetIgnoresShips ? `<div id="ships-cfg-version-note" style="border-left:2px solid var(--warn);padding:3px 6px;background:var(--panel2);font-size:11px;">ships.json is read by Spacebox 0.1.6 and later. This mod targets ${escapeHtml(getVersionProfile(this.store.targetVersion).label)}, which ignores it.</div>` : ''}
            <button type="button" id="ships-cfg-reset-btn" class="dcc-icon-btn" title="Restore the Spacebox 0.1.6 default ship physics" style="width:100%;justify-content:center;padding:4px 8px;font-size:11px;">
              ${iconSvg('refresh', 11)} <span>Reset to Defaults</span>
            </button>
            <button type="button" id="ships-cfg-remove-btn" class="dcc-icon-btn btn-danger" style="width:100%;justify-content:center;padding:4px 8px;font-size:11px;">
              ${iconSvg('trash', 11)} <span>Remove ships.json Override</span>
            </button>
          </div>
        </aside>

        <!-- RIGHT PANE: Structured ShipPhysicsSettings Inspector -->
        <section class="dcc-pane" style="overflow-y:auto;">
          <div class="dcc-pane-hdr">
            <div style="display:flex;align-items:center;gap:6px;">
              ${iconSvg('fileJson', 13)}
              <span>ships.json — ShipPhysicsSettings</span>
            </div>
            <button type="button" id="ships-cfg-raw-btn" class="dcc-icon-btn" title="Edit Raw ships.json">{ } Raw JSON</button>
          </div>

          ${SHIP_GROUPS.map((grp) => {
            const fields = SHIP_PHYSICS_FIELDS.filter((f) => f.group === grp);
            return `
              <div class="dcc-sec-hdr">
                <span>${escapeHtml(grp)}</span>
                <span class="chev">▾</span>
              </div>
              <div class="dcc-sec-body dcc-prop-grid" data-help-type="ShipPhysicsSettings">
                ${fields
                  .map(
                    (f) => `
                  <div class="dcc-prop-row" data-help-field="${escapeHtml(f.key)}">
                    <span class="dcc-prop-label">${escapeHtml(f.label)}${f.unit ? ` <small style="color:var(--dim);">(${escapeHtml(f.unit)})</small>` : ''}</span>
                    <div class="dcc-prop-val">
                      <input
                        type="number"
                        id="ships-field-${escapeHtml(f.key)}"
                        data-ship-field="${escapeHtml(f.key)}"
                        min="${escapeHtml(f.min)}"
                        max="${escapeHtml(f.max)}"
                        step="${escapeHtml(f.step)}"
                        value="${escapeHtml(cfg[f.key])}"
                      />
                    </div>
                  </div>`,
                  )
                  .join('')}
              </div>
            `;
          }).join('')}

          <div class="dcc-sec-hdr">
            <span>Custom Ship Physics Parameters</span>
            <span class="chev">▾</span>
          </div>
          <div class="dcc-sec-body" style="padding:4px 0;">
            <div id="ships-cfg-dyn-mount"></div>
          </div>
        </section>
      </div>
    `;

    this.bindInspectorEvents(cfg);
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'ShipPhysicsSettings');
    attachCollapsibleBoxes(this.container);
    attachNumericScrubbing(this.container);
  }

  private bindInspectorEvents(cfg: Record<string, unknown>): void {
    for (const meta of SHIP_PHYSICS_FIELDS) {
      const input = this.container.querySelector<HTMLInputElement>(`#ships-field-${meta.key}`);
      if (!input) continue;

      input.addEventListener('change', () => {
        const parsed = parseFloat(input.value);
        const nextVal = Number.isFinite(parsed) ? parsed : DEFAULT_SHIP_PHYSICS[meta.key];
        const fresh = parseShipPhysicsJson(this.readRawShipPhysics() ?? cfg);
        fresh[meta.key] = nextVal;
        this.commitShipPhysics(fresh, `Updated ships.json ${meta.key}`);
        this.render();
      });

      attachFieldMenu({
        schemaType: 'ShipPhysicsSettings',
        field: meta.key,
        schema: this.store.fieldSchema,
        input,
        get: () => cfg[meta.key],
      });
    }

    const dynMount = this.container.querySelector<HTMLElement>('#ships-cfg-dyn-mount');
    if (dynMount) {
      this.dynamicParams = new DynamicParamsEditor({
        schema: { registry: this.store.fieldSchema, type: 'ShipPhysicsSettings' },
        container: dynMount,
        record: cfg,
        knownKeys: [...SHIP_PHYSICS_KNOWN_KEYS],
        suggestions: ['GravityInfluence', 'DockingRange', 'AutoStabilize'],
        onChange: (updated) => {
          this.commitShipPhysics(updated, 'Updated custom ships.json parameter');
        },
      });
    }

    this.container.querySelector('#ships-cfg-reset-btn')?.addEventListener('click', () => {
      const next = createDefaultShipPhysics();
      this.commitShipPhysics(next, 'Reset ships.json to Spacebox 0.1.6 defaults');
      this.render();
    });

    this.container.querySelector('#ships-cfg-remove-btn')?.addEventListener('click', () => {
      this.commitShipPhysics(null, 'Removed ships.json override');
      this.render();
    });

    this.container.querySelector('#ships-cfg-raw-btn')?.addEventListener('click', () => this.openRawJson());
  }

  public unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.dynamicParams) {
      this.dynamicParams.destroy();
      this.dynamicParams = null;
    }
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.container.innerHTML = '';
  }

  public destroy(): void {
    this.unmount();
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    const raw = this.readRawShipPhysics();
    if (!raw) return;
    if (this.rawJsonModal) {
      this.rawJsonModal.destroy();
      this.rawJsonModal = null;
    }
    this.rawJsonModal = new RawJsonEditorComponent({
      title: 'Raw ships.json — ShipPhysicsSettings',
      filePath: 'ships.json',
      initialValue: serializeShipPhysicsJson(raw),
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          this.commitShipPhysics(parsed as Record<string, unknown>, 'Applied raw ships.json changes');
          this.render();
        }
      },
    });
    this.rawJsonModal.open();

  }
}

export type { ShipPhysicsFieldKey };
