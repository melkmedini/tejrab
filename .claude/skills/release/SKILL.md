---
name: release
description: Release a new version of the Our Kitchen app — run the smoke test, bump the offline cache, push to main, wait for the Android build, and hand the user the finished APK. Use when the user asks to release, ship, publish, build the app, make a new version, or get a new APK.
---

# Release Our Kitchen

Takes the current work from "changed on disk" to "APK in the user's hands". Run the
steps in order and stop at the first one that fails — never push a release whose
tests did not pass, and never report a build as finished without checking it.

## 1. Check what is being released

```sh
cd /home/user/tejrab && git status --short && git log --oneline -3
```

If there are no changes and `main` already matches this branch, there is nothing to
release: say so and stop. Otherwise summarise in one line what is going out.

## 2. Run the smoke test

```sh
cd /home/user/tejrab && node tests/smoke.mjs
```

All checks must pass. If any fail:

- Fix the app, not the test, unless the test itself is provably wrong.
- Re-run until green.
- If it cannot be fixed, stop and report the failing checks verbatim. Do not release.

The test needs Playwright with Chromium, which is pre-installed in Claude Code cloud
sessions. If Playwright is missing, say the test could not be run and ask the user
whether to release untested, rather than skipping it silently.

## 3. Bump the offline cache

`sw.js` starts with `const CACHE = 'our-kitchen-vN';`. Increase N by one. This is what
makes installed phones drop their cached copy and pick up the new files; skipping it
can leave the app showing old code after an update.

## 4. Commit and push

Commit everything with a short message saying what changed, then push to both the
working branch and `main` — `main` is what triggers the Android build.

```sh
cd /home/user/tejrab && git add -A && git commit -q -m "<summary>" && \
  git push -q -u origin "$(git rev-parse --abbrev-ref HEAD)" && \
  git push origin "HEAD:main"
```

End the commit message with the attribution lines this session was given, if any.

## 5. Wait for the Android build — for this exact commit

The workflow in `.github/workflows/android.yml` builds the APK and publishes it as a
GitHub Release. Find the run **for the commit just pushed**; do not grab the newest
run blindly, because an older finished run will look like success and you will hand
over a stale APK.

```sh
SHA=$(cd /home/user/tejrab && git rev-parse HEAD)
until s=$(gh api "repos/melkmedini/tejrab/actions/runs?per_page=20" \
      --jq ".workflow_runs[] | select(.head_sha==\"$SHA\") | \"\(.status) \(.conclusion)\"" | head -1) \
      && [ -n "$s" ] && [[ "$s" == *completed* ]]; do sleep 20; done; echo "$s"
```

Run this with `run_in_background: true` and a generous timeout; a build takes roughly
3–6 minutes. If the conclusion is not `success`, fetch the failing job's log with
`gh api repos/melkmedini/tejrab/actions/runs/<id>/jobs`, report what broke, and stop.

## 6. Fetch the APK and give it to the user

```sh
gh api repos/melkmedini/tejrab/releases/latest \
  --jq '.tag_name + " " + .assets[0].browser_download_url'
```

Download it to the scratchpad under a **fresh name** that includes the build number
(an old file of the same name may still be there), confirm it really is an APK, then
send it with `SendUserFile`.

```sh
curl -sSL -o /tmp/claude-0/s/<session>/scratchpad/OurKitchen-<tag>.apk "<download url>"
file /tmp/claude-0/s/<session>/scratchpad/OurKitchen-<tag>.apk
```

Spot-check that the release actually contains the new code, for example:

```sh
mkdir -p /tmp/claude-0/s/<session>/scratchpad/apk-<tag> && \
  unzip -o -q <apk> assets/www/app.js -d /tmp/claude-0/s/<session>/scratchpad/apk-<tag> && \
  grep -c "<a string from this change>" /tmp/claude-0/s/<session>/scratchpad/apk-<tag>/assets/www/app.js
```

## 7. Report

Tell the user, briefly:

- what is in this release;
- that the smoke test passed, and anything that was **not** verified;
- the direct link
  <https://github.com/melkmedini/tejrab/releases/latest/download/OurKitchen.apk>;
- **the signing-key warning, every time, until the repository secrets exist**: builds
  are signed with a one-off key unless `ANDROID_KEYSTORE_BASE64` and
  `KEYSTORE_PASSWORD` are set as repository secrets, so Android will refuse to install
  this APK over the previous one. The user must uninstall the old app first, which
  erases its data unless Firebase sync is on or they exported a backup from Settings.
  Check whether the secrets exist before repeating the warning:
  `gh api repos/melkmedini/tejrab/actions/secrets --jq '.secrets[].name'`
- that the iPhone does not take an APK, and uses the web link instead.

## Notes

- The iPhone side of the app is the GitHub Pages site, which updates as soon as `main`
  does — no build step, nothing to hand over.
- The APK's version comes from the workflow run number; there is no version number in
  the repository to edit.
- Never weaken or delete a check in `tests/smoke.mjs` to get a green run.
