import { StudioStore } from '../studio-store';
import type { ModHubCallbacks } from '../mod-hub-panel';
import {
  categorizeSoundPath,
  normalizeSoundKey,
  detectAudioExtension,
  findSoundUsageReferences,
} from '../../core/sounds';
import { iconSvg } from '../components/icons';
import { escapeHtml } from '../../core/syntax-highlight';

export class SoundsPanel {
  private container: HTMLElement;
  private store: StudioStore;
  private callbacks?: ModHubCallbacks;
  private unsub: (() => void) | null = null;
  private selectedCategory = 'All';
  private selectedSoundPath: string | null = null;
  private volume = 1.0;
  private audioElement: HTMLAudioElement | any = null;
  private createdBlobUrls: string[] = [];
  private isPlaying = false;

  constructor(container: HTMLElement, store: StudioStore, callbacks?: ModHubCallbacks) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.ensureInitialData();
    this.unsub = this.store.subscribe((kind) => {
      if (kind === 'sound' || kind === 'workspace' || kind === 'saved') {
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
    if (!this.selectedSoundPath || !soundFiles.has(this.selectedSoundPath)) {
      this.selectedSoundPath = Array.from(soundFiles.keys())[0] ?? null;
    }
  }

  render(): void {
    this.ensureInitialData();
    const soundFiles = this.store.entities.soundFiles;

    // Categorize files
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

    const availableCategories = Array.from(categoriesMap.keys());
    const visibleFiles = categoriesMap.get(this.selectedCategory) ?? categoriesMap.get('All') ?? [];

    const selectedFile = this.selectedSoundPath ? soundFiles.get(this.selectedSoundPath) : null;
    const selectedFormat = this.selectedSoundPath ? detectAudioExtension(this.selectedSoundPath) || 'ogg' : 'ogg';
    const selectedCat = this.selectedSoundPath ? categorizeSoundPath(this.selectedSoundPath) : 'General';
    const is3DPositional = selectedCat === 'Blocks' || selectedCat === 'Weapons' || selectedCat === 'Mobs' || selectedCat === 'Drills';
    const soundKey = this.selectedSoundPath ? normalizeSoundKey(this.selectedSoundPath) : '';

    // Find cross references across workspace & entities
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

    const usages = soundKey ? findSoundUsageReferences(soundKey, records) : [];

    // Find missing audio references
    const availableSoundKeys = new Set<string>();
    for (const p of soundFiles.keys()) {
      availableSoundKeys.add(normalizeSoundKey(p).toLowerCase());
      availableSoundKeys.add(p.split('/').pop()!.replace(/\.(ogg|wav|mp3)$/i, '').toLowerCase());
    }

    const missingRefs: { key: string; file: string }[] = [];
    // Collect all referenced sounds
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

    this.container.innerHTML = `
      <div class="sounds-panel-wrap" style="display:flex;flex-direction:column;height:100%;background:var(--bg);color:var(--text);font-family:var(--font);overflow:hidden;">
        <!-- Top Toolbar -->
        <div class="snd-topbar" style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--line);background:var(--panel2);min-height:28px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="font-size:11px;font-weight:700;color:var(--text);text-transform:uppercase;letter-spacing:0.05em;">Sounds Browser & Audio Engine</span>
            <span style="font-size:11px;color:var(--dim);">${soundFiles.size} audio files indexed</span>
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
            <span>[!] <strong>Missing Audio References:</strong> ${missingRefs.length} missing file(s) referenced in GameSet</span>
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
                .map(
                  (cat) => `
                <div class="snd-cat-item dcc-tree-row ${cat === this.selectedCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}" style="padding:4px 8px;border-radius:0;font-size:11px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;background:${cat === this.selectedCategory ? 'var(--sel)' : 'transparent'};color:${cat === this.selectedCategory ? 'var(--text)' : 'var(--dim)'};border-left:2px solid ${cat === this.selectedCategory ? 'var(--accent)' : 'transparent'};">
                  <span>${escapeHtml(cat)}</span>
                  <span class="badge" style="font-size:10px;background:var(--bg);padding:1px 5px;border-radius:2px;color:var(--dim);font-family:var(--mono);">${categoriesMap.get(cat)?.length ?? 0}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <!-- Center Column: Audio File List & Player -->
          <div class="snd-center dcc-pane" style="display:flex;flex-direction:column;overflow:hidden;border-right:1px solid var(--line);background:var(--bg);">
            <div class="dcc-pane-hdr"><span>Audio Files (${visibleFiles.length})</span></div>
            <!-- File List Table -->
            <div id="snd-file-list" style="flex:1;overflow-y:auto;padding:4px;display:flex;flex-direction:column;gap:2px;">
              ${visibleFiles
                .map((path) => {
                  const name = path.split('/').pop() || path;
                  const ext = detectAudioExtension(path) || 'ogg';
                  const cat = categorizeSoundPath(path);
                  const isPos = cat === 'Blocks' || cat === 'Weapons' || cat === 'Mobs' || cat === 'Drills';
                  const isSel = path === this.selectedSoundPath;

                  return `
                  <div class="snd-file-item" data-path="${escapeHtml(path)}" style="padding:6px 10px;background:${isSel ? 'var(--sel)' : 'var(--panel)'};border:1px solid ${isSel ? 'var(--accent)' : 'var(--line)'};border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                    <div style="display:flex;align-items:center;gap:8px;">
                      <span style="color:var(--dim);display:inline-flex;">${iconSvg('fileAudio')}</span>
                      <div>
                        <div style="font-size:11px;font-weight:600;color:var(--text);">${escapeHtml(name)}</div>
                        <div style="font-size:10px;color:var(--dim);font-family:var(--mono);">${escapeHtml(path)}</div>
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span style="font-size:10px;padding:1px 5px;border-radius:2px;background:var(--panel3);color:var(--dim);text-transform:uppercase;font-family:var(--mono);">${escapeHtml(ext)}</span>
                      <span style="font-size:10px;padding:1px 5px;border-radius:2px;background:var(--panel2);border:1px solid var(--line2);color:var(--text);">${isPos ? '3D Mono' : 'Stereo'}</span>
                    </div>
                  </div>
                `;
                })
                .join('')}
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
                <div style="padding:6px 8px;">
                  <button type="button" id="snd-copy-key-btn" style="width:100%;padding:4px 8px;background:var(--panel3);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:11px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;">
                    ${iconSvg('copy')} Copy Sound Key
                  </button>
                </div>
              </div>
            </div>

            <!-- Cross-Reference AST Usages -->
            <div class="dcc-sec" style="flex:1;display:flex;flex-direction:column;">
              <div class="dcc-sec-hdr">
                <span class="chev">▾</span>
                <span>Referenced In GameSet</span>
                <span class="badge" style="margin-left:auto;background:var(--bg);padding:1px 5px;border-radius:2px;font-size:10px;color:var(--dim);font-family:var(--mono);">${usages.length} usages</span>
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
                `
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
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          navigator.clipboard.writeText(key);
        }
      }
    });

    // Import Audio
    const importInput = this.container.querySelector('#snd-import-file') as HTMLInputElement | null;
    importInput?.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const destPath = `Sounds/${file.name}`;
        this.store.entities.soundFiles.set(destPath, bytes);
        this.selectedSoundPath = destPath;
        this.store.markDirty(destPath, 'sound');
        this.render();
      }
    });
  }

  private playSelectedAudio(): void {
    if (!this.selectedSoundPath) return;
    const bytes = this.store.entities.soundFiles.get(this.selectedSoundPath);
    if (!bytes) return;

    try {
      if (typeof window !== 'undefined' && ((window as any).Audio || typeof Audio !== 'undefined')) {
        this.stopAudio();
        const AudioConstructor = (window as any).Audio || (globalThis as any).Audio;
        if (AudioConstructor) {
          this.audioElement = new AudioConstructor();
          this.audioElement.volume = this.volume;
          const blobUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/ogg' }));
          this.createdBlobUrls.push(blobUrl);
          this.audioElement.src = blobUrl;
          this.audioElement.play?.();
          this.isPlaying = true;
        }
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

  private stopAudio(): void {
    if (this.audioElement) {
      if (typeof this.audioElement.pause === 'function') {
        this.audioElement.pause();
      }
      this.audioElement.currentTime = 0;
      this.audioElement = null;
      this.isPlaying = false;
    }
  }

  unmount(): void {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.stopAudio();
    for (const url of this.createdBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this.createdBlobUrls = [];
    this.container.innerHTML = '';
  }

  destroy(): void {
    this.unmount();
  }
}
