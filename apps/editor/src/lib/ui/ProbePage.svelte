<script lang="ts">
  // /immich-video/?probe: what this device can do, for the Phase 1 device tests
  // (docs/roadmap.md). "Copy" puts the report on the clipboard to paste into an issue.
  // ?probe&asset=<id> also offers a decoding test on that video's original.
  import { chooseExport, probeCapabilities, type Capabilities } from '@immich-video/media';
  import { checkRenderer, type RendererCheck } from '@immich-video/render';
  import type { DecodeReport } from '@immich-video/media/decode-test';
  import { originalUrl } from '../api.ts';

  const asset = new URLSearchParams(location.search).get('asset');
  let decoding = $state<DecodeReport | { error: string } | 'running' | null>(null);
  async function testDecoding() {
    decoding = 'running';
    try {
      // Loaded on demand: it brings the MP4 reader.
      const { decodeTest } = await import('@immich-video/media/decode-test');
      decoding = await decodeTest(asset ? originalUrl(asset) : null);
    } catch (e) {
      decoding = { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
    }
  }

  let caps = $state<Capabilities | null>(null);
  let gpu = $state<RendererCheck | { error: string } | null>(null);
  let copied = $state(false);
  const plan = $derived(caps ? chooseExport(caps) : null);
  const report = $derived(
    caps ? JSON.stringify({ userAgent: navigator.userAgent, capabilities: caps, exportPlan: plan, renderer: gpu, decoding: typeof decoding === 'object' ? decoding : null }, null, 2) : '',
  );

  $effect(() => {
    void probeCapabilities().then((c) => {
      caps = c;
      // After the codec checks, and a frame later, so "Checking…" has been painted.
      requestAnimationFrame(() =>
        setTimeout(() => {
          try {
            gpu = checkRenderer();
          } catch (e) {
            gpu = { error: e instanceof Error ? e.message : String(e) };
          }
        }),
      );
    });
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
        {#if !gpu}
          <tr><th>GPU</th><td>Checking…</td></tr>
        {:else if 'error' in gpu}
          <tr><th>GPU</th><td>✗ {gpu.error}</td></tr>
        {:else}
          <tr><th>GPU</th><td>{gpu.renderer || 'not named'}</td></tr>
          <tr><th>Hardware accelerated</th><td>{yes(!gpu.software)}</td></tr>
          <tr><th>Renderer draws correctly</th><td>{yes(gpu.pixelsOk)}</td></tr>
          <tr>
            <th>1080p frame</th>
            <td>{gpu.msPerFrame.toFixed(1)} ms ({Math.floor(1000 / gpu.msPerFrame)} fps)</td>
          </tr>
        {/if}
        <tr>
          <th>Export would use</th>
          <td>{plan ? `${plan.video.label} + ${plan.audio?.label ?? 'no sound'}` : 'cannot export'}</td>
        </tr>
      </tbody>
    </table>
    <h2>Video decoding</h2>
    <p class="hint">
      Decodes the first frames {asset ? 'of this video’s original' : 'of a few frames made here (add &asset=<id> to test a video from Immich)'} with
      each hardware setting, then uses a frame in every way the export does.
    </p>
    {#if decoding === null}
      <button onclick={testDecoding}>Test decoding</button>
    {:else if decoding === 'running'}
      <p>Testing…</p>
    {:else if 'error' in decoding}
      <p>✗ {decoding.error}</p>
    {:else}
      <p class="hint">{decoding.codec} · {decoding.source}</p>
      {#each decoding.runs as run (run.acceleration)}
        <h3>{run.acceleration}</h3>
        <table>
          <tbody>
            {#each run.steps as s (s.step)}
              <tr><th>{s.step}</th><td>{s.ok ? '✓' : '✗'} {s.detail}</td></tr>
            {/each}
          </tbody>
        </table>
      {/each}
    {/if}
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
  .hint {
    color: var(--muted);
    font-size: 13px;
  }
  h2 {
    margin: 24px 0 4px;
    font-size: 17px;
  }
  h3 {
    margin: 12px 0 4px;
    font-size: 14px;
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
