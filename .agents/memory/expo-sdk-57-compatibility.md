---
name: Expo SDK 57 compatibility
description: Non-obvious compatibility rules for this Expo Go app after the SDK 54 to 57 upgrade.
---

Expo SDK 57 requires splash settings to be passed through the `expo-splash-screen` config plugin rather than the legacy top-level `splash` field. With TypeScript 6, projects that still need `baseUrl` for path aliases must explicitly acknowledge its deprecation.

**Why:** Expo Doctor rejects the legacy app config, and TypeScript 6 treats the `baseUrl` deprecation as a typecheck error.

**How to apply:** Keep the Expo Go dependency matrix synchronized with `expo install --fix`, use the new NativeTabs compound components, and route web persistence through `localStorage` because `expo-secure-store` is native-only while retaining SecureStore on iOS/Android.