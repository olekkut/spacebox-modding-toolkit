import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-types';
import {
  categorizeSoundPath,
  normalizeSoundKey,
  detectAudioExtension,
  findSoundUsageReferences,
} from '../../core/sounds';
import { iconSvg } from '../components/icons';
import { escapeHtml } from '../../core/syntax-highlight';
import { linkPropLabels } from '../components/prop-labels';

export function audioMimeForPath(path: string): string {
  const ext = (detectAudioExtension(path) || 'ogg').toLowerCase();
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'mp3') return 'audio/mpeg';
  return 'audio/ogg';
}

const INSTALL_AUDIO_CAT = 'Install Audio (Read-Only)';

export class SoundsPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private selectedCategory = 'All';
  private selectedSoundPath: string | null = null;
  private volume = 1.0;
  private audioElement: HTMLAudioElement | null = null;
  private createdBlobUrls: string[] = [];
  private isPlaying = false;

  private soundIndexRev = 1;
  private cachedIndexSig = '';
  private cachedRecords: Array<{ type: string; id: string; file: string; data: unknown }> = [];
  private cachedMissingRefs: Array<{ key: string; file: string }> = [];

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.ensureInitialData();
    this.unsub = this.store.subscribe((kind) => {
      if (
        kind === 'workspace' ||
        kind === 'block' ||
        kind === 'item' ||
        kind === 'mob' ||
        kind === 'tutorial' ||
        kind === 'sound' ||
        kind === 'resources'
      ) {
        this.soundIndexRev++;
      }
      if (kind === 'sound' || kind === 'workspace' || kind === 'saved' || kind === 'resources') {
        if (this.container.dataset?.hubHidden === '1') return;
        this.render();
      }
    });
  }

  mount(container?: HTMLElement): void {
    if (container) this.container = container;
    this.render();
  }

  ensureInitialData(): void {
    const soundFiles = this.store.entities.soundFiles;
    const installAudio = this.store.listInstallResources('Resources/Audio/');
    const valid =
      this.selectedSoundPath !== null &&
      (soundFiles.has(this.selectedSoundPath) || installAudio.includes(this.selectedSoundPath));
    if (!valid) {
      this.selectedSoundPath = Array.from(soundFiles.keys())[0] ?? installAudio[0] ?? null;
    }
  }

  private getCrossRefIndex(
    soundFiles: Map<string, Uint8Array>,
    installAudioPaths: string[],
  ): {
    records: Array<{ type: string; id: string; file: string; data: unknown }>;
    missingRefs: Array<{ key: string; file: string }>;
  } {
    const sig = [
      this.soundIndexRev,
      this.store.workspace.projects.length,
      this.store.entities.items.size,
      this.store.entities.mobs.size,
      this.store.entities.tutorials.size,
      soundFiles.size,
      installAudioPaths.length,
    ].join(':');

    if (sig === this.cachedIndexSig) {
      return { records: this.cachedRecords, missingRefs: this.cachedMissingRefs };
    }

    const records: Array<{ type: string; id: string; file: string; data: unknown }> = [];
    for (const p of this.store.workspace.projects) {
      records.push({ type: 'block', id: p.meta.blockId, file: `Blocks/${p.meta.blockId}.json`, data: p.meta });
    }
    for (const [id, item] of this.store.entities.items) {
      records.push({ type: 'item', id, file: `Items/${id}.json`, data: item });
    }
    for (const [id, mob] of this.store.entities.mobs) {
      records.push({ type: 'mob', id, file: `Mobs/${id}.json`, data: mob });
    }
    for (const [id, tut] of this.store.entities.tutorials) {
      records.push({ type: 'tutorial', id, file: `Tutorials/${id}.json`, data: tut });
    }

    const availableSoundKeys = new Set<string>();
    for (const p of soundFiles.keys()) {
      availableSoundKeys.add(normalizeSoundKey(p).toLowerCase());
      availableSoundKeys.add(p.split('/').pop()!.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase());
    }
    for (const p of installAudioPaths) {
      availableSoundKeys.add(normalizeSoundKey(p).toLowerCase());
      availableSoundKeys.add(p.split('/').pop()!.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase());
    }
    for (const s of this.store.getAvailableResourceSounds()) {
      availableSoundKeys.add(s.toLowerCase());
    }

    const missingRefs: Array<{ key: string; file: string }> = [];
    for (const r of records) {
      if (!r.data || typeof r.data !== 'object') continue;
      const jsonStr = JSON.stringify(r.data);
      const matches = jsonStr.match(/"([^"]+\.(ogg|wav|mp3))"/gi) || [];
      for (const m of matches) {
        const clean = m.replace(/"/g, '');
        const k = normalizeSoundKey(clean).toLowerCase();
        const base = clean.split('/').pop()!.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase();
        if (!availableSoundKeys.has(k) && !availableSoundKeys.has(base)) {
          missingRefs.push({ key: clean, file: r.file });
        }
      }
    }

    this.cachedIndexSig = sig;
    this.cachedRecords = records;
    this.cachedMissingRefs = missingRefs;
    return { records, missingRefs };
  }

  private resolveSoundBytes(path: string | null): { bytes: Uint8Array | null; readOnly: boolean } {
    if (!path) return { bytes: null, readOnly: false };
    const modBytes = this.store.entities.soundFiles.get(path);
    if (modBytes) return { bytes: modBytes, readOnly: false };
    const installBytes = this.store.getInstallResourceBytes(path);
    if (installBytes) return { bytes: installBytes, readOnly: true };
    return { bytes: null, readOnly: /^resources\//i.test(path) };
  }

  render(): void {
    this.ensureInitialData();
    const soundFiles = this.store.entities.soundFiles;
    const installAudioPaths = this.store.listInstallResources('Resources/Audio/');

    // Categorize mod sound files
    const categoriesMap = new Map<string, string[]>();
    categoriesMap.set('All', []);

    for (const path of soundFiles.keys()) {
      categoriesMap.get('All')!.push(path);
      const cat = categorizeSoundPath(path);
      let list = categoriesMap.get(cat);
      if (!list) {
        list = [];
        categoriesMap.set(cat, list);
      }
      list.push(path);
    }
    categoriesMap.set(INSTALL_AUDIO_CAT, installAudioPaths);

    const availableCategories = Array.from(categoriesMap.keys());
    const showModFiles = this.selectedCategory !== INSTALL_AUDIO_CAT;
    const visibleModFiles = showModFiles
      ? categoriesMap.get(this.selectedCategory) ?? categoriesMap.get('All') ?? []
      : [];
    const showInstallGroup = this.selectedCategory === 'All' || this.selectedCategory === INSTALL_AUDIO_CAT;

    const resolvedSelected = this.resolveSoundBytes(this.selectedSoundPath);
    const selectedFile = resolvedSelected.bytes;
    const selectedReadOnly = resolvedSelected.readOnly;
    const selectedFormat = this.selectedSoundPath ? detectAudioExtension(this.selectedSoundPath) || 'ogg' : 'ogg';
    const selectedCat = this.selectedSoundPath
      ? selectedReadOnly
        ? INSTALL_AUDIO_CAT
        : categorizeSoundPath(this.selectedSoundPath)
      : 'General';
    const is3DPositional =
      selectedCat === 'Blocks' || selectedCat === 'Weapons' || selectedCat === 'Mobs' || selectedCat === 'Drills';
    const soundKey = this.selectedSoundPath ? normalizeSoundKey(this.selectedSoundPath) : '';

    const { records, missingRefs } = this.getCrossRefIndex(soundFiles, installAudioPaths);
    const usages = soundKey ? findSoundUsageReferences(soundKey, records) : [];

    const renderFileRow = (path: string, readOnly: boolean): string => {
      const name = path.split('/').pop() || path;
      const ext = detectAudioExtension(path) || 'ogg';
      const cat = categorizeSoundPath(path);
      const isPos = cat === 'Blocks' || cat === 'Weapons' || cat === 'Mobs' || cat === 'Drills';
      const isSel = path === this.selectedSoundPath;

      return `
        <div class="snd-file-item ${readOnly ? 'snd-install-audio-item' : ''}" data-path="${escapeHtml(path)}" data-readonly="${readOnly ? '1' : '0'}" style="padding:6px 10px;background:${isSel ? 'var(--sel)' : 'var(--panel)'};border:1px solid ${isSel ? 'var(--accent)' : 'var(--line)'};border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span style="color:var(--dim);display:inline-flex;flex-shrink:0;">${iconSvg('fileAudio')}</span>
            <div style="min-width:0;">
              <div style="font-size:11px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(name)}</div>
              <div style="font-size:10px;color:var(--dim);font-family:var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(path)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            ${
              readOnly
                ? `<span class="snd-readonly-badge mono" style="font-size:9.5px;padding:1px 5px;border-radius:2px;background:var(--panel2);border:1px solid var(--line2);color:var(--accent);">${iconSvg('lock', 10)} READ-ONLY</span>`
                : ''
            }
            <span style="font-size:10px;padding:1px 5px;border-radius:2px;background:var(--panel3);color:var(--dim);text-transform:uppercase;font-family:var(--mono);">${escapeHtml(ext)}</span>
            <span style="font-size:10px;padding:1px 5px;border-radius:2px;background:var(--panel2);border:1px solid var(--line2);color:var(--text);">${isPos ? '3D Mono' : 'Stereo'}</span>
          </div>
        </div>
      `;
    };

    const installGroupHtml = showInstallGroup
      ? `
        <div id="snd-install-audio-group" style="margin-top:${visibleModFiles.length > 0 ? '8px' : '0'};border:1px solid var(--line);background:var(--panel);border-radius:2px;">
          <div class="dcc-pane-hdr" style="background:var(--panel2);">
            <span style="display:inline-flex;align-items:center;gap:5px;">${iconSvg('lock', 11)} ${INSTALL_AUDIO_CAT}</span>
            <span class="mono" style="font-size:10px;color:var(--dim);">${escapeHtml(installAudioPaths.length)} files (not exported)</span>
          </div>
          ${
            installAudioPaths.length > 0
              ? `<div style="padding:4px;display:flex;flex-direction:column;gap:2px;">${installAudioPaths.map((p) => renderFileRow(p, true)).join('')}</div>`
              : `<div id="snd-install-audio-empty" style="padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dim);">
                   <span>Link Spacebox <code>Resources/Audio/</code> or load the online resource pack to preview built-in game sounds.</span>
                   <div style="display:flex;gap:6px;">
                     <button type="button" id="snd-link-resources-btn" class="dcc-icon-btn" style="padding:3px 8px;font-size:11px;">${iconSvg('folderOpen', 11)} Link Resources</button>
                     <button type="button" id="snd-load-online-resources-btn" class="dcc-icon-btn" style="padding:3px 8px;font-size:11px;">${iconSvg('download', 11)} Load Online Resources</button>
                   </div>
                 </div>`
          }
        </div>
      `
      : '';

    this.container.innerHTML = `
      <div class="sounds-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);overflow:hidden;">
        <!-- Top Toolbar -->
        <div class="snd-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">Sounds Browser &amp; Audio Engine</span>
            <span style="font-size:11px;color:var(--dim);">${escapeHtml(soundFiles.size)} mod audio, ${escapeHtml(installAudioPaths.length)} install audio</span>
          </div>
          <div style="display:flex;gap:6px;">
            <label style="padding:3px 10px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);cursor:pointer;font-size:11px;display:inline-flex;align-items:center;gap:4px;">
              + Import Audio
              <input type="file" id="snd-import-file" accept="audio/ogg,audio/wav,audio/mpeg" style="display:none;" />
            </label>
          </div>
        </div>

        ${
          missingRefs.length > 0
            ? `
          <div id="snd-missing-alert" style="background:#3a1818;color:#f5b7b1;padding:6px 12px;font-size:11px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--bad);">
            <span>[!] <strong>Missing Audio References:</strong> ${escapeHtml(missingRefs.length)} missing file(s) referenced in GameSet</span>
          </div>
        `
            : ''
        }

        <!-- 3-Column Stage Layout -->
        <div class="snd-stage" style="flex:1;overflow:hidden;display:grid;grid-template-columns:200px 1fr 320px;background:var(--bg);">
          <!-- Left Column: Category Sidebar -->
          <div class="snd-categories dcc-pane" style="border-right:1px solid var(--line);background:var(--panel);">
            <div class="dcc-pane-hdr"><span>Categories</span></div>
            <div style="overflow-y:auto;padding:4px;display:flex;flex-direction:column;gap:1px;flex:1;">
              ${availableCategories
                .map((cat) => {
                  const cnt =
                    cat === 'All'
                      ? (categoriesMap.get('All')?.length ?? 0) + installAudioPaths.length
                      : categoriesMap.get(cat)?.length ?? 0;
                  return `
                <div class="snd-cat-item dcc-tree-row ${cat === this.selectedCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}" style="padding:4px 8px;border-radius:0;font-size:11px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;background:${cat === this.selectedCategory ? 'var(--sel)' : 'transparent'};color:${cat === this.selectedCategory ? 'var(--text)' : 'var(--dim)'};border-left:2px solid ${cat === this.selectedCategory ? 'var(--accent)' : 'transparent'};">
                  <span>${escapeHtml(cat)}</span>
                  <span class="badge" style="font-size:10px;background:var(--bg);padding:1px 5px;border-radius:2px;color:var(--dim);font-family:var(--mono);">${cnt}</span>
                </div>
              `;
                })
                .join('')}
            </div>
          </div>

          <!-- Center Column: Audio File List & Player -->
          <div class="snd-center dcc-pane" style="display:flex;flex-direction:column;overflow:hidden;border-right:1px solid var(--line);background:var(--bg);">
            <div class="dcc-pane-hdr"><span>Audio Files (${visibleModFiles.length + (showInstallGroup ? installAudioPaths.length : 0)})</span></div>
            <!-- File List Table -->
            <div id="snd-file-list" style="flex:1;overflow-y:auto;padding:4px;display:flex;flex-direction:column;gap:2px;">
              ${visibleModFiles.map((path) => renderFileRow(path, false)).join('')}
              ${installGroupHtml}
            </div>

            <!-- Integrated Audio Player Controls -->
            <div class="snd-player" style="padding:8px 12px;border-top:1px solid var(--line);background:var(--panel2);display:flex;align-items:center;justify-content:space-between;gap:14px;">
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" id="snd-play-btn" style="padding:4px 12px;background:var(--panel3);border:1px solid var(--accent);border-radius:2px;color:var(--text);font-weight:600;font-size:11px;cursor:pointer;display:flex;align-items:center;gap:6px;">
                  Play
                </button>
                <button type="button" id="snd-pause-btn" style="padding:4px 10px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;">
                  Pause
                </button>
                <button type="button" id="snd-stop-btn" style="padding:4px 10px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;">
                  Stop
                </button>
              </div>

              <!-- Volume Control Slider -->
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:11px;color:var(--dim);">Volume</span>
                <input type="range" id="snd-volume-slider" min="0" max="100" value="${Math.round(this.volume * 100)}" style="width:110px;cursor:pointer;" />
                <span id="snd-volume-display" style="font-size:11px;color:var(--text);width:32px;font-family:var(--mono);">${Math.round(this.volume * 100)}%</span>
              </div>
            </div>
          </div>

          <!-- Right Column: Sound Properties & Cross-Reference Usages -->
          <div class="snd-inspector dcc-pane" style="background:var(--panel);overflow-y:auto;display:flex;flex-direction:column;">
            <div class="dcc-pane-hdr"><span>Audio Inspector</span></div>
            <div class="dcc-sec">
              <div class="dcc-sec-hdr"><span class="chev">▾</span><span>Audio Properties</span></div>
              <div class="dcc-sec-body">
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Sound Key</label>
                  <div class="dcc-prop-val"><span id="snd-key-display" style="color:var(--accent);font-weight:600;font-family:var(--mono);font-size:11px;">${escapeHtml(soundKey || 'none')}</span></div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Format</label>
                  <div class="dcc-prop-val"><span style="color:var(--text);text-transform:uppercase;font-family:var(--mono);font-size:11px;">${escapeHtml(selectedFormat)}</span></div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Category</label>
                  <div class="dcc-prop-val"><span style="color:var(--text);font-size:11px;">${escapeHtml(selectedCat)}</span></div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">Audio Type</label>
                  <div class="dcc-prop-val"><span style="color:var(--text);font-weight:600;font-size:11px;">${is3DPositional ? 'In-world 3D (Mono)' : 'UI/Ambient (Stereo)'}</span></div>
                </div>
                <div class="dcc-prop-row">
                  <label class="dcc-prop-label">File Size</label>
                  <div class="dcc-prop-val"><span style="color:var(--text);font-family:var(--mono);font-size:11px;">${selectedFile ? `${selectedFile.byteLength} bytes` : '0 bytes'}</span></div>
                </div>
                ${
                  selectedReadOnly
                    ? `<div style="padding:4px 8px;font-size:10.5px;color:var(--dim);">Read-only game file: you can play it for reference, and mod exports leave it out.</div>`
                    : ''
                }
                <div style="padding:6px 8px;">
                  <button type="button" id="snd-copy-key-btn" title="Copy the sound key to the clipboard" style="width:100%;padding:4px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;">
                    ${iconSvg('copy')} <span class="snd-copy-lbl">Copy Sound Key</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Cross-Reference AST Usages -->
            <div class="dcc-sec" style="flex:1;display:flex;flex-direction:column;">
              <div class="dcc-sec-hdr">
                <span class="chev">▾</span>
                <span>Referenced In GameSet</span>
                <span class="badge" style="margin-left:auto;background:var(--bg);padding:1px 5px;border-radius:2px;font-size:10px;color:var(--dim);font-family:var(--mono);">${escapeHtml(usages.length)} usages</span>
              </div>
              <div id="snd-usages-list" class="dcc-sec-body" style="padding:6px 8px;display:flex;flex-direction:column;gap:4px;overflow-y:auto;">
                ${
                  usages.length === 0
                    ? `<div style="font-size:11px;color:var(--dim);padding:6px 0;">No active JSON references found for this sound key.</div>`
                    : usages
                        .map(
                          (u) => `
                  <div style="padding:5px 8px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;font-size:11px;">
                    <div style="color:var(--text);font-weight:600;">[${escapeHtml(u.entityType.toUpperCase())}] ${escapeHtml(u.entityId)}</div>
                    <div style="color:var(--dim);font-size:10px;font-family:var(--mono);">${escapeHtml(u.property)} (${escapeHtml(u.filePath)})</div>
                  </div>
                `,
                        )
                        .join('')
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.attachEventListeners();
    linkPropLabels(this.container);
  }

  private attachEventListeners(): void {
    // Category items
    const catItems = this.container.querySelectorAll('.snd-cat-item');
    catItems.forEach((item) => {
      item.addEventListener('click', () => {
        this.selectedCategory = (item as HTMLElement).dataset.cat || 'All';
        this.render();
      });
    });

    // File items
    const fileItems = this.container.querySelectorAll('.snd-file-item');
    fileItems.forEach((item) => {
      item.addEventListener('click', () => {
        this.selectedSoundPath = (item as HTMLElement).dataset.path || null;
        this.render();
        // A single click also plays the file.
        this.playSelectedAudio();
      });
    });

    // Link / Load Online Resources triggers
    const linkBtn = this.container.querySelector('#snd-link-resources-btn');
    linkBtn?.addEventListener('click', () => {
      void this.store
        .linkInstallResourcesFolder()
        .then((msg) => {
          this.soundIndexRev++;
          this.callbacks?.onStatus(msg);
          this.render();
        })
        .catch((err: unknown) => {
          if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') return;
          this.callbacks?.onError(err instanceof Error ? err.message : String(err));
        });
    });

    const loadOnlineBtn = this.container.querySelector('#snd-load-online-resources-btn');
    loadOnlineBtn?.addEventListener('click', () => {
      void this.store
        .loadOnlineResourcesPack('full')
        .then((count) => {
          this.soundIndexRev++;
          this.callbacks?.onStatus(`Loaded ${count} online install resource files`);
          this.render();
        })
        .catch((err: unknown) => {
          this.callbacks?.onError(err instanceof Error ? err.message : String(err));
        });
    });

    // Audio Playback Player
    const playBtn = this.container.querySelector('#snd-play-btn');
    playBtn?.addEventListener('click', () => {
      this.playSelectedAudio();
    });

    const pauseBtn = this.container.querySelector('#snd-pause-btn');
    pauseBtn?.addEventListener('click', () => {
      this.pauseAudio();
    });

    const stopBtn = this.container.querySelector('#snd-stop-btn');
    stopBtn?.addEventListener('click', () => {
      this.stopAudio();
    });

    // Volume Slider
    const volSlider = this.container.querySelector('#snd-volume-slider') as HTMLInputElement | null;
    const volDisplay = this.container.querySelector('#snd-volume-display') as HTMLElement | null;
    volSlider?.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, parseInt(volSlider.value, 10) || 0));
      this.volume = v / 100;
      if (volDisplay) volDisplay.textContent = `${v}%`;
      if (this.audioElement) {
        this.audioElement.volume = this.volume;
      }
    });

    // Copy Sound Key
    const copyBtn = this.container.querySelector('#snd-copy-key-btn');
    copyBtn?.addEventListener('click', () => {
      if (this.selectedSoundPath) {
        const key = normalizeSoundKey(this.selectedSoundPath);
        const lbl = copyBtn.querySelector<HTMLElement>('.snd-copy-lbl');
        const flash = (msg: string) => {
          if (!lbl) return;
          lbl.textContent = msg;
          setTimeout(() => { lbl.textContent = 'Copy Sound Key'; }, 1500);
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard.writeText(key).then(
            () => flash('Copied'),
            () => flash('Clipboard blocked'),
          );
        } else {
          flash('Clipboard unavailable');
        }
      }
    });

    // Import Audio
    const importInput = this.container.querySelector('#snd-import-file') as HTMLInputElement | null;
    importInput?.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      importInput.value = ''; // so picking the same file again still fires change
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const destPath = `Sounds/${file.name}`;
        this.selectedSoundPath = destPath;
        this.store.setSoundFile(destPath, bytes);
      }
    });
  }

  private playSelectedAudio(): void {
    if (!this.selectedSoundPath) return;
    const { bytes } = this.resolveSoundBytes(this.selectedSoundPath);
    if (!bytes) return;

    const mime = audioMimeForPath(this.selectedSoundPath);

    try {
      const winAudio =
        typeof window !== 'undefined'
          ? (window as unknown as { Audio?: new () => HTMLAudioElement }).Audio
          : undefined;
      const globalAudio = (globalThis as unknown as { Audio?: new () => HTMLAudioElement }).Audio;
      const AudioConstructor = winAudio ?? globalAudio;
      if (AudioConstructor) {
        this.stopAudio();
        const audio = new AudioConstructor();
        audio.volume = this.volume;
        const blobUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
        this.createdBlobUrls.push(blobUrl);
        audio.src = blobUrl;
        void audio.play?.();
        this.audioElement = audio;
        this.isPlaying = true;
      }
    } catch {
      // Gracefully handle unsupported audio environments in headless Vitest
    }
  }

  private pauseAudio(): void {
    if (this.audioElement && typeof this.audioElement.pause === 'function') {
      this.audioElement.pause();
      this.isPlaying = false;
    }
  }

  private revokeCreatedBlobUrls(): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of this.createdBlobUrls) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    }
    this.createdBlobUrls = [];
  }

  private stopAudio(): void {
    if (this.audioElement) {
      if (typeof this.audioElement.pause === 'function') {
        this.audioElement.pause();
      }
      this.audioElement.currentTime = 0;
      this.audioElement = null;
      this.isPlaying = false;
    }
    this.revokeCreatedBlobUrls();
  }

  unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.stopAudio();
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }
}
