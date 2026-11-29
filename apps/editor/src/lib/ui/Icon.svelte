<script lang="ts">
  // An icon from @mdi/js (Material Design Icons, Apache-2.0), the set Immich uses.
  let { path, size = 24 }: { path: string; size?: number } = $props();
</script>

<svg class="mdi" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={path} /></svg>
