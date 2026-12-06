# App APK Finder — Requirements

## Goal
Allow the user to enter an app/game name and, optionally, a version. The assistant should find a legitimate installation source and return a clear result.

## Allowed sources
- Official developer or publisher website.
- Google Play listing or another official app store listing.
- A publisher-authorized download page.
- For open-source software, the project's official release page or repository.

## Safety and trust
- Do not search for, fetch, mirror, host, or distribute modded, cracked, patched, or pirated APKs.
- Do not claim an APK is safe merely because a site offers it. Prefer official sources and clearly label any uncertainty.
- Never bypass paid access, licensing, DRM, app-store restrictions, or account protections.
- Do not silently install an APK. Show the source and ask the user to choose before opening a download or installation flow.
- Do not request or expose private account credentials, API keys, or signing keys.

## Result behavior
1. Ask for the exact app/game name if ambiguous; use the version if the user supplied one.
2. Search for the official publisher/store listing first.
3. Return the app name, publisher, version (only when verified), source, and direct official listing/download URL.
4. If no legitimate APK is available, say so and provide the official store listing instead.
5. Distinguish a download link from an APK that has actually been downloaded, scanned, or installed. Never claim those actions happened unless verified.

## For projects the user owns or is authorized to build
- Inspect the source and build configuration.
- Build only in a supported environment and fix compile errors based on actual logs.
- Provide an APK artifact only after a successful build; report the workflow run and artifact status.
- Never promise that every app or game can be built from its name alone. Source code, dependencies, signing, and service access may be required.
