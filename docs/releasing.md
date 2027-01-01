# Releasing

The app updates itself from GitHub releases. Shortly after it starts, and every six hours, it reads
`latest.json` from the newest published release. When that names a newer version, an Update button shows at
the top; nothing is downloaded until it is clicked. The AppImage is replaced in place (it keeps its file
name), and on Windows the installer runs by itself. The `.deb` and development builds don't update themselves.

The source and the releases are in the same public repository. The builds are signed on GitHub, so the
private key is in two places only: the repository's secrets, and the owner's backup.

## Once, before the first release

1. Make the signing key, on the owner's own computer (needs Node):

   ```bash
   npx @tauri-apps/cli signer generate -w ~/plat-index-signing.key
   ```

   It asks for a password and writes `plat-index-signing.key` (private) and `plat-index-signing.key.pub`
   (public).
2. Back up the private key file and its password, for example in a password manager. **Installed copies
   only accept updates signed with this key. If it is lost, everyone has to install by hand again; if
   someone else gets it, they can sign updates too.** It never goes into a repository, a chat or a mail.
3. In the repository on GitHub: Settings, Secrets and variables, Actions, New repository secret. Add
   - `TAURI_SIGNING_PRIVATE_KEY`: the whole text of `plat-index-signing.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password
4. In `src-tauri/tauri.conf.json`, under `plugins.updater`: `pubkey` is the text of the `.pub` file, and
   `endpoints` is `["https://github.com/<owner>/<repository>/releases/latest/download/latest.json"]`. The same
   public key is in `.github/workflows/sign.yml`.

Copies built before step 4 can't update themselves. The address and the key are fixed in every copy that
is out, so don't delete the repository, rename it or the account, or replace the key.

## Every release

1. Set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, and add its
   notes to `CHANGELOG.md` and `src/whatsNew.ts` (the Update dialog shows those).
2. `node scripts/release.mjs` builds everything into `release/`.
3. On GitHub: Releases, Draft a new release. Tag `v0.9.15`, title `Plat Index v0.9.15`, the text of `release/notes.md`
   as the description, and the three `PlatIndex_...` files. Save draft.
4. Actions, Sign release, Run workflow, with the version. It finds the draft by its tag or its files, adds `latest.json`, and refuses if
   the secret isn't the key the app knows.
5. Publish the release, with "Set as a pre-release" off. Only then does the app offer the update. A
   release published without step 4 is safe but useless: the app finds no list and offers nothing.

If a published version turns out bad, release a fixed one with a higher number. Copies that already
updated don't go back to an older version.

Nothing here may carry a real player's name, a private name or an email: not the code, tests, pictures or
changelog, not `release/`, and not the commits, which use GitHub's private address (Settings, Emails, Keep my email addresses private).
