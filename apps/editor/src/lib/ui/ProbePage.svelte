<script lang="ts">
  // /immich-video/?probe: what this device can do, for the Phase 1 device tests
  // (docs/roadmap.md). "Copy" puts the report on the clipboard to paste into an issue.
  import { chooseExport, probeCapabilities, type Capabilities } from '@immich-video/media';

  let caps = $state<Capabilities | null>(null);
  let copied = $state(false);
  const plan = $derived(caps ? chooseExport(caps) : null);
  const report = $derived(caps ? JSON.stringify({ userAgent: navigator.userAgent, capabilities: caps, exportPlan: plan }, null, 2) : '');

  $effect(() => {
    void probeCapabilities().then((c) => (caps = c));
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      copied = true;
    } catch {
      copied = false;
    }
  }

  const yes = (v: boolean) => (v ? '✓' : '✗');
</script>

<main>
  <h1>Device check</h1>
  {#if !caps}
    <p>Checking…</p>
  {:else}
    <table>
      <tbody>
        <tr><th>WebCodecs</th><td>{yes(caps.webCodecs)}</td></tr>
        <tr><th>Encode H.264 / HEVC</th><td>{yes(caps.videoEncode.h264)} / {yes(caps.videoEncode.hevc)}</td></tr>
        <tr><th>Decode H.264 / HEVC</th><td>{yes(caps.videoDecode.h264)} / {yes(caps.videoDecode.hevc)}</td></tr>
        <tr><th>Encode AAC / Opus</th><td>{yes(caps.audioEncode.aac)} / {yes(caps.audioEncode.opus)}</td></tr>
        <tr><th>WebGL2 in a worker</th><td>{yes(caps.offscreenWebgl2)}</td></tr>
        <tr><th>Video frame callback</th><td>{yes(caps.videoFrameCallback)}</td></tr>
        <tr>
          <th>Export would use</th>
          <td>{plan ? `${plan.video.label} + ${plan.audio?.label ?? 'no sound'}` : 'cannot export'}</td>
        </tr>
      </tbody>
    </table>
    <button class="primary" onclick={copy}>{copied ? 'Copied' : 'Copy report'}</button>
    <pre>{report}</pre>
  {/if}
</main>

<style>
  main {
    height: 100%;
    overflow: auto;
    padding: 16px;
    padding-top: max(16px, env(safe-area-inset-top));
    user-select: text;
    -webkit-user-select: text;
  }
  table {
    border-collapse: collapse;
    margin: 12px 0;
  }
  th,
  td {
    text-align: left;
    padding: 6px 12px 6px 0;
    border-bottom: 1px solid var(--line);
  }
  th {
    font-weight: normal;
    color: var(--muted);
  }
  pre {
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-all;
    color: var(--muted);
  }
</style>
