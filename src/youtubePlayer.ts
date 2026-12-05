type Player = {
  getCurrentTime(): number;
  getDuration(): number;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  isMuted(): boolean;
  getVolume(): number;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  loadModule?(name: string): void;
  unloadModule?(name: string): void;
  getPlaylist?(): string[] | null;
  destroy(): void;
};
type PlayerApi = {
  Player: new (frame: HTMLIFrameElement, config: {events: {
    onReady(event: {target: Player}): void;
    onStateChange?(event: {data: number; target: Player}): void;
    onError?(event: {data: number; target: Player}): void;
  }}) => Player;
};
declare global {
  interface Window {
    YT?: PlayerApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let pending: Promise<PlayerApi> | undefined;

export function youtubePlayerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!pending) pending = new Promise<PlayerApi>((resolve, reject) => {
    const script = document.createElement('script');
    const previous = window.onYouTubeIframeAPIReady;
    function clean() {
      clearTimeout(timeout);
      window.onYouTubeIframeAPIReady = previous;
    }
    function fail() {
      clean();
      pending = undefined;
      script.remove();
      reject(new Error('YouTube API unavailable'));
    }
    const timeout = window.setTimeout(fail, 20000);
    window.onYouTubeIframeAPIReady = () => {
      clean();
      if (window.YT?.Player) resolve(window.YT);
      else fail();
      previous?.();
    };
    script.onerror = fail;
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(script);
  });
  return pending;
}

export type { Player };
