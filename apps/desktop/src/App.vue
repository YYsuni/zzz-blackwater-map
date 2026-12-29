<template>
  <BlackwaterMapApp :adapter="adapter" />
</template>

<script setup lang="ts">
import { BlackwaterMapApp, createBrowserPlatformAdapter } from "@blackwater/map-ui";
import { createTauriLiveBridge } from "./tauriBridge";

// Desktop bundle loads offline-embedded `./maps/blackwater` directly from Tauri local assets
// and connects to the native Rust vision localization engine via Tauri IPC (zero HTTP/WS ports).
const adapter = {
  ...createBrowserPlatformAdapter("desktop-tauri", "./maps/blackwater", "./contracts"),
  liveBridge: createTauriLiveBridge(),
};
</script>
