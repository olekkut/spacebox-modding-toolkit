// Clean-room DCC Migration Preview Diff Modal & One-Click 0.1.5.1 -> 0.1.6 Migration UI
// with structured before/after diff inspection, warning callouts, and post-apply Undo support.

import type { StudioStore } from '../studio-store';
import {
  previewMigration,
  type MigrationChange,
  type MigrationPreview,
} from '../../schema/migrator';
import { getVersionProfile, type SpaceboxVersionId } from '../../schema/versions';
import { escapeHtml } from '../../core/syntax-highlight';
import { iconSvg } from './icons';

type MigrationChangeKind = MigrationChange['kind'];

export interface MigrationApplyResult {
  applied: boolean;
  changes: MigrationChange[];
  warnings: string[];
}

export type MigratableStore = StudioStore & {
  previewActiveMigration?: (to?: SpaceboxVersionId) => MigrationPreview;
  applyActiveMigration?: (to?: SpaceboxVersionId) => MigrationApplyResult;
};

export interface MigrationModalOptions {
  toVersion?: SpaceboxVersionId;
  onStatus?: (message: string) => void;
  onApplied?: (result: MigrationApplyResult) => void;
  onUndone?: () => void;
  onClose?: () => void;
}

export interface MigrationModalHandle {
  readonly el: HTMLElement;
  close: () => void;
  destroy: () => void;
}

let activeModalCleanup: (() => void) | null = null;

/**
 * Computes a migration preview from `store.targetVersion` to `toVersion`, preferring
 * `store.previewActiveMigration` when present and falling back to pure `previewMigration`.
 */
export function computeStoreMigrationPreview(
  store: MigratableStore,
  toVersion: SpaceboxVersionId = '0.1.6',
): MigrationPreview {
  if (typeof store.previewActiveMigration === 'function') {
    return store.previewActiveMigration(toVersion);
  }
  return previewMigration(store.getValidationInput(), store.targetVersion, toVersion);
}

function formatMigrationValue(value: unknown): string {
  if (value === undefined) return '(unset)';
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const raw = JSON.stringify(value);
    if (!raw) return String(value);
    return raw.length > 96 ? `${raw.slice(0, 93)}...` : raw;
  } catch {
    return String(value);
  }
}

function kindMeta(kind: MigrationChangeKind): { label: string; cls: string } {
  switch (kind) {
    case 'rename-id':
      return { label: 'RENAME', cls: 'mig-kind-rename' };
    case 'update-field':
      return { label: 'UPDATE', cls: 'mig-kind-update' };
    case 'add-field':
      return { label: 'ADD', cls: 'mig-kind-add' };
    case 'remove-field':
      return { label: 'REMOVE', cls: 'mig-kind-remove' };
    case 'notice':
    default:
      return { label: 'NOTICE', cls: 'mig-kind-notice' };
  }
}

function renderValueDiffHtml(change: MigrationChange): string {
  const hasFrom = change.fromValue !== undefined;
  const hasTo = change.toValue !== undefined;
  if (!hasFrom && !hasTo) return '';

  if (change.kind === 'add-field' && !hasFrom && hasTo) {
    return `<div class="mig-diff-vals">
      <span class="mig-val-op">+</span>
      <code class="mig-val-to">${escapeHtml(formatMigrationValue(change.toValue))}</code>
    </div>`;
  }
  if (change.kind === 'remove-field' && hasFrom && !hasTo) {
    return `<div class="mig-diff-vals">
      <span class="mig-val-op">-</span>
      <code class="mig-val-from">${escapeHtml(formatMigrationValue(change.fromValue))}</code>
    </div>`;
  }
  return `<div class="mig-diff-vals">
    <code class="mig-val-from">${escapeHtml(formatMigrationValue(change.fromValue))}</code>
    <span class="mig-val-arrow">-&gt;</span>
    <code class="mig-val-to">${escapeHtml(formatMigrationValue(change.toValue))}</code>
  </div>`;
}

function renderChangeRowHtml(change: MigrationChange, index: number): string {
  const km = kindMeta(change.kind);
  const entityLabel = String(change.entityType || 'entity').toUpperCase();
  const targetPath = change.field ? `${change.entityId}.${change.field}` : change.entityId;
  return `<div class="mig-diff-row" data-change-index="${index}" data-change-kind="${escapeHtml(change.kind)}" data-entity-type="${escapeHtml(String(change.entityType))}" data-entity-id="${escapeHtml(change.entityId)}">
    <div class="mig-diff-row-top">
      <span class="mig-kind-badge ${escapeHtml(km.cls)}">${escapeHtml(km.label)}</span>
      <span class="mig-entity-badge">${escapeHtml(entityLabel)}</span>
      <code class="mig-target-path">${escapeHtml(targetPath)}</code>
    </div>
    ${renderValueDiffHtml(change)}
    <div class="mig-diff-desc">${escapeHtml(change.description)}</div>
  </div>`;
}

export function openMigrationModal(
  store: MigratableStore,
  opts: MigrationModalOptions = {},
): MigrationModalHandle {
  if (activeModalCleanup) {
    activeModalCleanup();
    activeModalCleanup = null;
  }
  const existing = document.querySelector('#app-migration-modal');
  if (existing) existing.remove();

  const toVersion: SpaceboxVersionId = opts.toVersion ?? '0.1.6';
  const toProfile = getVersionProfile(toVersion);
  const initialFromVersion = store.targetVersion;

  let appliedResult: MigrationApplyResult | null = null;
  let revertedNotice = false;
  let destroyed = false;
  let standaloneRestore: {
    prevTargetVersion: SpaceboxVersionId;
    hadMinBase: boolean;
    prevMinBase: unknown;
  } | null = null;

  const overlay = document.createElement('div');
  overlay.id = 'app-migration-modal';
  overlay.className = 'st-modal show mig-modal-overlay';
  if (typeof overlay.setAttribute === 'function') {
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'mig-modal-title');
  }
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2800;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,11,14,0.76);';

  const close = (): void => {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('keydown', onKeyDown);
    if (activeModalCleanup === close) {
      activeModalCleanup = null;
    }
    overlay.remove();
    opts.onClose?.();
  };

  activeModalCleanup = close;

  const handleApply = (): void => {
    const preview = computeStoreMigrationPreview(store, toVersion);
    if (!preview.supported) return;

    revertedNotice = false;
    let result: MigrationApplyResult;
    if (typeof store.applyActiveMigration === 'function') {
      standaloneRestore = null;
      result = store.applyActiveMigration(toVersion);
    } else {
      const cfg =
        store.workspace.config && typeof store.workspace.config === 'object'
          ? (store.workspace.config as Record<string, unknown>)
          : null;
      standaloneRestore = {
        prevTargetVersion: store.targetVersion,
        hadMinBase: Boolean(cfg && Object.prototype.hasOwnProperty.call(cfg, 'MinBaseVersion')),
        prevMinBase: cfg ? cfg.MinBaseVersion : undefined,
      };
      store.setTargetVersion(toVersion);
      result = {
        applied: true,
        changes: preview.changes,
        warnings: preview.warnings,
      };
    }

    if (!result.applied) {
      opts.onStatus?.(`Spacebox ${toVersion} migration was not applied`);
      renderModal();
      return;
    }

    appliedResult = result;
    const summaryMsg = `Migrated mod to ${toProfile.label} (${result.changes.length} change${result.changes.length === 1 ? '' : 's'})`;
    opts.onStatus?.(summaryMsg);
    opts.onApplied?.(result);
    renderModal();
  };

  const handleUndo = (): void => {
    const undone = store.undo();
    if (!undone && typeof store.applyActiveMigration !== 'function' && standaloneRestore) {
      store.setTargetVersion(standaloneRestore.prevTargetVersion);
      if (store.workspace.config && typeof store.workspace.config === 'object') {
        const cfg = store.workspace.config as Record<string, unknown>;
        if (standaloneRestore.hadMinBase) {
          cfg.MinBaseVersion = standaloneRestore.prevMinBase;
        } else {
          delete cfg.MinBaseVersion;
        }
      }
      store.notify('workspace');
    }
    standaloneRestore = null;
    appliedResult = null;
    revertedNotice = true;
    opts.onStatus?.(`Reverted ${toProfile.label} migration`);
    opts.onUndone?.();
    renderModal();
  };

  const renderModal = (): void => {
    const livePreview = computeStoreMigrationPreview(store, toVersion);
    const displayChanges = appliedResult ? appliedResult.changes : livePreview.changes;
    const displayWarnings = appliedResult ? appliedResult.warnings : livePreview.warnings;
    const fromVer = appliedResult ? initialFromVersion : livePreview.from;
    const modTitle = store.workspace.modName || store.workspace.modId || 'Active Mod';

    let renameCount = 0;
    let updateCount = 0;
    let addCount = 0;
    let removeCount = 0;
    let noticeCount = 0;
    for (const c of displayChanges) {
      if (c.kind === 'rename-id') renameCount++;
      else if (c.kind === 'update-field') updateCount++;
      else if (c.kind === 'add-field') addCount++;
      else if (c.kind === 'remove-field') removeCount++;
      else noticeCount++;
    }

    const breakdownPills: string[] = [];
    if (updateCount > 0) breakdownPills.push(`<span class="mig-stat-pill">${updateCount} update${updateCount === 1 ? '' : 's'}</span>`);
    if (addCount > 0) breakdownPills.push(`<span class="mig-stat-pill">${addCount} added</span>`);
    if (renameCount > 0) breakdownPills.push(`<span class="mig-stat-pill">${renameCount} renamed</span>`);
    if (removeCount > 0) breakdownPills.push(`<span class="mig-stat-pill">${removeCount} removed</span>`);
    if (noticeCount > 0) breakdownPills.push(`<span class="mig-stat-pill">${noticeCount} notice${noticeCount === 1 ? '' : 's'}</span>`);

    const bannerHtml = appliedResult
      ? `<div id="mig-applied-banner" class="mig-banner mig-banner-ok">
          <div class="mig-banner-text">
            <strong>Migration Applied:</strong> Updated <span>${escapeHtml(modTitle)}</span> to ${escapeHtml(toProfile.label)} (${escapeHtml(displayChanges.length)} change${displayChanges.length === 1 ? '' : 's'}).
          </div>
          <button type="button" id="mig-undo-banner-btn" class="mig-btn-undo" data-mig-action="undo">
            ${iconSvg('undo', 12)} <span>Undo Migration</span>
          </button>
        </div>`
      : revertedNotice
        ? `<div id="mig-reverted-banner" class="mig-banner mig-banner-info">
            <div class="mig-banner-text">
              <strong>Migration Undone:</strong> Restored workspace state to Spacebox ${escapeHtml(store.targetVersion)}.
            </div>
          </div>`
        : '';

    const warningsHtml =
      displayWarnings.length > 0
        ? `<div id="mig-warnings-box" class="mig-warnings-box">
            <div class="mig-warnings-hdr">
              ${iconSvg('warning', 12)}
              <span>Migration Warnings (${escapeHtml(displayWarnings.length)})</span>
            </div>
            <ul id="mig-warnings-list" class="mig-warnings-list">
              ${displayWarnings.map((w) => `<li class="mig-warning-item">${escapeHtml(w)}</li>`).join('')}
            </ul>
          </div>`
        : '';

    const diffBodyHtml =
      !appliedResult && !livePreview.supported
        ? `<div id="mig-unsupported-note" class="mig-empty-state">
            Workspace currently targets <code>${escapeHtml(livePreview.from)}</code>. One-click migration to <code>${escapeHtml(toVersion)}</code> applies to Spacebox <code>0.1.5.1</code> mods.
          </div>`
        : displayChanges.length === 0
          ? `<div id="mig-empty-diff" class="mig-empty-state">
              No breaking block, item, mob, or projectile rewrites needed. Migrating updates the workspace target schema profile to <code>${escapeHtml(toVersion)}</code> while preserving all custom fields.
            </div>`
          : `<div id="mig-diff-list" class="mig-diff-list">
              ${displayChanges.map((c, idx) => renderChangeRowHtml(c, idx)).join('')}
            </div>`;

    const footerHtml = appliedResult
      ? `<div class="mig-footer-note">Full pre-migration snapshot is saved on the undo stack.</div>
         <div class="mig-footer-actions">
           <button type="button" id="mig-undo-btn" class="mig-btn-undo" data-mig-action="undo">
             ${iconSvg('undo', 12)} <span>Undo Migration</span>
           </button>
           <button type="button" id="mig-done-btn" class="primary" data-mig-action="done">
             <span>Done</span>
           </button>
         </div>`
      : `<div class="mig-footer-note">Custom JSON properties and assets are preserved losslessly.</div>
         <div class="mig-footer-actions">
           <button type="button" id="mig-cancel-btn" data-mig-action="cancel">
             <span>Cancel</span>
           </button>
           <button type="button" id="mig-apply-btn" class="primary" data-mig-action="apply" ${livePreview.supported ? '' : 'disabled'}>
             ${iconSvg('refresh', 12)} <span>Migrate Mod to Spacebox ${escapeHtml(toVersion)}</span>
           </button>
         </div>`;

    overlay.innerHTML = `
      <div class="mig-modal-dialog" data-mig-state="${appliedResult ? 'applied' : 'preview'}">
        <div id="mig-modal-header" class="mig-modal-hdr">
          <div class="mig-modal-title-wrap">
            ${iconSvg('compare', 14)}
            <strong id="mig-modal-title">Migrate Mod to Spacebox ${escapeHtml(toVersion)}</strong>
            <span class="mig-mod-name-pill">${escapeHtml(modTitle)}</span>
          </div>
          <div class="mig-modal-hdr-right">
            <span id="mig-version-pill" class="mig-ver-pill">${escapeHtml(fromVer)} -&gt; ${escapeHtml(toVersion)}</span>
            <button type="button" id="mig-modal-close" class="mig-close-btn" data-mig-action="close" title="Close (Esc)" aria-label="Close">&times;</button>
          </div>
        </div>

        <div id="mig-summary-strip" class="mig-summary-strip">
          <span class="mig-summary-main">
            <strong id="mig-change-count">${escapeHtml(displayChanges.length)}</strong> planned change${displayChanges.length === 1 ? '' : 's'}
          </span>
          ${breakdownPills.join('')}
          <span class="mig-summary-spacer"></span>
          <span class="mig-stat-pill ${displayWarnings.length > 0 ? 'mig-stat-warn' : 'mig-stat-ok'}" id="mig-warning-count">
            ${escapeHtml(displayWarnings.length)} warning${displayWarnings.length === 1 ? '' : 's'}
          </span>
        </div>

        <div class="mig-modal-body">
          ${bannerHtml}
          ${warningsHtml}
          ${diffBodyHtml}
        </div>

        <div class="mig-modal-footer">
          ${footerHtml}
        </div>
      </div>
    `;

    overlay.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      const act = btn.dataset.migAction;
      if (!act) return;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (act === 'close' || act === 'cancel' || act === 'done') {
          close();
        } else if (act === 'apply') {
          handleApply();
        } else if (act === 'undo') {
          handleUndo();
        }
      });
    });
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault?.();
      e.stopPropagation?.();
      close();
    }
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.addEventListener('keydown', onKeyDown);
  window.addEventListener('keydown', onKeyDown);

  renderModal();
  document.body.appendChild(overlay);

  return {
    el: overlay,
    close,
    destroy: close,
  };
}
