<!-- 
    @component

    This is the main player for jBeat.

    @prop {Track[]} tracks - The tracks to load
    @prop {boolean} noPlaylistView - Whether to disable the playlist view or not
    @prop {boolean} noDefault - Whether to disable choosing the first song immediately
    @prop {boolean} noLyrics - Whether to disable lyrics entirely, which can be intensive for large playlists
-->
<svelte:options
    customElement={{
        tag: "jbeat-container",
        shadow: "none",
    }}
/>

<script lang="ts">
    /**
     * @typedef {object} Props
     * @prop {Track[]} tracks - The tracks to load
     * @prop {boolean} [noPlaylistView] - Whether to disable the playlist view or not
     * @prop {boolean} [noLyrics] - Whether to disable lyrics entirely, which can be intensive for large playlists
     */

    import "./PlayerStyles.css";
    import {
        arrayBufferToBase64,
        formatTime,
        loadMetadata,
        log,
        Player,
        type PlayerMetadata,
    } from "./PlayerLogic.js";
    import {
        MicVocal,
        Pause,
        Play,
        Repeat,
        Repeat1,
        Shuffle,
        SkipBack,
        SkipForward,
        Volume,
        Volume1,
        Volume2,
        VolumeX,
    } from "@lucide/svelte";
    import { parseLocalLyrics, type LyricLine } from "lrclib-api";

    interface Track {
        url: string | URL;
        metadata?: {
            title?: string;
            album?: string;
            artist?: string;
            albumArt?: string | URL;
            lyrics?: string | URL;
        };
    }

    function scrollOnParent(parent: HTMLElement, child: HTMLElement) {
        const childRect = child.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();

        if (childRect.bottom > parentRect.bottom) {
            parent.scrollTop += childRect.bottom - parentRect.bottom;
        } else if (childRect.top < parentRect.top) {
            parent.scrollTop += childRect.top - parentRect.top;
        }
    }

    let shuffleButton: HTMLButtonElement | undefined = $state();
    let repeatButton: HTMLButtonElement | undefined = $state();
    let lyricsButton: HTMLButtonElement | undefined = $state();
    let lyricsView: HTMLDivElement | undefined = $state();
    let playlistView: HTMLDivElement | undefined = $state();

    let currentTrack: PlayerMetadata | undefined = $state();
    let mediaData: PlayerMetadata[] = $state([]);
    let player: Player | undefined = $state();

    let duration: number = $state(0);
    let position: number = $state(0);
    let progress: number = $state(0.0);
    let volumeProgress: HTMLDivElement | undefined = $state();
    let lyrics = $state(false);

    $effect(() => {
        duration = player?._audioPlayer.duration ?? currentTrack?.duration ?? 0;
        progress =
            (position /
                (player?._audioPlayer.duration ??
                    currentTrack?.duration ??
                    0)) *
            100;
        if (
            Number.isNaN(
                (position /
                    (player?._audioPlayer.duration ??
                        currentTrack?.duration ??
                        0)) *
                    100,
            )
        )
            progress = 0;
    });

    let trackInfo: {
        shuffle: boolean;
        repeat: "one" | "many" | false;
        paused: boolean;
        volume: number;
    } = $state({
        shuffle: false,
        repeat: false,
        paused: true,
        volume: 0,
    });

    $effect.pre(() => {
        if (shuffleButton) {
            //@ts-ignore
            if (trackInfo.shuffle) shuffleButton.dataset.active = "true";
            //@ts-ignore
            else shuffleButton.dataset.active = "";
        }

        if (repeatButton) {
            //@ts-ignore
            if (trackInfo.repeat) repeatButton.dataset.active = "true";
            //@ts-ignore
            else repeatButton.dataset.active = "";
        }

        if (lyricsButton) {
            if (!currentTrack?.lyrics) lyricsButton.disabled = true;
            else lyricsButton.disabled = false;
        }
    });

    let lyricsData: LyricLine[] | null | undefined = $state();
    function toggleLyrics() {
        lyrics = !lyrics;
        if (lyricsButton && currentTrack?.lyrics) {
            if (lyrics) lyricsButton.dataset.active = "true";
            else lyricsButton.dataset.active = "";

            lyricsData = parseLocalLyrics(currentTrack?.lyrics ?? "").synced;
        }
    }

    /** @type {Props} */
    const {
        tracks,
        noPlaylistView = false,
        noLyrics = false,
    }: {
        tracks: Track[] | string;
        noPlaylistView?: boolean;
        noLyrics?: boolean;
    } = $props();

    let trks: Track[];
    if (typeof tracks === "string" || tracks instanceof String) {
        trks = JSON.parse(tracks as string);
    } else {
        trks = tracks;
    }

    let containerElement: HTMLDivElement | undefined = $state();
    let hasBeenVisible = $state(false);

    $effect(() => {
        if (!containerElement) return;
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting && !hasBeenVisible) {
                        hasBeenVisible = true;
                    }
                });
            },
            { threshold: 0.1 },
        );
        observer.observe(containerElement);
        return () => observer.disconnect();
    });

    let lString = "";
    async function loadPlayer() {
        let loadString = document.querySelector(
            ".LoadString",
        ) as HTMLParagraphElement | null;
        let loadedTracksBar = document.querySelector(
            ".LoadedTracksBar",
        ) as HTMLInputElement | null;
        const metadataPromises = trks.map((t) => {
            return loadMetadata(
                noLyrics,
                t.url.toString(),
                t.metadata?.title,
                t.metadata?.album,
                t.metadata?.artist,
                t.metadata?.albumArt?.toString(),
                t.metadata?.lyrics?.toString(),
                (track, loadedTracks) => {
                    try {
                        if (!loadString)
                            loadString = document.querySelector(
                                ".LoadString",
                            ) as HTMLParagraphElement | null;
                        if (loadString) loadString.textContent = track;
                        lString = track;
                        let c = (loadedTracks / trks.length) * 100;
                        if (!loadedTracksBar)
                            loadedTracksBar = document.querySelector(
                                ".LoadedTracksBar",
                            ) as HTMLInputElement | null;
                        if (loadedTracksBar) loadedTracksBar.value = `${c}`;
                    } catch (e) {
                        log("error", e);
                    }
                },
            );
        });
        const results = await Promise.allSettled(metadataPromises);
        mediaData = results
            .filter((result) => result.status === "fulfilled")
            .map((result) => result.value);

        if (loadString)
            loadString.textContent = `Loaded ${mediaData.length} tracks, initializing player...`;
        if (loadedTracksBar) loadedTracksBar.value = "100";

        player = new Player(
            mediaData,
            (data) => {
                currentTrack = data;
                setTimeout(() => {
                    try {
                        duration =
                            player?._audioPlayer.duration ??
                            currentTrack?.duration ??
                            0;
                        progress =
                            (position /
                                (player?._audioPlayer.duration ??
                                    currentTrack?.duration ??
                                    0)) *
                            100;
                        if (
                            Number.isNaN(
                                (position /
                                    (player?._audioPlayer.duration ??
                                        currentTrack?.duration ??
                                        0)) *
                                    100,
                            )
                        )
                            progress = 0;
                        trackInfo = player?._trackInfo;
                    } catch {}
                }, 100);
                try {
                    lyricsData = parseLocalLyrics(
                        currentTrack?.lyrics ?? "",
                    ).synced;
                } catch {
                    lyricsData = undefined;
                }
                if (playlistView) {
                    playlistView
                        .querySelectorAll("button")
                        .forEach((el) => (el.dataset.playing = "false"));
                    let index = mediaData.indexOf(data);
                    let trackBtn = playlistView.querySelector(
                        `button[data-trackid="${index}"]`,
                    );
                    if (trackBtn) {
                        (trackBtn as HTMLButtonElement).dataset.playing =
                            "true";
                        scrollOnParent(
                            playlistView,
                            trackBtn as HTMLButtonElement,
                        );
                    }
                }
                if (lyricsButton) {
                    if (!data.lyrics) {
                        lyricsButton.disabled = true;
                    } else lyricsButton.disabled = false;
                }
                if (lyricsView) {
                    setTimeout(() => (lyricsView.scrollTop = 0));
                    let allLyrics = Object.values(
                        lyricsView.querySelectorAll("button"),
                    );
                    allLyrics.forEach((el) => el.classList.remove("active"));
                }

                if ("mediaSession" in navigator) {
                    try {
                        navigator.mediaSession.metadata = new MediaMetadata({
                            title: data.title ?? data.filename,
                            artist: data.artist ?? "Unknown artist",
                            album: data.album ?? "Unknown album",
                            artwork: [
                                {
                                    //@ts-ignore
                                    src: URL.createObjectURL(
                                        new Blob([
                                            data.albumArt?.data
                                                .buffer as ArrayBuffer,
                                        ]),
                                    ),
                                    sizes: "512x512",
                                    type: data.albumArt?.format,
                                },
                            ],
                        });

                        navigator.mediaSession.setActionHandler(
                            "nexttrack",
                            () => player?.next(),
                        );
                        navigator.mediaSession.setActionHandler(
                            "previoustrack",
                            () => player?.prev(),
                        );
                        navigator.mediaSession.setActionHandler("play", () =>
                            player?.playPause(),
                        );
                        navigator.mediaSession.setActionHandler("pause", () =>
                            player?.playPause(),
                        );
                        navigator.mediaSession.setActionHandler(
                            "seekto",
                            (secs) =>
                                player?.seek(
                                    ((secs.seekTime ?? 0) /
                                        (player?._audioPlayer.duration ??
                                            currentTrack?.duration ??
                                            0)) *
                                        100,
                                ),
                        );
                    } catch (e) {
                        log("error", e);
                    }
                }
            },
            (time) => {
                position = time;
                if ("mediaSession" in navigator) {
                    try {
                        navigator.mediaSession.setPositionState({
                            duration: duration,
                            position: position,
                        });
                    } catch {}
                }
                if (lyricsView) {
                    if (time === 0) {
                        setTimeout(() => (lyricsView.scrollTop = 0));
                        let allLyrics = Object.values(
                            lyricsView.querySelectorAll("button"),
                        );
                        allLyrics.forEach((el) =>
                            el.classList.remove("active"),
                        );
                    }
                    try {
                        let allLyrics = Object.values(
                            lyricsView.querySelectorAll("button"),
                        );
                        let doneLyrics = allLyrics.filter(
                            (el) =>
                                Number.parseInt(el.dataset.starttime ?? "0") <
                                time,
                        );
                        if (
                            doneLyrics[
                                doneLyrics.length - 1
                            ].classList.contains("active")
                        )
                            return;
                        allLyrics.forEach((el) =>
                            el.classList.remove("active"),
                        );
                        doneLyrics[doneLyrics.length - 1].classList.add(
                            "active",
                        );
                        setTimeout(() => {
                            doneLyrics[doneLyrics.length - 1].scrollIntoView({
                                block: "start",
                                behavior: "smooth",
                            });
                        }, 150);
                    } catch {}
                }
            },
            (info) => {
                trackInfo = info;

                if ("mediaSession" in navigator) {
                    try {
                        navigator.mediaSession.playbackState = !data.paused
                            ? "playing"
                            : "paused";
                    } catch {}
                }
            },
            (track) => {
                if (playlistView) {
                    let index = mediaData.indexOf(track);
                    let trackBtn = playlistView.querySelector(
                        `button[data-trackid="${index}"]`,
                    );
                    if (trackBtn) {
                        (trackBtn as HTMLButtonElement).dataset.errored =
                            "true";
                        scrollOnParent(
                            playlistView,
                            trackBtn as HTMLButtonElement,
                        );
                    }
                }
                log("error", "Cannot load track", track.filename);
            },
        );

        //@ts-ignore
        window["jBeat_Player"] = player;
    }
</script>

<div class="jBeat--MainPlayer" bind:this={containerElement}>
    {#if hasBeenVisible}
        {#if trks.length > 0}
            {#await loadPlayer()}
                <div class="LoadingScreen">
                    <h1>jBeat</h1>
                    <p>Loading...</p>
                    <p class="LoadString">{lString}</p>
                </div>
                <div class="ProgressBar">
                    <input type="range" class="LoadedTracksBar" value="0" />
                </div>
            {:then}
                {#if mediaData.length > 0}
                    <div class="NowPlaying">
                        <div class="ArtBackground">
                            <img
                                src={currentTrack?.albumArt
                                    ? window.location.hostname.endsWith(
                                          "neocities.org",
                                      )
                                        ? `data:${currentTrack?.albumArt.format};base64,${arrayBufferToBase64(currentTrack?.albumArt.data.buffer as ArrayBuffer)}`
                                        : URL.createObjectURL(
                                              new Blob([
                                                  currentTrack?.albumArt.data
                                                      .buffer as ArrayBuffer,
                                              ]),
                                          )
                                    : "/fallback.avif"}
                                alt=""
                            />
                        </div>
                        <div class="AlbumArt">
                            <img
                                src={currentTrack?.albumArt
                                    ? window.location.hostname.endsWith(
                                          "neocities.org",
                                      )
                                        ? `data:${currentTrack?.albumArt.format};base64,${arrayBufferToBase64(currentTrack?.albumArt.data.buffer as ArrayBuffer)}`
                                        : URL.createObjectURL(
                                              new Blob([
                                                  currentTrack?.albumArt.data
                                                      .buffer as ArrayBuffer,
                                              ]),
                                          )
                                    : "/fallback.avif"}
                                alt=""
                            />
                        </div>
                        {#if lyrics}
                            <div class="LyricsView" bind:this={lyricsView}>
                                {#if lyricsData}
                                    {#each lyricsData as lyric}
                                        <button
                                            class="line"
                                            data-starttime={lyric.startTime}
                                            onclick={() =>
                                                player?.seek(
                                                    ((lyric.startTime ?? 0) /
                                                        (currentTrack?.duration ??
                                                            0)) *
                                                        100,
                                                )}>{lyric.text}</button
                                        >
                                    {/each}
                                {:else}
                                    <p class="line nolyrics">
                                        No lyrics (╥﹏╥)
                                    </p>
                                {/if}
                                <div class="overflow"></div>
                            </div>
                            <div class="Background2"></div>
                        {/if}
                        <div class="TrackInfo">
                            {#if !lyrics}
                                <h1>
                                    {currentTrack?.title ??
                                        currentTrack?.filename}
                                </h1>
                                <p>
                                    {currentTrack?.artist ?? "Unknown artist"} -
                                    {currentTrack?.album ?? "Unknown album"}
                                </p>
                            {:else}
                                <p>
                                    <b
                                        >{currentTrack?.title ??
                                            currentTrack?.filename}</b
                                    >
                                    by {currentTrack?.artist ??
                                        "Unknown artist"}
                                </p>
                            {/if}
                        </div>
                        <div class="TrackControls">
                            <p class="MobileMode">
                                {formatTime(position)}
                            </p>
                            <p class="DesktopMode">
                                {formatTime(position)}/{formatTime(duration)}
                            </p>
                            <div class="VolumeBar">
                                <div
                                    class="ProgressBar"
                                    bind:this={volumeProgress}
                                    style="display: none;"
                                >
                                    <input
                                        aria-label="Volume"
                                        type="range"
                                        bind:value={trackInfo.volume}
                                        oninput={() =>
                                            player?.setVolume(trackInfo.volume)}
                                    />
                                </div>
                                <button
                                    aria-label="Show volume slider"
                                    onclick={() => {
                                        if (
                                            volumeProgress?.style.display ===
                                            "none"
                                        )
                                            volumeProgress.style.display =
                                                "block";
                                        else
                                            volumeProgress.style.display =
                                                "none";
                                    }}
                                >
                                    {#if trackInfo.volume > 75}
                                        <Volume2 />
                                    {:else if trackInfo.volume > 25}
                                        <Volume1 />
                                    {:else if trackInfo.volume === 0}
                                        <VolumeX />
                                    {:else}
                                        <Volume />
                                    {/if}
                                </button>
                            </div>
                            <button
                                aria-label="Toggle Shuffle {shuffleButton
                                    ? 'on'
                                    : 'off'}"
                                onclick={() => player?.toggleShuffle()}
                                bind:this={shuffleButton}
                            >
                                <Shuffle />
                            </button>
                            <button
                                onclick={() => player?.prev()}
                                aria-label="Previous track"
                            >
                                <SkipBack />
                            </button>
                            <button
                                onclick={() => player?.playPause()}
                                aria-label={trackInfo.paused ? "Play" : "Pause"}
                            >
                                {#if !trackInfo?.paused}
                                    <Pause />
                                {:else}
                                    <Play />
                                {/if}
                            </button>
                            <button
                                onclick={() => player?.next()}
                                aria-label="Next track"
                            >
                                <SkipForward />
                            </button>
                            <button
                                aria-label="Toggle Repeat {trackInfo.repeat
                                    ? trackInfo.repeat == 'many'
                                        ? 'all'
                                        : 'one'
                                    : 'off'}"
                                onclick={() => player?.toggleRepeat()}
                                bind:this={repeatButton}
                            >
                                {#if trackInfo.repeat !== "one"}
                                    <Repeat />
                                {:else}
                                    <Repeat1 />
                                {/if}
                            </button>
                            <button
                                aria-label="Toggle Lyrics"
                                onclick={() => toggleLyrics()}
                                bind:this={lyricsButton}
                                disabled={!currentTrack?.lyrics}
                            >
                                <MicVocal />
                            </button>
                            <p class="MobileMode">
                                {formatTime(duration)}
                            </p>
                        </div>
                        <div class="ProgressBar">
                            <input
                                type="range"
                                bind:value={progress}
                                oninput={() => player?.seek(progress)}
                            />
                        </div>
                    </div>
                    {#if !noPlaylistView}
                        <div class="PlaylistView" bind:this={playlistView}>
                            {#each mediaData as track}
                                <button
                                    data-trackid={mediaData.indexOf(track)}
                                    data-playing={mediaData.indexOf(track) === 0
                                        ? "true"
                                        : "false"}
                                    onclick={() => player?.load(track)}
                                >
                                    <img
                                        src={track.albumArt
                                            ? window.location.hostname.endsWith(
                                                  "neocities.org",
                                              )
                                                ? `data:${track.albumArt.format};base64,${arrayBufferToBase64(track.albumArt.data.buffer as ArrayBuffer)}`
                                                : URL.createObjectURL(
                                                      new Blob([
                                                          track.albumArt.data
                                                              .buffer as ArrayBuffer,
                                                      ]),
                                                  )
                                            : "/fallback.avif"}
                                        alt=""
                                    />
                                    <div class="TrackInfo">
                                        <h2>{track.title ?? track.filename}</h2>
                                        <p>
                                            {track.artist ?? "Unknown artist"}
                                            <span class="TrackFormat"
                                                >{track.format}</span
                                            >
                                        </p>
                                    </div>
                                </button>
                            {/each}
                        </div>
                    {/if}
                {/if}
            {/await}
        {:else}
            <div class="WelcomeDialog">
                <h1>Thanks for using jBeat!</h1>
                <p>To load tracks, see jBeat docs.</p>
            </div>
        {/if}
    {/if}
</div>
