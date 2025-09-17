import { fileTypeFromBuffer } from "file-type";
import { Client, type FindLyricsResponse } from "lrclib-api";
import { parseBuffer, type IPicture } from "music-metadata";

const client = new Client();

function getRandomArbitrary(min: number, max: number) {
    return Math.floor(Math.random() * (max - min) + min);
}

export function arrayBufferToBase64(buffer: ArrayBuffer) {
    var binary = '';
    var bytes = new Uint8Array(buffer);
    var len = bytes.byteLength;
    for (var i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
}


export function log(type: "log" | "debug" | "error" = "log", message: any, ...params: any[]) {
    const color = type === "log" ? "#0084ffff" : type === "debug" ? "#568608ff" : "#b80b0bff"
    const ty = type === "log" ? "info" : type;
    console[type](
        `%cjBeat ${ty.toLocaleUpperCase()}`,
        `background: ${color}; color: white; padding-inline: 4px; border-radius: 2px; font-family: monospace;`,
        message,
        ...params,
    );
}

export function formatTime(seconds: number) {
    let s = Math.floor(seconds / 60).toString()
        + ":" + Math.floor(seconds % 60).toString().padStart(2, "0")
    return s === 'NaN:NaN' ? '0:00' : s;
}

export interface PlayerMetadata {
    trackBuf: ArrayBuffer,
    filename: string,
    url: string,
    format: string,
    title?: string,
    artist?: string,
    album?: string,
    albumArt?: IPicture,
    duration?: number,
    lyrics?: string | null,
}

let loadedTracks = 0;

export async function loadMetadata(
    disableLyrics: boolean = false,
    filePath: string,
    title?: string,
    album?: string,
    artist?: string,
    albumArt?: string,
    lyricsFile?: string | URL,
    loadThing?: ((track: string, loadedTracks: number) => void)
): Promise<PlayerMetadata> {
    log("debug", "Initializing track", filePath);
    if (loadThing) loadThing("Initializing track: " + filePath, loadedTracks);
    const mediaReq = await fetch(filePath);
    const mediaBuf = await mediaReq.arrayBuffer();
    const type = await fileTypeFromBuffer(mediaBuf);
    const metadataFile = await parseBuffer(new Uint8Array(mediaBuf));
    let art: IPicture | undefined = undefined;
    if (metadataFile.common.picture) {
        art = metadataFile.common.picture[0]
    } else if (albumArt) {
        const artReq = await fetch(albumArt);
        const artBuf = await artReq.arrayBuffer();
        art = {
            data: new Uint8Array(artBuf),
            format: (await fileTypeFromBuffer(artBuf))?.mime || "image/png"
        };
    }
    let spl = filePath.split('.')
    let metadata: PlayerMetadata = {
        trackBuf: mediaBuf,
        url: filePath,
        format: spl[spl.length - 1],
        filename: filePath.replace(/\/$/, '').split('/').pop() ?? '',
        title: metadataFile.common.title || title,
        artist: metadataFile.common.artist || artist,
        album: metadataFile.common.album || album,
        albumArt: art,
        duration: metadataFile.format.duration,
        lyrics: undefined
    };
    if (metadata.title && metadata.artist && !disableLyrics) {
        try {
            const storedLyrics = localStorage.getItem(`jbeat::lyrics::${metadata.title}::${metadata.artist}`);
            if (storedLyrics) {
                metadata.lyrics = storedLyrics;
            } else {
                if (!lyricsFile) {
                    const lyricsRes = await client.findLyrics({
                        track_name: metadata.title,
                        artist_name: metadata.artist.split(', ')[0]
                    })
                    localStorage.setItem(`jbeat::lyrics::${metadata.title}::${metadata.artist}`, lyricsRes.syncedLyrics ?? "");
                    metadata.lyrics = lyricsRes.syncedLyrics;
                    if (!metadata.album) metadata.album = lyricsRes.albumName;
                } else {
                    const lyricsRes = await fetch(lyricsFile);
                    const lyr = await lyricsRes.text();
                    localStorage.setItem(`jbeat::lyrics::${metadata.title}::${metadata.artist}`, lyr);
                    metadata.lyrics = lyr;
                }
            }
        } catch {
            localStorage.setItem(`jbeat::lyrics::${metadata.title}::${metadata.artist}`, "[00:00.00]");
        }
    } else {
        if (lyricsFile) {
            const lyricsRes = await fetch(lyricsFile);
            const lyr = await lyricsRes.text();
            localStorage.setItem(`jbeat::lyrics::${metadata.title}::${metadata.artist}`, lyr);
            metadata.lyrics = lyr;
        }
    }
    log("debug", "Initialized track", filePath, "metadata:", metadata);
    loadedTracks++;
    if (loadThing) loadThing("Initialized track " + filePath, loadedTracks);
    return metadata;
}

export class Player {
    _currentTrack: PlayerMetadata | undefined = undefined;
    _tracks: PlayerMetadata[];
    _audioPlayer: HTMLAudioElement;
    _shuffle = false;
    _repeat: "one" | "many" | false = false;
    _paused = true;
    _volume = 50;
    _trackInfo = {
        shuffle: this._shuffle,
        repeat: this._repeat,
        paused: this._paused,
        volume: this._volume
    };

    onTrackChange: ((nextTrack: PlayerMetadata) => void) | undefined = undefined;
    onTrackProgress: ((time: number) => void) | undefined = undefined;
    onTrackInfoChange: ((info: { shuffle: boolean, repeat: "one" | "many" | false, paused: boolean, volume: number }) => void) | undefined = undefined;
    onError: ((track: PlayerMetadata) => void) | undefined = undefined;

    constructor(tracks: PlayerMetadata[], onTrackChange?: (nextTrack: PlayerMetadata) => void, onTrackProgress?: (time: number) => void, onTrackInfoChange?: (info: { shuffle: boolean, repeat: "one" | "many" | false, paused: boolean }) => void, onError?: ((track: PlayerMetadata) => void)) {
        log("log", "Loading player...");
        this._audioPlayer = new Audio();
        this._tracks = tracks;
        this.onTrackChange = onTrackChange;
        this.onTrackProgress = onTrackProgress;
        this.onTrackInfoChange = onTrackInfoChange;
        this.onError = onError;
        this._audioPlayer.addEventListener('ended', () => this.onTrackFinish());
        this._audioPlayer.addEventListener('play', () => this.trackInfoChanged());
        this._audioPlayer.addEventListener('pause', () => this.trackInfoChanged());
        this._audioPlayer.addEventListener('seeking', () => this.trackInfoChanged());
        this._audioPlayer.addEventListener('volumechange', () => this.trackInfoChanged());
        this._audioPlayer.addEventListener('timeupdate', () => {
            if (this.onTrackProgress) this.onTrackProgress(this._audioPlayer.currentTime);
        });
        this._audioPlayer.addEventListener('error', () => {
            if (this._currentTrack && this.onError) this.onError(this._currentTrack);
            this.next();
        });
        this._audioPlayer.volume = 0.5;
        this.next();
        log("log", "Player loaded, found", this._tracks.length, "tracks");
    }

    private onTrackFinish() {
        if (this._repeat === 'one')
            this._audioPlayer.play();
        else {
            this._paused = false;
            this.next(false);
        }
    }

    private trackInfoChanged() {
        this._paused = this._audioPlayer.paused;
        this._volume = this._audioPlayer.volume * 100;
        this._trackInfo = {
            shuffle: this._shuffle,
            repeat: this._repeat,
            paused: this._paused,
            volume: this._volume
        };
        if (this.onTrackInfoChange) this.onTrackInfoChange(this._trackInfo);
    }

    load(metadata: PlayerMetadata) {
        this._audioPlayer.src = (window.location.hostname.endsWith("neocities.org") ? metadata.url : URL.createObjectURL(new Blob([metadata.trackBuf])));
        this._audioPlayer.load();
        if (this.onTrackChange) this.onTrackChange(metadata);
        this._currentTrack = metadata;
        if (this.onTrackProgress) this.onTrackProgress(0);

        if (!this._paused) {
            this._audioPlayer.play();
        }
    }

    playPause() {
        if (this._audioPlayer.paused)
            this._audioPlayer.play();
        else
            this._audioPlayer.pause();
    }

    next(t = true) {
        if (!this._currentTrack) {
            this.load(this._tracks[0]);
            return;
        }
        const trackIndex = this._tracks.indexOf(this._currentTrack);
        if (!this._shuffle) {
            if (trackIndex === this._tracks.length - 1) {
                if (this._repeat === "many" || t) this.load(this._tracks[0]);
                else this._paused = true;
                return;
            }
            this.load(this._tracks[trackIndex + 1]);
        } else {
            let randomIndex = trackIndex;
            while (randomIndex === trackIndex) {
                randomIndex = getRandomArbitrary(0, this._tracks.length - 1);
            }
            this.load(this._tracks[randomIndex]);
        }
    }

    prev() {
        if (!this._currentTrack) {
            this.load(this._tracks[this._tracks.length - 1]);
            return;
        }
        if (this._audioPlayer.currentTime > 5) {
            this._audioPlayer.currentTime = 0;
            return;
        }
        const trackIndex = this._tracks.indexOf(this._currentTrack);
        if (trackIndex < 1) {
            this.load(this._tracks[this._tracks.length - 1]);
            return;
        }
        this.load(this._tracks[trackIndex - 1]);
    }

    toggleShuffle() {
        if (this._repeat !== "many") {
            this._repeat = "many";
        }
        this._shuffle = !this._shuffle;
        this.trackInfoChanged();
    }

    toggleRepeat() {
        if (this._repeat === false)
            this._repeat = "many";
        else if (this._repeat === "many") {
            this._repeat = "one";
            this._shuffle = false;
        } else {
            this._shuffle = false;
            this._repeat = false;
        }
        this.trackInfoChanged();
    }

    seek(position: number) {
        this._audioPlayer.currentTime = (position / 100) * (this._currentTrack?.duration ?? 0)
    }

    setVolume(volume: number) {
        this._audioPlayer.volume = volume / 100
    }
}