<template>
  <BlackwaterMapApp :adapter="adapter" />
</template>

<script setup lang="ts">
import { BlackwaterMapApp, createBrowserPlatformAdapter } from "@blackwater/map-ui";

// Desktop bundle loads offline-embedded `./maps/blackwater` directly from Tauri local assets.
// Zero Python runtime or inbound network listener required in Phase 1.
const adapter = createBrowserPlatformAdapter("desktop-tauri", "./maps/blackwater", "./contracts");
</script>
