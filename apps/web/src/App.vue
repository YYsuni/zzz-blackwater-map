<template>
  <BlackwaterMapApp :adapter="adapter" />
</template>

<script setup lang="ts">
import { BlackwaterMapApp, createBrowserPlatformAdapter } from "@blackwater/map-ui";

// Web app runs 100% standalone against static HTTPS/local files.
const adapter = createBrowserPlatformAdapter("web", "./maps/blackwater", "./contracts");
</script>
