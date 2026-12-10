import type { EntryActions } from '../mod/mod-state';
import type { ProjectileEmpJSON, ProjectileJSON } from '../../core/projectiles';
import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import { DynamicParamsEditor } from '../components/dynamic-params';
import { RawJsonEditorComponent } from '../components/raw-json-editor';
import { ItemPickerModal } from '../components/item-picker-modal';
import { ProjectilePreview } from '../preview/projectile-preview';
import { iconSvg } from '../components/icons';
import { escapeHtml } from '../../core/syntax-highlight';
import { attachFieldMenu } from '../components/field-menu';
import { installFieldTooltips } from '../components/field-help-tooltip';

export class ProjectilesPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private cb: ModHubCallbacks;

  private selectedId: string | null = null;
  private filterText = '';
  private preview: ProjectilePreview | null = null;
  private previewId: string | null = null;
  private dynamicParams: DynamicParamsEditor | null = null;
  private unsub: (() => void) | null = null;
  private mounted = false;

  constructor(container: HTMLElement, store: StudioStore, cb: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.cb = cb;
  }

  mount(container?: HTMLElement): void {
    if (container) {
      this.container = container;
    }
    this.ensureInitialData();

    if (!this.mounted) {
      this.unsub = this.store.subscribe((kind, detail) => {
        if (kind === 'workspace') {
          this.ensureInitialData();
        }
        if (kind === 'projectile' || kind === 'workspace' || kind === 'meta') {
          if (detail?.entityId && kind === 'projectile') {
            this.selectedId = detail.entityId;
          }
          this.render();
        }
      });
      this.mounted = true;
    }

    if (!this.selectedId && this.store.entities.projectiles.size > 0) {
      this.selectedId = Array.from(this.store.entities.projectiles.keys())[0]!;
    }
    this.render();
  }

  unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.preview) {
      this.preview.dispose();
      this.preview = null;
      this.previewId = null;
    }
    this.container.innerHTML = '';
    this.mounted = false;
  }

  destroy(): void {
    this.unmount();
  }

  private ensureInitialData(): void {
    if (this.store.entities.projectiles.size === 0) {
      const defaultProj: ProjectileJSON = {
        Speed: 25.0,
        MaxTravelDistance: 150,
        Length: 1.5,
        Thickness: 0.3,
        Color: { r: 0, g: 200, b: 255 },
        Damage: 45,
        DamageBlocks: 80,
        Penetration: 50,
        MaximumBlocksCanDestroy: 2,
        DropBlock: false,
        RicochetAngle: 15,
        PossibleRicochets: 1,
        ImpactSphere: true,
        ImpactExplosionRadius: 1.5,
      };
      this.store.entities.projectiles.set('plasma_bolt', defaultProj);
    }
    this.store.seedMissingEntityBaselines();
  }

  render(): void {
    this.store.seedMissingEntityBaselines();

    const projKeys = Array.from(this.store.entities.projectiles.keys());
    if (!this.selectedId || !this.store.entities.projectiles.has(this.selectedId)) {
      this.selectedId = projKeys[0] ?? null;
    }

    this.container.innerHTML = `
      <div class="projectiles-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--panel);color:var(--text);">
        <!-- Subbar -->
        <div class="projectiles-topbar dcc-subbar" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;">Projectiles &amp; Ballistics</span>
            <span class="mono" style="font-size:11px;color:var(--dim);">(${escapeHtml(this.store.entities.projectiles.size)} projectiles)</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="pr-raw-json-btn">{ } Raw JSON</button>
          </div>
        </div>

        <!-- 3-Column DCC Layout: Outliner (Left) | 3D Viewport (Center) | 2-Column Property Inspector (Right) -->
        <div style="flex:1;display:grid;grid-template-columns:230px minmax(260px, 1fr) 420px;overflow:hidden;min-height:0;">
          <!-- Column 1: Projectiles Outliner -->
          <div class="dcc-pane" style="border-right:1px solid var(--line);">
            <div style="padding:6px;border-bottom:1px solid var(--line);display:flex;gap:4px;background:var(--panel2);">
              <input type="text" id="pr-search-in" class="dcc-input" value="${escapeHtml(this.filterText)}" placeholder="Search projectiles..." style="flex:1;" />
              <button type="button" id="pr-new-btn" style="padding:2px 8px;">+ New</button>
            </div>
            <div id="pr-list-container" class="dcc-outliner">
              ${this.renderListItemsHtml()}
            </div>
            <div style="padding:6px;border-top:1px solid var(--line);display:flex;gap:4px;background:var(--panel2);">
              <button type="button" id="pr-dup-btn" style="flex:1;padding:2px 6px;">Duplicate</button>
              <button type="button" id="pr-del-btn" class="btn-danger" style="padding:2px 8px;">Delete</button>
            </div>
          </div>

          <!-- Column 2: 3D Visual Viewport (Center) -->
          <div class="dcc-pane" style="background:var(--bg);border-right:1px solid var(--line);">
            <div class="dcc-pane-hdr">
              <div style="display:flex;gap:6px;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;">
                <select id="pr-mode-sel" class="dcc-input" style="width:auto;height:20px;">
                  <option value="flight">Flight Mode</option>
                  <option value="static">Static Mode</option>
                </select>
                <button type="button" id="pr-fire-btn" style="padding:1px 8px;font-size:10px;">Fire</button>
              </div>
              <div style="display:flex;gap:6px;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;">
                <label style="font-size:11px;color:var(--text);cursor:pointer;display:flex;align-items:center;gap:4px;">
                  <input type="checkbox" id="pr-grid-chk" checked /> Grid
                </label>
                <button type="button" id="pr-reset-cam-btn" style="padding:1px 6px;font-size:10px;">Reset</button>
              </div>
            </div>
            <div id="pr-preview-mount" style="flex:1;position:relative;overflow:hidden;min-height:240px;"></div>
          </div>

          <!-- Column 3: Docked 2-Column Ballistics & Damage Inspector (Right) -->
          <div class="dcc-pane" style="overflow-y:auto;">
            ${this.renderInspectorHtml()}
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
    this.mountPreview();
    this.mountDynamicParams();
    installFieldTooltips(this.container, () => this.store.fieldSchema, 'ProjectileJSON');
  }

  private renderListItemsHtml(): string {
    const projMap = this.store.entities.projectiles;
    const keys = Array.from(projMap.keys()).filter((k) => {
      if (this.filterText) {
        return k.toLowerCase().includes(this.filterText.toLowerCase());
      }
      return true;
    });

    if (keys.length === 0) {
      return `<div style="padding:12px;text-align:center;color:var(--dim);font-size:11px;">No projectiles found.</div>`;
    }

    return keys
      .map((k) => {
        const isSelected = k === this.selectedId;
        const p = projMap.get(k)!;
        const c = p.Color ?? { r: 0, g: 0, b: 255 };
        // Color comes from the mod's JSON; only numbers reach the style attribute.
        const dotColor = `rgb(${Number(c.r) || 0}, ${Number(c.g) || 0}, ${Number(c.b) || 0})`;
        const badge = p.Emp ? ' [EMP]' : p.Look ? ` [${p.Look}]` : '';
        return `
          <div class="pr-list-card dcc-outliner-row ${isSelected ? 'on' : ''}" data-id="${escapeHtml(k)}" style="height:auto;padding:5px 8px;">
            <span style="width:8px;height:8px;border:1px solid var(--line2);background:${dotColor};flex:none;"></span>
            <div style="flex:1;overflow:hidden;">
              <div class="label" style="font-weight:600;font-size:11px;">${escapeHtml(k)}</div>
              <div class="mono" style="font-size:10px;color:var(--dim);">Spd: ${escapeHtml(p.Speed)}, Dmg: ${escapeHtml(p.Damage)}${escapeHtml(badge)}</div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderInspectorHtml(): string {
    const p = this.selectedId ? this.store.entities.projectiles.get(this.selectedId) : null;
    if (!p) {
      return `<div style="color:var(--dim);text-align:center;padding:32px;font-size:12px;">Select or create a projectile to inspect.</div>`;
    }

    const c = p.Color ?? { r: 0, g: 0, b: 255 };
    const hex = `#${[c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
    const breaksOnly = Array.isArray(p.BreaksOnly) ? p.BreaksOnly : [];
    const breaksChips = breaksOnly.length
      ? breaksOnly
          .map(
            (bId, idx) => `
            <span class="mono" style="display:inline-flex;align-items:center;gap:4px;background:var(--panel2);border:1px solid var(--line2);padding:1px 6px;border-radius:2px;font-size:10.5px;">
              ${escapeHtml(bId)}
              <button type="button" class="pr-del-breaks-btn" data-idx="${idx}" style="background:none;border:0;color:var(--dim);cursor:pointer;padding:0 2px;min-height:14px;">&times;</button>
            </span>`,
          )
          .join('')
      : '<span style="color:var(--dim);font-size:11px;">All breakable blocks</span>';

    const emp = p.Emp;

    return `
      <!-- Identification -->
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Projectile Identification</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="ID">
          <div class="dcc-prop-label">Projectile ID</div>
          <div class="dcc-prop-val"><input type="text" id="pr-id-in" class="dcc-input mono" value="${escapeHtml(this.selectedId!)}" /></div>
        </div>
      </div>

      <!-- Ballistics & Dimensions -->
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Ballistics &amp; Visual Dimensions</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="Speed">
          <div class="dcc-prop-label">Speed (&gt; 0)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-speed-in" class="dcc-input" step="0.5" min="0.1" value="${escapeHtml(p.Speed)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaxTravelDistance">
          <div class="dcc-prop-label">MaxTravelDistance</div>
          <div class="dcc-prop-val"><input type="number" id="pr-maxdist-in" class="dcc-input" min="1" value="${escapeHtml(p.MaxTravelDistance)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Length">
          <div class="dcc-prop-label">Length (&gt;= 0.05)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-length-in" class="dcc-input" step="0.1" min="0.05" value="${escapeHtml(p.Length ?? 1.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Thickness">
          <div class="dcc-prop-label">Thickness (&gt;= 0.01)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-thickness-in" class="dcc-input" step="0.05" min="0.01" value="${escapeHtml(p.Thickness ?? 0.2)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Look">
          <div class="dcc-prop-label">Look (0.1.6)</div>
          <div class="dcc-prop-val"><input type="text" id="pr-look-in" class="dcc-input mono" value="${escapeHtml(p.Look ?? '')}" placeholder="e.g. swarm_needle" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="LookScale">
          <div class="dcc-prop-label">LookScale (0.1.6)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-lookscale-in" class="dcc-input" step="0.05" min="0.05" max="10" value="${escapeHtml(p.LookScale ?? 1.0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Color">
          <div class="dcc-prop-label">Color (RGB)</div>
          <div class="dcc-prop-val">
            <input type="color" id="pr-color-picker" value="${hex}" style="width:24px;height:20px;padding:0;border:1px solid var(--line2);background:none;cursor:pointer;flex:none;" />
            <div class="dcc-vec3" style="flex:1;">
              <div class="st-axis x"><span>R</span><input type="number" id="pr-color-r" min="0" max="255" value="${escapeHtml(c.r)}" placeholder="R" /></div>
              <div class="st-axis y"><span>G</span><input type="number" id="pr-color-g" min="0" max="255" value="${escapeHtml(c.g)}" placeholder="G" /></div>
              <div class="st-axis z"><span>B</span><input type="number" id="pr-color-b" min="0" max="255" value="${escapeHtml(c.b)}" placeholder="B" /></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Damage & Penetration -->
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Damage &amp; Block Penetration</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="Damage">
          <div class="dcc-prop-label">Entity Damage</div>
          <div class="dcc-prop-val"><input type="number" id="pr-damage-in" class="dcc-input" min="0" max="255" value="${escapeHtml(p.Damage)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="DamageBlocks">
          <div class="dcc-prop-label">DamageBlocks</div>
          <div class="dcc-prop-val"><input type="number" id="pr-dmgb-in" class="dcc-input" min="0" max="255" value="${escapeHtml(p.DamageBlocks ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="Penetration">
          <div class="dcc-prop-label">Penetration</div>
          <div class="dcc-prop-val"><input type="number" id="pr-penetration-in" class="dcc-input" min="0" max="255" value="${escapeHtml(p.Penetration ?? 255)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="MaximumBlocksCanDestroy">
          <div class="dcc-prop-label">Max Blocks Destroy</div>
          <div class="dcc-prop-val"><input type="number" id="pr-maxblocks-in" class="dcc-input" min="1" max="64" value="${escapeHtml(p.MaximumBlocksCanDestroy ?? 1)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="AfterDestroyBlockDeviation">
          <div class="dcc-prop-label">AfterDestroyBlockDeviation</div>
          <div class="dcc-prop-val"><input type="number" id="pr-deviation-in" class="dcc-input" min="0" step="0.5" value="${escapeHtml(p.AfterDestroyBlockDeviation ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="DropBlock">
          <div class="dcc-prop-label">DropBlock</div>
          <div class="dcc-prop-val">
            <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text);cursor:pointer;">
              <input type="checkbox" id="pr-dropblock-chk" ${p.DropBlock ? 'checked' : ''} /> Destroyed blocks drop items
            </label>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="BreaksOnly" style="align-items:flex-start;padding-top:4px;padding-bottom:4px;">
          <div class="dcc-prop-label">BreaksOnly (0.1.6)</div>
          <div class="dcc-prop-val" style="flex-direction:column;align-items:flex-start;gap:4px;">
            <div style="display:flex;flex-wrap:wrap;gap:4px;">${breaksChips}</div>
            <div style="display:flex;gap:4px;width:100%;">
              <input type="text" id="pr-breaks-add-in" class="dcc-input mono" placeholder="block id (e.g. window)" style="flex:1;" />
              <button type="button" id="pr-add-breaks-btn" class="dcc-icon-btn">${iconSvg('plus', 11)} Add</button>
              <button type="button" id="pr-pick-breaks-btn" class="dcc-icon-btn" title="Pick Block">...</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Ricochet & Explosions -->
      <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Ricochet &amp; Impact Mechanics</span></div>
      <div class="dcc-sec-body dcc-prop-grid">
        <div class="dcc-prop-row" data-help-field="RicochetAngle">
          <div class="dcc-prop-label">RicochetAngle (deg)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-ric-angle-in" class="dcc-input" min="0" max="90" value="${escapeHtml(p.RicochetAngle ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="PossibleRicochets">
          <div class="dcc-prop-label">PossibleRicochets</div>
          <div class="dcc-prop-val"><input type="number" id="pr-ric-count-in" class="dcc-input" min="0" max="5" value="${escapeHtml(p.PossibleRicochets ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="ImpactSphere">
          <div class="dcc-prop-label">ImpactSphere</div>
          <div class="dcc-prop-val">
            <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text);cursor:pointer;">
              <input type="checkbox" id="pr-impact-sphere-chk" ${p.ImpactSphere ? 'checked' : ''} /> Detonation flash visual
            </label>
          </div>
        </div>
        <div class="dcc-prop-row" data-help-field="ImpactExplosionRadius">
          <div class="dcc-prop-label">ImpactRadius (blk)</div>
          <div class="dcc-prop-val"><input type="number" id="pr-impact-radius-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(p.ImpactExplosionRadius ?? 0)}" /></div>
        </div>
        <div class="dcc-prop-row" data-help-field="ImpactSound">
          <div class="dcc-prop-label">ImpactSound (0.1.6)</div>
          <div class="dcc-prop-val">
            <input type="text" id="pr-impact-sound-in" class="dcc-input mono" value="${escapeHtml(p.ImpactSound ?? '')}" placeholder="empImpact" style="flex:1;" />
            <button type="button" id="pr-impact-sound-pick" style="padding:1px 6px;">Sound...</button>
          </div>
        </div>
      </div>

      <!-- EMP Payload (0.1.6) -->
      <div class="dcc-sec-hdr">
        <span class="chev">▾</span>
        <span>EMP Payload (0.1.6)</span>
        <label style="margin-left:auto;display:inline-flex;align-items:center;gap:4px;font-size:10.5px;text-transform:none;font-weight:400;cursor:pointer;">
          <input type="checkbox" id="pr-emp-chk" ${emp ? 'checked' : ''} /> Enabled
        </label>
      </div>
      ${
        emp
          ? `<div class="dcc-sec-body dcc-prop-grid" data-help-section="Emp">
              <div class="dcc-prop-row" data-help-field="StunSeconds">
                <div class="dcc-prop-label">StunSeconds</div>
                <div class="dcc-prop-val"><input type="number" id="pr-emp-stun-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(emp.StunSeconds ?? 4)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NetworkMinSeconds">
                <div class="dcc-prop-label">NetworkMinSeconds</div>
                <div class="dcc-prop-val"><input type="number" id="pr-emp-netmin-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(emp.NetworkMinSeconds ?? 4)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="NetworkMaxSeconds">
                <div class="dcc-prop-label">NetworkMaxSeconds</div>
                <div class="dcc-prop-val"><input type="number" id="pr-emp-netmax-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(emp.NetworkMaxSeconds ?? 7)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="PlayerPowerDrain">
                <div class="dcc-prop-label">PlayerPowerDrain</div>
                <div class="dcc-prop-val"><input type="number" id="pr-emp-drain-in" class="dcc-input" step="1" min="0" value="${escapeHtml(emp.PlayerPowerDrain ?? 35)}" /></div>
              </div>
              <div class="dcc-prop-row" data-help-field="PlayerJamSeconds">
                <div class="dcc-prop-label">PlayerJamSeconds</div>
                <div class="dcc-prop-val"><input type="number" id="pr-emp-jam-in" class="dcc-input" step="0.5" min="0" value="${escapeHtml(emp.PlayerJamSeconds ?? 4)}" /></div>
              </div>
            </div>`
          : `<div class="dcc-sec-body" style="padding:5px 8px;font-size:10.5px;color:var(--dim);">EMP disabled. Enable to configure electronic stun, power grid outage, and suit jam durations.</div>`
      }

      <!-- Dynamic Custom Parameters -->
      <div id="pr-dyn-mount"></div>
    `;
  }

  private mountPreview(): void {
    const mountEl = this.container.querySelector('#pr-preview-mount') as HTMLElement | null;
    if (!mountEl) return;
    if (this.preview?.isDisposed) {
      this.preview = null;
      this.previewId = null;
    }
    if (this.preview) this.preview.attachTo(mountEl);
    else this.preview = new ProjectilePreview(mountEl);
    this.updatePreviewProjectile();
  }

  private updatePreviewProjectile(): void {
    if (!this.preview || !this.selectedId) return;
    const p = this.store.entities.projectiles.get(this.selectedId);
    if (!p) return;
    if (this.previewId === this.selectedId) this.preview.update(p);
    else {
      this.preview.setProjectile(p);
      this.previewId = this.selectedId;
    }
  }

  private mountDynamicParams(): void {
    const mountEl = this.container.querySelector('#pr-dyn-mount') as HTMLElement | null;
    if (!mountEl || !this.selectedId) return;
    const p = this.store.entities.projectiles.get(this.selectedId);
    if (!p) return;

    const baseKeys = [
      'Speed', 'MaxTravelDistance', 'Length', 'Thickness', 'Look', 'LookScale', 'Color',
      'Damage', 'DamageBlocks', 'Penetration', 'MaximumBlocksCanDestroy', 'AfterDestroyBlockDeviation',
      'DropBlock', 'BreaksOnly',
      'RicochetAngle', 'PossibleRicochets', 'ImpactSphere', 'ImpactExplosionRadius', 'ImpactSound',
      'Emp',
    ];

    this.dynamicParams = new DynamicParamsEditor({
      schema: { registry: this.store.fieldSchema, type: 'ProjectileJSON' },
      container: mountEl,
      target: p as Record<string, unknown>,
      excludeKeys: baseKeys,
      title: 'Projectile Custom Parameters',
      onChange: () => {
        this.saveProjectileChanges('Update custom parameters');
      },
    });
    this.dynamicParams.mount();
  }

  /**
   * The list actions of this section (projectiles; they have no order, so no Move Up / Down). The section's buttons and the Mod IDE commands (`mod.entry.*`,
   * src/ui/mod/mod-commands.ts) both run these.
   */
  entryActions(): EntryActions {
    const selected = () => Boolean(this.selectedId && this.store.entities.projectiles.has(this.selectedId));
    return {
      // The preview's Reset button: back to the default camera.
      reset: { enabled: () => Boolean(this.preview), run: () => this.preview?.resetCamera() },
      new: {
        enabled: () => true,
        run: () => {
          const baseId = 'new_projectile';
          let id = baseId;
          let counter = 2;
          while (this.store.entities.projectiles.has(id)) {
            id = `${baseId}_${counter++}`;
          }
          const newProj: ProjectileJSON = {
            Speed: 20.0,
            MaxTravelDistance: 120,
            Length: 1.0,
            Thickness: 0.2,
            Color: { r: 0, g: 180, b: 255 },
            Damage: 30,
            DamageBlocks: 50,
          };
          this.store.entities.projectiles.set(id, newProj);
          this.selectedId = id;
          const filePath = `Projectiles/${id}.json`;
          this.store.pushEntityChange({
            kind: 'projectile',
            entityId: id,
            filePath,
            description: `Create projectile ${id}`,
            before: null,
            after: JSON.parse(JSON.stringify(newProj)) as ProjectileJSON,
          });
        },
      },
      duplicate: {
        enabled: selected,
        run: () => {
          if (!this.selectedId) return;
          const original = this.store.entities.projectiles.get(this.selectedId);
          if (!original) return;
          const cloned: ProjectileJSON = JSON.parse(JSON.stringify(original));
          let id = `${this.selectedId}_copy`;
          let counter = 2;
          while (this.store.entities.projectiles.has(id)) {
            id = `${this.selectedId}_copy_${counter++}`;
          }
          this.store.entities.projectiles.set(id, cloned);
          this.selectedId = id;
          const filePath = `Projectiles/${id}.json`;
          this.store.pushEntityChange({
            kind: 'projectile',
            entityId: id,
            filePath,
            description: `Duplicate projectile to ${id}`,
            before: null,
            after: JSON.parse(JSON.stringify(cloned)) as ProjectileJSON,
          });
        },
      },
      delete: {
        enabled: selected,
        run: () => {
          if (!this.selectedId) return;
          const id = this.selectedId;
          const deleted = this.store.entities.projectiles.get(id);
          if (!deleted) return;
          const beforeSnap = JSON.parse(JSON.stringify(deleted)) as ProjectileJSON;
          const filePath = `Projectiles/${id}.json`;
          this.store.entities.projectiles.delete(id);
          this.selectedId = Array.from(this.store.entities.projectiles.keys())[0] ?? null;
          this.store.pushEntityChange({
            kind: 'projectile',
            entityId: id,
            filePath,
            description: `Delete projectile ${id}`,
            before: beforeSnap,
            after: null,
          });
        },
      },
    };
  }

  private bindEvents(): void {
    const searchIn = this.container.querySelector('#pr-search-in') as HTMLInputElement | null;
    searchIn?.addEventListener('input', () => {
      this.filterText = searchIn.value.trim();
      const listEl = this.container.querySelector('#pr-list-container');
      if (listEl) listEl.innerHTML = this.renderListItemsHtml();
      this.bindListClicks();
    });

    this.bindListClicks();

    // New Projectile
    const entry = this.entryActions();
    this.container.querySelector<HTMLElement>('#pr-new-btn')?.addEventListener('click', () => entry.new?.run());

    // Duplicate
    this.container.querySelector<HTMLElement>('#pr-dup-btn')?.addEventListener('click', () => entry.duplicate?.run());

    // Delete
    this.container.querySelector<HTMLElement>('#pr-del-btn')?.addEventListener('click', () => entry.delete?.run());

    // Raw JSON Modal
    const rawBtn = this.container.querySelector('#pr-raw-json-btn') as HTMLElement | null;
    rawBtn?.addEventListener('click', () => this.openRawJson());

    const modeSel = this.container.querySelector('#pr-mode-sel') as HTMLSelectElement | null;
    modeSel?.addEventListener('change', () => {
      this.preview?.setMode(modeSel.value as 'flight' | 'static');
    });

    const fireBtn = this.container.querySelector('#pr-fire-btn') as HTMLElement | null;
    fireBtn?.addEventListener('click', () => {
      this.preview?.triggerFireAnimation();
    });

    const gridChk = this.container.querySelector('#pr-grid-chk') as HTMLInputElement | null;
    gridChk?.addEventListener('change', () => {
      this.preview?.setGridVisible(gridChk.checked);
    });

    const resetCamBtn = this.container.querySelector('#pr-reset-cam-btn') as HTMLElement | null;
    resetCamBtn?.addEventListener('click', () => {
      this.preview?.resetCamera();
    });

    this.bindFormInputs();
  }

  private bindListClicks(): void {
    this.container.querySelectorAll('.pr-list-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.selectedId = (card as HTMLElement).dataset.id ?? null;
        this.render();
      });
    });
  }

  private bindFormInputs(): void {
    if (!this.selectedId) return;
    const p = this.store.entities.projectiles.get(this.selectedId);
    if (!p) return;

    // ID Rename
    const idIn = this.container.querySelector('#pr-id-in') as HTMLInputElement | null;
    idIn?.addEventListener('change', () => {
      const newId = idIn.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      if (newId && newId !== this.selectedId) {
        if (this.store.entities.projectiles.has(newId)) {
          alert(`Projectile ID '${newId}' already exists.`);
          idIn.value = this.selectedId ?? '';
          return;
        }
        const oldId = this.selectedId!;
        const beforeSnap = JSON.parse(JSON.stringify(p)) as ProjectileJSON;
        this.store.entities.projectiles.delete(oldId);
        this.store.entities.projectiles.set(newId, p);
        this.selectedId = newId;
        this.store.pushEntityChange({
          kind: 'projectile',
          entityId: newId,
          previousEntityId: oldId,
          filePath: `Projectiles/${newId}.json`,
          previousFilePath: `Projectiles/${oldId}.json`,
          description: `Rename projectile ${oldId} to ${newId}`,
          before: beforeSnap,
          after: JSON.parse(JSON.stringify(p)) as ProjectileJSON,
        });
        this.render();
      }
    });

    const bindNum = (id: string, apply: (val: number) => void) => {
      const el = this.container.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        apply(Number(el.value));
        this.saveProjectileChanges(`Update ${id}`);
        this.updatePreviewProjectile();
      });
    };

    bindNum('#pr-speed-in', (v) => { p.Speed = Math.max(0.1, v); });
    bindNum('#pr-maxdist-in', (v) => { p.MaxTravelDistance = Math.max(1, Math.round(v)); });
    bindNum('#pr-length-in', (v) => { p.Length = Math.max(0.05, v); });
    bindNum('#pr-thickness-in', (v) => { p.Thickness = Math.max(0.01, v); });

    const lookIn = this.container.querySelector('#pr-look-in') as HTMLInputElement | null;
    lookIn?.addEventListener('change', () => {
      const v = lookIn.value.trim();
      if (v) p.Look = v;
      else delete p.Look;
      this.saveProjectileChanges('Update Look');
      this.updatePreviewProjectile();
    });
    bindNum('#pr-lookscale-in', (v) => {
      if (Number.isFinite(v) && v > 0) p.LookScale = Math.min(10, Math.max(0.05, v));
      else delete p.LookScale;
    });

    const menus: Array<[string, string, boolean]> = [
      ['#pr-speed-in', 'Speed', false], ['#pr-maxdist-in', 'MaxTravelDistance', false], ['#pr-length-in', 'Length', true],
      ['#pr-thickness-in', 'Thickness', true], ['#pr-damage-in', 'Damage', true], ['#pr-dmgb-in', 'DamageBlocks', true],
      ['#pr-penetration-in', 'Penetration', true], ['#pr-maxblocks-in', 'MaximumBlocksCanDestroy', true],
      ['#pr-ric-angle-in', 'RicochetAngle', true], ['#pr-ric-count-in', 'PossibleRicochets', true],
    ];
    for (const [sel, field, optional] of menus) {
      const el = this.container.querySelector(sel) as HTMLInputElement | null;
      if (!el) continue;
      attachFieldMenu({
        schemaType: 'ProjectileJSON', field, schema: this.store.fieldSchema, input: el,
        get: () => (p as Record<string, unknown>)[field],
        ...(optional ? { remove: () => { delete (p as Record<string, unknown>)[field]; this.saveProjectileChanges(`Remove ${field}`); this.updatePreviewProjectile(); } } : {}),
      });
    }

    // Color sync
    const colorPicker = this.container.querySelector('#pr-color-picker') as HTMLInputElement | null;
    const cr = this.container.querySelector('#pr-color-r') as HTMLInputElement | null;
    const cg = this.container.querySelector('#pr-color-g') as HTMLInputElement | null;
    const cb = this.container.querySelector('#pr-color-b') as HTMLInputElement | null;

    const syncColor = (r: number, g: number, b: number) => {
      p.Color = {
        r: Math.min(255, Math.max(0, Math.round(r))),
        g: Math.min(255, Math.max(0, Math.round(g))),
        b: Math.min(255, Math.max(0, Math.round(b))),
      };
      const hex = `#${[p.Color.r, p.Color.g, p.Color.b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
      if (colorPicker) colorPicker.value = hex;
      if (cr) cr.value = String(p.Color.r);
      if (cg) cg.value = String(p.Color.g);
      if (cb) cb.value = String(p.Color.b);
      this.saveProjectileChanges('Update Color');
      this.updatePreviewProjectile();
    };

    colorPicker?.addEventListener('input', () => {
      const hex = colorPicker.value;
      syncColor(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
    });

    [cr, cg, cb].forEach((el) => {
      el?.addEventListener('change', () => {
        syncColor(Number(cr?.value || 0), Number(cg?.value || 0), Number(cb?.value || 0));
      });
    });

    bindNum('#pr-damage-in', (v) => { p.Damage = Math.min(255, Math.max(0, Math.round(v))); });
    bindNum('#pr-dmgb-in', (v) => { p.DamageBlocks = Math.min(255, Math.max(0, Math.round(v))); });
    bindNum('#pr-penetration-in', (v) => { p.Penetration = Math.min(255, Math.max(0, Math.round(v))); });
    bindNum('#pr-maxblocks-in', (v) => { p.MaximumBlocksCanDestroy = Math.min(64, Math.max(1, Math.round(v))); });
    bindNum('#pr-deviation-in', (v) => {
      if (v > 0) p.AfterDestroyBlockDeviation = v;
      else delete p.AfterDestroyBlockDeviation;
    });

    const dropChk = this.container.querySelector('#pr-dropblock-chk') as HTMLInputElement | null;
    dropChk?.addEventListener('change', () => {
      p.DropBlock = dropChk.checked;
      this.saveProjectileChanges('Toggle DropBlock');
    });

    // BreaksOnly (0.1.6)
    const breaksAddIn = this.container.querySelector('#pr-breaks-add-in') as HTMLInputElement | null;
    const appendBreakBlock = (blockId: string) => {
      const trimmed = blockId.trim();
      if (!trimmed) return;
      p.BreaksOnly = p.BreaksOnly ?? [];
      if (!p.BreaksOnly.includes(trimmed)) {
        p.BreaksOnly.push(trimmed);
        this.saveProjectileChanges(`Add BreaksOnly ${trimmed}`);
        this.render();
      }
    };
    this.container.querySelector('#pr-add-breaks-btn')?.addEventListener('click', () => {
      if (breaksAddIn) appendBreakBlock(breaksAddIn.value);
    });
    this.container.querySelector('#pr-pick-breaks-btn')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'block' });
      if (picked) appendBreakBlock(picked);
    });
    this.container.querySelectorAll<HTMLElement>('.pr-del-breaks-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        if (p.BreaksOnly && idx >= 0 && idx < p.BreaksOnly.length) {
          p.BreaksOnly.splice(idx, 1);
          if (p.BreaksOnly.length === 0) delete p.BreaksOnly;
          this.saveProjectileChanges('Remove BreaksOnly entry');
          this.render();
        }
      });
    });

    bindNum('#pr-ric-angle-in', (v) => { p.RicochetAngle = Math.min(90, Math.max(0, v)); });
    bindNum('#pr-ric-count-in', (v) => { p.PossibleRicochets = Math.min(5, Math.max(0, Math.round(v))); });

    const impactChk = this.container.querySelector('#pr-impact-sphere-chk') as HTMLInputElement | null;
    impactChk?.addEventListener('change', () => {
      p.ImpactSphere = impactChk.checked;
      this.saveProjectileChanges('Toggle ImpactSphere');
      this.updatePreviewProjectile();
    });

    bindNum('#pr-impact-radius-in', (v) => {
      p.ImpactExplosionRadius = Math.max(0, v);
      this.updatePreviewProjectile();
    });

    const impactSoundIn = this.container.querySelector('#pr-impact-sound-in') as HTMLInputElement | null;
    impactSoundIn?.addEventListener('change', () => {
      const v = impactSoundIn.value.trim();
      if (v) p.ImpactSound = v;
      else delete p.ImpactSound;
      this.saveProjectileChanges('Update ImpactSound');
    });
    this.container.querySelector('#pr-impact-sound-pick')?.addEventListener('click', async () => {
      const picked = await ItemPickerModal.pick({ store: this.store, targetKind: 'sound' });
      if (picked) {
        p.ImpactSound = picked;
        if (impactSoundIn) impactSoundIn.value = picked;
        this.saveProjectileChanges('Pick ImpactSound');
      }
    });

    // EMP Payload (0.1.6)
    const ensureEmp = (): ProjectileEmpJSON => {
      if (!p.Emp) {
        p.Emp = {
          StunSeconds: 4,
          NetworkMinSeconds: 4,
          NetworkMaxSeconds: 7,
          PlayerPowerDrain: 35,
          PlayerJamSeconds: 4,
        };
      }
      return p.Emp;
    };
    const empChk = this.container.querySelector('#pr-emp-chk') as HTMLInputElement | null;
    empChk?.addEventListener('change', () => {
      if (empChk.checked) ensureEmp();
      else delete p.Emp;
      this.saveProjectileChanges(empChk.checked ? 'Enable EMP payload' : 'Disable EMP payload');
      this.updatePreviewProjectile();
      this.render();
    });
    bindNum('#pr-emp-stun-in', (v) => { ensureEmp().StunSeconds = Math.max(0, v); });
    bindNum('#pr-emp-netmin-in', (v) => { ensureEmp().NetworkMinSeconds = Math.max(0, v); });
    bindNum('#pr-emp-netmax-in', (v) => { ensureEmp().NetworkMaxSeconds = Math.max(0, v); });
    bindNum('#pr-emp-drain-in', (v) => { ensureEmp().PlayerPowerDrain = Math.max(0, v); });
    bindNum('#pr-emp-jam-in', (v) => { ensureEmp().PlayerJamSeconds = Math.max(0, v); });
  }

  private saveProjectileChanges(description: string): void {
    if (!this.selectedId) return;
    const p = this.store.entities.projectiles.get(this.selectedId);
    if (!p) return;

    const filePath = `Projectiles/${this.selectedId}.json`;
    this.store.pushEntityChange({
      kind: 'projectile',
      entityId: this.selectedId,
      filePath,
      description,
      before: JSON.parse(JSON.stringify(p)),
      after: JSON.parse(JSON.stringify(p)),
    });
  }

  /** Opens the raw JSON editor for what the section shows (the Raw JSON button and the ribbon run this). */
  openRawJson(): void {
    if (!this.selectedId) return;
    const p = this.store.entities.projectiles.get(this.selectedId);
    if (!p) return;
    const filePath = `Projectiles/${this.selectedId}.json`;
    const modal = new RawJsonEditorComponent({
      title: filePath,
      filePath,
      initialValue: p,
      onApply: (parsed) => {
        if (parsed && typeof parsed === 'object') {
          this.store.entities.projectiles.set(this.selectedId!, parsed as ProjectileJSON);
          this.saveProjectileChanges(`Raw JSON edit ${filePath}`);
          this.render();
        }
      },
    });
    modal.open();

  }
}
