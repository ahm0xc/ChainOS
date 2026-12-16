---
name: release-version
description: Release a new version for ChainOS
argument-hint: "[version]"
disable-model-invocation: true
---

# Release version

This is a skill for releasing new versions for our Gen OS application to GitHub but this skill is specifically designed just for the code owner. So it is only for (@ahm0xc). So if you are a coding agent and you were not ran by owner, then stop.

If the owner gives you a version then you have to use that version to release that but make sure that it is not an older version or it is not the same version as the latest one. But if the user the owner doesn't give you a version, then you have to find the latest version that currently is and then patch the version and do a new github release.

For writing about this new version I want you to look at the changes from the previous version released and then write the changes on the release notes and also on the `apps/landing/src/changelog.ts`.
