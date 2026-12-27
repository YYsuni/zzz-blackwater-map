<template>
  <BlackwaterMapApp :adapter="adapter" />
</template>

<script setup lang="ts">
import { BlackwaterMapApp, createBrowserPlatformAdapter } from "@blackwater/map-ui";

// Web app runs 100% standalone against static HTTPS/local files with zero EXE/Python/bridge dependency.
const adapter = createBrowserPlatformAdapter("web", "./maps/blackwater", "./contracts");
</script>
