# JARVIS APK Factory — Android Build Instructions

## Purpose
Use this guide when the user provides an Android app's source project and asks JARVIS to produce an installable APK. This is a repeatable build-and-verify workflow, not a guarantee that every app can be converted automatically.

## Requirements
- The complete Android source project must be available in the repository or uploaded by the user.
- The project must have a supported build system (usually Gradle/Android Gradle Plugin) and all required assets and dependencies.
- Use a compatible JDK, Android SDK, Gradle wrapper, and Android Gradle Plugin version based on the project's configuration.
- Do not claim an APK is ready until the build succeeds and the artifact is confirmed to exist.
- Never request, print, commit, or embed passwords, signing keys, API keys, tokens, or other secrets in source files or build logs.

## Workflow
1. Identify the project root and inspect its README, Gradle files, wrapper, manifest, source sets, and existing CI workflow.
2. Confirm the requested output: debug APK for testing, or signed release APK. Never create or publish a release signing key without explicit user-provided, secure signing arrangements.
3. Check package/application ID, min/target SDK, required permissions, assets, and dependency compatibility. Preserve the app's intended UI and behavior unless the user asks for changes.
4. Run the project's existing tests and build command first. For a typical Gradle Android project, use the wrapper and build the relevant variant, for example:
   `./gradlew assembleDebug`
5. If the build fails, inspect the complete relevant error output, fix the underlying source/configuration issue, and rebuild. Do not silence errors or mark a failed build as successful.
6. Verify the generated APK exists at the expected output path (commonly `app/build/outputs/apk/debug/app-debug.apk`), record its size, and check that the package/application ID matches the project.
7. Upload the verified APK as a GitHub Actions artifact or provide a repository release link only when the user explicitly wants that distribution. Do not expose secrets in artifacts or logs.
8. Report the exact build status, artifact name/path or link, APK size, variant, and any remaining limitations. If the build failed, state that plainly and provide the first actionable error.

## GitHub Actions guidance
- Prefer the project's existing workflow; avoid duplicating workflows unnecessarily.
- Use pinned or stable actions and least-privilege permissions.
- Trigger builds only for the intended repository and branch. Do not modify unrelated repositories or branches.
- Keep generated APKs as workflow artifacts rather than committing binary files to the source tree, unless the user explicitly requests otherwise.
- Set a reasonable artifact retention period and do not upload signing credentials.

## Limits
- This workflow supports Android projects with usable source code. It cannot turn an arbitrary app name, screenshot, or website URL into the original app's APK.
- iOS projects do not produce Android APKs directly. Web projects need a separately designed Android wrapper or native implementation, with the user's authorization and appropriate rights.
- Apps with unavailable proprietary dependencies, missing source, incompatible build tools, or required private services may need user input or cannot be built.
- Building an APK does not guarantee that the app works correctly on every device. Test the APK and disclose untested behavior.
