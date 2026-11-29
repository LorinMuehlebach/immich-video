import { mount } from 'svelte';
import './app.css';
import { initApi } from './lib/api.ts';
import App from './App.svelte';
import ProbePage from './lib/ui/ProbePage.svelte';

initApi();
// ?probe: what this device can export (for the Phase 1 device tests). Otherwise the editor:
// ?asset=<id> opens that asset's project, ?new=<key> starts one from Immich's selection.
const params = new URLSearchParams(location.search);
const Page = params.has('probe') ? ProbePage : App;
mount(Page, { target: document.getElementById('app')! });
