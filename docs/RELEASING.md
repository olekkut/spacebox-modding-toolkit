# Branching and Release Workflow

This repository keeps `main` deployable at all times while allowing fast experimental development.

## Branch Roles
- `main`: **Stable production branch.** Every push to `main` runs `typecheck`, `test`, and `build`, then deploys to GitHub Pages (`https://olekkut.github.io/spacebox-modding-toolkit/`).
- `dev` (and work branches `feat/<name>`, `fix/<name>`, `carbon/<name>`): **Active development branches.** Pushing here or opening a PR into `dev` or `main` runs `.github/workflows/ci.yml` (`npm run typecheck`, `npm run test:coverage`, `npm run build`) without deploying to live users.

## Making Changes Safely
1. Develop and commit on `dev` or a feature branch:
   ```bash
   git checkout -b dev
   # make changes, run local verification
   npm run typecheck && npm test && npm run build
   git push -u origin dev
   ```
2. Preview the production bundle locally before releasing:
   ```bash
   npm run build && npm run preview
   ```
3. Open a Pull Request from `dev` (or `feat/...`) into `main`. Wait for the **CI Verification** check to pass, then merge.
4. Tag milestone / Epoch releases on `main`:
   ```bash
   git checkout main && git pull
   git tag -a v0.2.1 -m "Epoch 1.0: Multi-version schema + Blender keymap"
   git push origin v0.2.1
   ```

## Fast Rollback
If a live deployment introduces a regression:
```bash
git checkout main
git revert <bad-commit-sha>
git push origin main
```
GitHub Actions automatically rebuilds and redeploys the reverted build to GitHub Pages.

## Open Browser Sessions During Deploy
The app runs 100% client-side in the user's browser.
- Lazy workspace bundles (`Mod IDE`, `3D Design Studio`) are warmed into memory shortly after startup so already-open tabs continue working across deploys.
- If a user switches to an uncached tab immediately after a deploy replaces hashed filenames, `src/ui/components/chunk-recovery.ts` catches `vite:preloadError` and dynamic import failures, flushes an IndexedDB recovery snapshot (`File > Recover`), and offers a one-click reload without losing work.
