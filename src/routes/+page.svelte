<script lang="ts">
    import MainPlayer from "$lib/player/MainPlayer.svelte";
    import type { PageProps } from "./$types.js";
    let { data }: PageProps = $props();
</script>
<h1>Welcome to your library project</h1>
<p>Create your package using @sveltejs/package and preview/showcase your work with SvelteKit</p>
<p>Visit <a href="https://svelte.dev/docs/kit">svelte.dev/docs/kit</a> to read the documentation</p>

<MainPlayer tracks={data.tracks.map(m => ({ url: '/music/' + m }))} />